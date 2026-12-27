"use server";

import { isSupabaseConfigured, supabaseConfig } from "@/lib/supabase/config";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type {
  VerifiedOutcome,
  VerifiedSubmissionInput,
  VerifiedSubmissionResponse,
} from "@/types/game";

const outcomes = new Set<VerifiedOutcome>([
  "correct",
  "case-solved",
  "incorrect",
  "incomplete",
  "empty",
  "truncated",
  "locked",
  "already-completed",
  "request_conflict",
  "rate_limited",
  "submission_busy",
  "challenge_expired",
  "challenge_consumed",
  "challenge_mismatch",
  "stale_version",
  "case_unavailable",
  "objective_unavailable",
  "account_unavailable",
  "invalid_payload",
  "payload_too_large",
  "row_limit_exceeded",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The target comes exclusively from the verified session. Never accept a user ID.
export async function deleteOwnAccount(
  confirmation: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (confirmation !== "DELETE MY ACCOUNT")
    return {
      ok: false,
      message: "Explicit account deletion confirmation is required.",
    };
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY)
    return { ok: false, message: "Account deletion is not configured." };
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user)
      return { ok: false, message: "Sign in to delete your account." };
    const { url } = supabaseConfig();
    const admin = createAdminClient(
      url,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    const { data, error } = await admin.rpc("delete_account_data", {
      p_user: auth.user.id,
    });
    if (error || !data)
      return { ok: false, message: "Account deletion could not be completed." };
    if (data.outcome === "storage_dependency")
      return {
        ok: false,
        message:
          "Resolve owned Storage objects or buckets before deleting your account.",
      };
    if (data.outcome !== "deleted")
      return { ok: false, message: "Account deletion is unavailable." };
    // Deletion is already committed. A local sign-out failure cannot undo it.
    try {
      await client.auth.signOut({ scope: "local" });
    } catch {
      // The next session check will reject the deleted account.
    }
    return { ok: true };
  } catch {
    return { ok: false, message: "Account deletion could not be confirmed." };
  }
}

export async function submitVerifiedObjective(
  input: VerifiedSubmissionInput,
): Promise<
  | { ok: true; result: VerifiedSubmissionResponse }
  | { ok: false; message: string }
> {
  if (
    !isSupabaseConfigured() ||
    !input ||
    typeof input.challengeId !== "string" ||
    !uuid.test(input.challengeId) ||
    typeof input.requestId !== "string" ||
    !uuid.test(input.requestId) ||
    typeof input.caseId !== "string" ||
    !input.caseId.length ||
    input.caseId.length > 100 ||
    typeof input.caseVersion !== "string" ||
    !input.caseVersion.length ||
    input.caseVersion.length > 64 ||
    typeof input.objectiveId !== "string" ||
    !input.objectiveId.length ||
    input.objectiveId.length > 200 ||
    typeof input.truncated !== "boolean" ||
    !Array.isArray(input.columns) ||
    !Array.isArray(input.rows) ||
    input.columns.length < 1 ||
    input.columns.length > 50 ||
    input.rows.length > 500 ||
    input.columns.some(
      (c) =>
        !c ||
        typeof c.name !== "string" ||
        !c.name.length ||
        c.name.length > 200 ||
        typeof c.type !== "string" ||
        !c.type.length ||
        c.type.length > 100,
    ) ||
    input.rows.some(
      (r) =>
        !Array.isArray(r) ||
        r.length !== input.columns.length ||
        r.some(
          (c) =>
            c !== null &&
            typeof c !== "boolean" &&
            !(typeof c === "number" && Number.isFinite(c)) &&
            !(typeof c === "string" && c.length <= 10000),
        ),
    )
  )
    return {
      ok: false,
      message: "The result has an invalid or oversized structure.",
    };
  try {
    if (Buffer.byteLength(JSON.stringify(input), "utf8") > 262144)
      return {
        ok: false,
        message: "The result is too large. Narrow your query.",
      };
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user)
      return { ok: false, message: "Sign in to submit evidence." };
    const { data, error } = await client.rpc(
      "submit_verified_objective_result",
      {
        p_challenge_id: input.challengeId,
        p_case_id: input.caseId,
        p_case_version: input.caseVersion,
        p_objective_id: input.objectiveId,
        p_columns: input.columns,
        p_rows: input.rows,
        p_truncated: input.truncated,
        p_request_id: input.requestId,
      },
    );
    if (
      error ||
      !data ||
      typeof data.outcome !== "string" ||
      !outcomes.has(data.outcome as VerifiedOutcome)
    )
      return {
        ok: false,
        message: "Submission could not be confirmed. Retry the same result.",
      };
    const result: VerifiedSubmissionResponse = {
      outcome: data.outcome as VerifiedOutcome,
    };
    if (typeof data.xp_awarded === "number")
      result.xp_awarded = data.xp_awarded;
    if (typeof data.case_completion_xp === "number")
      result.case_completion_xp = data.case_completion_xp;
    if (typeof data.score === "number" || data.score === null)
      result.score = data.score;
    if (typeof data.level === "number") result.level = data.level;
    if (Array.isArray(data.new_achievements))
      result.new_achievements = data.new_achievements.filter(
        (id: unknown): id is string => typeof id === "string",
      );
    if (typeof data.retry_after_seconds === "number")
      result.retry_after_seconds = data.retry_after_seconds;
    if (typeof data.reason === "string") result.reason = data.reason;
    return { ok: true, result };
  } catch {
    return {
      ok: false,
      message: "Submission could not be confirmed. Retry the same result.",
    };
  }
}

type ChallengeResult =
  | { ok: true; challengeId: string; expiresAt: string }
  | { ok: false; message: string };

// Uses the caller's session. The database independently checks every identifier.
export async function requestObjectiveChallenge(
  caseId: string,
  caseVersion: string,
  objectiveId: string,
): Promise<ChallengeResult> {
  if (
    !isSupabaseConfigured() ||
    typeof caseId !== "string" ||
    typeof caseVersion !== "string" ||
    typeof objectiveId !== "string" ||
    caseId.length > 100 ||
    caseVersion.length > 64 ||
    objectiveId.length > 200
  )
    return { ok: false, message: "Objective challenge unavailable." };

  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user)
      return {
        ok: false,
        message: "Sign in to request an objective challenge.",
      };

    const { data, error } = await client.rpc("issue_objective_challenge", {
      p_case_id: caseId,
      p_case_version: caseVersion,
      p_objective_id: objectiveId,
    });
    if (error) {
      if (error.code === "42501" || error.code === "22023")
        return {
          ok: false,
          message: "This objective is unavailable or already completed.",
        };
      return {
        ok: false,
        message: "Could not request an objective challenge. Please retry.",
      };
    }
    const row = Array.isArray(data) ? data[0] : null;
    if (
      !row ||
      typeof row.challenge_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        row.challenge_id,
      ) ||
      typeof row.expires_at !== "string" ||
      !Number.isFinite(Date.parse(row.expires_at)) ||
      Date.parse(row.expires_at) <= Date.now()
    )
      return {
        ok: false,
        message: "The challenge expired or could not be issued. Please retry.",
      };
    return {
      ok: true,
      challengeId: row.challenge_id,
      expiresAt: row.expires_at,
    };
  } catch {
    return {
      ok: false,
      message: "Could not request an objective challenge. Please retry.",
    };
  }
}
