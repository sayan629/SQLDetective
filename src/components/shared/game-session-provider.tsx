"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  createGameSession,
  recordHintReveal,
  recordObjectiveSubmission,
  recordSqlAttempt,
} from "@/lib/game/session";
import { createProgress } from "@/lib/objectives/validation";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { loadPersistedGame } from "@/lib/supabase/progress";
import {
  SessionRestorer,
  type SessionMode,
  type SessionSnapshot,
} from "@/lib/supabase/session-restorer";
import type { GameSession, SubmissionChallenge } from "@/types/game";
import type { InvestigationHint } from "@/types/hints";
import type {
  InvestigationObjective,
  ObjectiveFeedback,
} from "@/types/objectives";
import type { QueryResult } from "@/types/sql-engine";
import { validateBuiltinResult } from "@/app/actions/player-content";
import {
  deleteOwnAccount,
  submitVerifiedObjective,
} from "@/app/actions/objective-challenge";

export class SubmissionFailure extends Error {
  constructor(
    message: string,
    public readonly keepRequest: boolean,
  ) {
    super(message);
    this.name = "SubmissionFailure";
  }
}

interface GameSessionContextValue {
  state: GameSession;
  mode: SessionMode;
  syncError: string;
  retrySession: () => Promise<void>;
  deleteAccount: (confirmation: string) => Promise<void>;
  recordQuery: (
    caseId: string,
    query: string,
    successful: boolean,
  ) => Promise<void>;
  reveal: (
    caseId: string,
    hints: readonly InvestigationHint[],
    hintId: string,
  ) => Promise<void>;
  submit: (
    objective: InvestigationObjective,
    objectives: readonly InvestigationObjective[],
    result: QueryResult,
    challenge?: SubmissionChallenge,
  ) => Promise<ObjectiveFeedback>;
}
const GameSessionContext = createContext<GameSessionContextValue | null>(null);
const SessionIdentityContext = createContext<{
  userId: string | null;
  mode: SessionMode;
  retrySession: () => Promise<void>;
} | null>(null);

