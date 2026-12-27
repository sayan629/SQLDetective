"use server";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getCaseObjectives } from "@/data/objectives";
import { getCaseHints } from "@/data/hints";
import { validateQueryResult } from "@/lib/objectives/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { QueryResult } from "@/types/sql-engine";

// Guest hint receipts contain identifiers and a level only. Configure a shared
// secret in multi-instance deployments so receipts survive instance changes.
const state = globalThis as typeof globalThis & {
  sqlDetectiveHintKey?: Buffer;
};
const key = process.env.SQL_DETECTIVE_HINT_SECRET
  ? Buffer.from(process.env.SQL_DETECTIVE_HINT_SECRET)
  : (state.sqlDetectiveHintKey ??= randomBytes(32));

function sign(payload: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}
function receipt(caseId: string, objectiveId: string, level: number) {
  const payload = Buffer.from(
    JSON.stringify([caseId, objectiveId, level]),
  ).toString("base64url");
  return payload + "." + sign(payload);
}
function receiptLevel(token: string, caseId: string, objectiveId: string) {
  if (!token || token.length > 500) return 0;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return 0;
  const actual = Buffer.from(signature);
  const expected = Buffer.from(sign(payload));
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return 0;
  try {
    const [c, o, level] = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    );
    return c === caseId &&
      o === objectiveId &&
      Number.isInteger(level) &&
      level >= 1 &&
      level <= 3
      ? level
      : 0;
  } catch {
    return 0;
  }
}

export async function validateBuiltinResult(
  caseId: string,
  objectiveId: string,
  result: QueryResult,
) {
  const objective = getCaseObjectives(caseId).find(
    (item) => item.id === objectiveId,
  );
  if (
    !objective?.expected ||
    !result ||
    !Array.isArray(result.columns) ||
    !Array.isArray(result.rows) ||
    result.columns.length > 50 ||
    result.rows.length > 500 ||
    result.rows.some(
      (row) =>
        !Array.isArray(row) ||
        row.length > 50 ||
        row.some((cell) => typeof cell === "string" && cell.length > 10000),
    )
  )
    return "incorrect" as const;
  const outcome = validateQueryResult(objective.expected, result);
  return outcome === "correct" ||
    outcome === "empty" ||
    outcome === "incomplete"
    ? outcome
    : ("incorrect" as const);
}

export async function readBuiltinHint(
  caseId: string,
  objectiveId: string,
  hintId: string,
  token = "",
) {
  const hint = getCaseHints(caseId).find(
    (item) => item.objectiveId === objectiveId && item.id === hintId,
  );
  if (!hint) throw new Error("Unknown hint.");
  let allowed =
    hint.level === 1 ||
    receiptLevel(token, caseId, objectiveId) >= hint.level - 1;
  if (isSupabaseConfigured()) {
    const client = await createClient();
    const {
      data: { user },
    } = await client.auth.getUser();
    if (user) {
      const { data } = await client
        .from("objective_progress")
        .select("hints_revealed")
        .eq("user_id", user.id)
        .eq("case_id", caseId)
        .eq("objective_id", objectiveId)
        .maybeSingle();
      // Signed-in players must use their own persisted reveal record.
      allowed = (data?.hints_revealed ?? 0) >= hint.level;
    }
  }
  if (!allowed) throw new Error("Reveal the previous hint first.");
  return { hint, token: receipt(caseId, objectiveId, hint.level) };
}
