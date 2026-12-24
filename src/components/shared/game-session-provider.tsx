"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
import type { GameSession } from "@/types/game";
import type { InvestigationHint } from "@/types/hints";
import type {
  InvestigationObjective,
  ObjectiveFeedback,
} from "@/types/objectives";
import type { QueryResult } from "@/types/sql-engine";

type SessionMode = "guest" | "loading" | "authenticated" | "error";
interface GameSessionContextValue {
  state: GameSession;
  mode: SessionMode;
  syncError: string;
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
  ) => Promise<ObjectiveFeedback>;
}
const GameSessionContext = createContext<GameSessionContextValue | null>(null);

export function GameSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [state, setState] = useState<GameSession>(createGameSession);
  const stateRef = useRef(state);
  const [mode, setMode] = useState<SessionMode>(
    isSupabaseConfigured() ? "loading" : "guest",
  );
  const modeRef = useRef(mode);
  const [syncError, setSyncError] = useState("");
  const setSessionMode = (next: SessionMode) => {
    modeRef.current = next;
    setMode(next);
  };
  const apply = useCallback((change: (current: GameSession) => GameSession) => {
    const next = change(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);
  const refresh = useCallback(async () => {
    const next = await loadPersistedGame(createClient());
    stateRef.current = next;
    setState(next);
    setSyncError("");
  }, []);
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    let active = true;
    async function restore() {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active) return;
        if (error || !data.user) {
          const empty = createGameSession();
          stateRef.current = empty;
          setState(empty);
          setSessionMode("guest");
          return;
        }
        await refresh();
        if (active) setSessionMode("authenticated");
      } catch (cause) {
        if (active) {
          setSyncError(
            cause instanceof Error
              ? cause.message
              : "Saved progress could not be loaded.",
          );
          setSessionMode("error");
        }
      }
    }
    void restore();
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "USER_UPDATED"
      )
        setTimeout(() => {
          if (active) void restore();
        }, 0);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [refresh]);
  const recordQuery = useCallback(
    async (caseId: string, query: string, successful: boolean) => {
      if (modeRef.current === "loading" || modeRef.current === "error")
        throw new Error("Saved progress is not ready. Please retry shortly.");
      if (modeRef.current === "guest") {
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
      const { error } = await createClient().rpc("record_query_attempt", {
        p_case_id: caseId,
        p_fingerprint: fingerprint,
        p_success: successful,
        p_join: /\bjoin\b/i.test(normalized),
      });
      if (error) throw new Error(error.message);
      await refresh();
    },
    [apply, refresh],
  );
  const reveal = useCallback(
    async (
      caseId: string,
      hints: readonly InvestigationHint[],
      hintId: string,
    ) => {
      if (modeRef.current === "loading" || modeRef.current === "error")
        throw new Error("Saved progress is not ready. Please retry shortly.");
      if (modeRef.current === "guest") {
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
      await refresh();
    },
    [apply, refresh],
  );
  const submit = useCallback(
    async (
      objective: InvestigationObjective,
      objectives: readonly InvestigationObjective[],
      result: QueryResult,
    ): Promise<ObjectiveFeedback> => {
      if (modeRef.current === "loading" || modeRef.current === "error")
        throw new Error("Saved progress is not ready. Please retry shortly.");
      if (modeRef.current === "authenticated") {
        const { data, error } = await createClient().rpc(
          "submit_objective_result",
          {
            p_case_id: objective.caseId,
            p_objective_id: objective.id,
            p_columns: result.columns,
            p_rows: result.rows,
            p_truncated: result.truncated,
          },
        );
        if (error) throw new Error(error.message);
        await refresh();
        const outcome =
          typeof data?.outcome === "string" ? data.outcome : "incorrect";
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
            stateRef.current.cases[objective.caseId]?.progress ??
            createProgress(objective.caseId),
        };
      }
      let feedback: ObjectiveFeedback | null = null;
      apply((current) => {
        const update = recordObjectiveSubmission(
          current,
          objective,
          objectives,
          result,
        );
        feedback = update.feedback;
        return update.state;
      });
      if (!feedback)
        throw new Error("Objective submission did not return feedback");
      return feedback;
    },
    [apply, refresh],
  );
  return (
    <GameSessionContext.Provider
      value={{ state, mode, syncError, recordQuery, reveal, submit }}
    >
      {children}
    </GameSessionContext.Provider>
  );
}

export function useGameSession(): GameSessionContextValue {
  const context = useContext(GameSessionContext);
  if (!context) throw new Error("GameSessionProvider is missing");
  return context;
}