export function GameSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() => ({
    userId: null,
    state: createGameSession(),
    mode: isSupabaseConfigured() ? "loading" : "guest",
    syncError: "",
  }));
  const [restorer] = useState(
    () =>
      new SessionRestorer(snapshot, {
        empty: createGameSession,
        publish: setSnapshot,
        async verify(userId) {
          // Supabase auth callbacks must return before another auth call begins.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          const { data, error } = await createClient().auth.getUser();
          if (error) throw error;
          if (data.user?.id !== userId)
            throw new Error(
              "Your session could not be verified. Please retry.",
            );
        },
        load: (userId) => loadPersistedGame(createClient(), userId),
      }),
  );
  const authRevision = useRef(0);
  const restoration = useRef<{
    revision: number;
    ticket: number;
    token: symbol;
    promise: Promise<void>;
  } | null>(null);
  const { state, mode, syncError, userId } = snapshot;
  const assertCurrent = useCallback(
    (ticket: number) => {
      if (!restorer.isCurrent(ticket))
        throw new Error("Your session changed. Please retry.");
    },
    [restorer],
  );
  const retrySession = useCallback((): Promise<void> => {
    if (!isSupabaseConfigured()) return Promise.resolve();
    const revision = authRevision.current;
    const ticket = restorer.ticket();
    if (
      restoration.current?.revision === revision &&
      restoration.current.ticket === ticket
    )
      return restoration.current.promise;
    const token = Symbol();
    const promise = (async () => {
      try {
        await Promise.resolve();
        const { data, error } = await createClient().auth.getSession();
        if (revision !== authRevision.current || !restorer.isCurrent(ticket))
          return;
        if (error) throw error;
        const id = data.session?.user.id ?? null;
        if (
          id &&
          restorer.snapshot.userId === id &&
          restorer.snapshot.mode === "authenticated" &&
          restorer.snapshot.syncError
        )
          await restorer.refresh();
        else await restorer.observe(id);
      } catch (error) {
        if (revision === authRevision.current && restorer.isCurrent(ticket))
          restorer.unavailable(error);
      } finally {
        if (restoration.current?.token === token) restoration.current = null;
      }
    })();
    restoration.current = { revision, ticket, token, promise };
    return promise;
  }, [restorer]);
  const deleteAccount = useCallback(
    async (confirmation: string) => {
      const ticket = restorer.ticket();
      const result = await deleteOwnAccount(confirmation);
      if (!result.ok) throw new Error(result.message);
      if (restorer.isCurrent(ticket)) await restorer.observe(null);
    },
    [restorer],
  );
  const apply = useCallback(
    (change: (current: GameSession) => GameSession) => {
      restorer.update(change);
    },
    [restorer],
  );
  const refresh = useCallback(() => restorer.refresh(), [restorer]);
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active || event === "INITIAL_SESSION") return;
        if (
          [
            "SIGNED_IN",
            "SIGNED_OUT",
            "USER_UPDATED",
            "TOKEN_REFRESHED",
          ].includes(event) &&
          (event === "SIGNED_OUT" || session?.user.id)
        ) {
          authRevision.current++;
          void restorer
            .observe(event === "SIGNED_OUT" ? null : (session?.user.id ?? null))
            .catch(() => undefined);
        }
      },
    );
    void retrySession();
    const online = () => {
      void retrySession();
    };
    window.addEventListener("online", online);
    return () => {
      active = false;
      restorer.stop();
      listener.subscription.unsubscribe();
      window.removeEventListener("online", online);
    };
  }, [restorer, retrySession]);
  const recordQuery = useCallback(
    async (caseId: string, query: string, successful: boolean) => {
      const ticket = restorer.ticket();
      if (
        restorer.snapshot.mode === "loading" ||
        restorer.snapshot.mode === "error"
      )
        throw new Error("Saved progress is not ready. Please retry shortly.");
      if (restorer.snapshot.mode === "guest") {
        apply((current) =>
          recordSqlAttempt(current, caseId, query, successful),
        );
        return;
      }
      const normalized = query.trim().replace(/\s+/g, " ").toLowerCase();
      const bytes = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(normalized),
      );
      const fingerprint = Array.from(new Uint8Array(bytes), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      assertCurrent(ticket);
      const { error } = await createClient().rpc("record_query_attempt", {
        p_case_id: caseId,
        p_fingerprint: fingerprint,
        p_success: successful,
        p_join: /\bjoin\b/i.test(normalized),
      });
      if (error) throw new Error(error.message);
    },
    [apply, restorer, assertCurrent],
  );
  const reveal = useCallback(
    async (
      caseId: string,
      hints: readonly InvestigationHint[],
      hintId: string,
    ) => {
      const ticket = restorer.ticket();
      if (
        restorer.snapshot.mode === "loading" ||
        restorer.snapshot.mode === "error"
      )
        throw new Error("Saved progress is not ready. Please retry shortly.");
      if (restorer.snapshot.mode === "guest") {
        if (caseId.startsWith("managed-"))
          throw new Error("Sign in to reveal hints for published case files.");
        apply((current) => recordHintReveal(current, caseId, hints, hintId));
        return;
      }
      const hint = hints.find(
        (item) => item.id === hintId && item.caseId === caseId,
      );
      if (!hint) throw new Error("Unknown hint.");
      const { error } = await createClient().rpc("reveal_objective_hint", {
        p_case_id: caseId,
        p_objective_id: hint.objectiveId,
        p_hint_id: hintId,
      });
      if (error) throw new Error(error.message);
      assertCurrent(ticket);
      await refresh();
      assertCurrent(ticket);
    },
    [apply, refresh, restorer, assertCurrent],
  );
  const submit = useCallback(
    async (
      objective: InvestigationObjective,
      objectives: readonly InvestigationObjective[],
      result: QueryResult,
      challenge?: SubmissionChallenge,
    ): Promise<ObjectiveFeedback> => {
      const ticket = restorer.ticket();
      if (
        restorer.snapshot.mode === "loading" ||
        restorer.snapshot.mode === "error"
      )
        throw new Error("Saved progress is not ready. Please retry shortly.");
      if (
        restorer.snapshot.mode === "guest" &&
        objective.caseId.startsWith("managed-")
      )
        throw new Error("Sign in to validate published case objectives.");
      if (restorer.snapshot.mode === "authenticated") {
        if (!challenge)
          throw new SubmissionFailure(
            "Request an objective challenge first.",
            false,
          );
        const response = await submitVerifiedObjective({
          ...challenge,
          caseId: objective.caseId,
          objectiveId: objective.id,
          columns: result.columns,
          rows: result.rows,
          truncated: result.truncated,
        });
        assertCurrent(ticket);
        if (!response.ok) throw new SubmissionFailure(response.message, true);
        const data = response.result;
        if (
          ![
            "correct",
            "case-solved",
            "incorrect",
            "incomplete",
            "empty",
            "locked",
            "already-completed",
          ].includes(data.outcome)
        ) {
          const message =
            data.outcome === "rate_limited"
              ? `Submission limit reached. Retry in ${data.retry_after_seconds ?? 60} seconds.`
              : data.outcome === "submission_busy"
                ? "Submission is busy. Retry the same result."
                : data.outcome === "truncated"
                  ? "Narrow the query to return an uncapped result."
                  : "This submission is unavailable. Check the result and retry.";
          throw new SubmissionFailure(
            message,
            data.outcome === "submission_busy" ||
              data.outcome === "rate_limited",
          );
        }
        await refresh();
        assertCurrent(ticket);
        const outcome = data.outcome;
        const messages: Record<string, string> = {
          correct:
            "Evidence confirmed and saved. The next objective is available.",
          "case-solved":
            "All required discoveries are saved. Case investigation complete.",
          incorrect: "These results do not match the requested evidence.",
          incomplete: "Some required evidence is missing from these results.",
          empty: "The query returned no rows. Recheck your filters and joins.",
          locked: "Complete earlier objectives first.",
          "already-completed":
            "This discovery was already recorded. No duplicate reward was added.",
        };
        return {
          outcome: outcome as ObjectiveFeedback["outcome"],
          message: messages[outcome] ?? messages.incorrect,
          progress:
            restorer.snapshot.state.cases[objective.caseId]?.progress ??
            createProgress(objective.caseId),
        };
      }
      let feedback: ObjectiveFeedback | null = null;
      const outcome = await validateBuiltinResult(
        objective.caseId,
        objective.id,
        result,
      );
      assertCurrent(ticket);
      apply((current) => {
        const update = recordObjectiveSubmission(
          current,
          objective,
          objectives,
          result,
          outcome,
        );
        feedback = update.feedback;
        return update.state;
      });
      if (!feedback)
        throw new Error("Objective submission did not return feedback");
      return feedback;
    },
    [apply, refresh, restorer, assertCurrent],
  );
  const value = useMemo(
    () => ({
      state,
      mode,
      syncError,
      retrySession,
      deleteAccount,
      recordQuery,
      reveal,
      submit,
    }),
    [
      state,
      mode,
      syncError,
      retrySession,
      deleteAccount,
      recordQuery,
      reveal,
      submit,
    ],
  );
  const identity = useMemo(
    () => ({ userId, mode, retrySession }),
    [userId, mode, retrySession],
  );
  return (
    <SessionIdentityContext.Provider value={identity}>
      <GameSessionContext.Provider value={value}>
        {children}
      </GameSessionContext.Provider>
    </SessionIdentityContext.Provider>
  );
}

export function useGameSession(): GameSessionContextValue {
  const context = useContext(GameSessionContext);
  if (!context) throw new Error("GameSessionProvider is missing");
  return context;
}

export function useSessionIdentity() {
  const context = useContext(SessionIdentityContext);
  if (!context) throw new Error("GameSessionProvider is missing");
  return context;
}
