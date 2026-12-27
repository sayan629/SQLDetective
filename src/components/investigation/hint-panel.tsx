"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, Lightbulb, LockKeyhole, Check } from "lucide-react";
import type { HintProgress, InvestigationHint } from "@/types/hints";
import { revealedHints } from "@/lib/hints/progression";
import { motionEase, motionTiming } from "@/components/shared/motion-presets";

const levelNames = [
  "Gentle nudge",
  "Conceptual guidance",
  "Strong guidance",
] as const;

export function HintPanel({
  hints,
  progress,
  onReveal,
}: {
  hints: readonly InvestigationHint[];
  progress: HintProgress;
  onReveal: (hintId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const reduced = useReducedMotion();
  const revealed = revealedHints(progress, hints);
  const next = hints.find(
    (hint) => !progress.revealedHintIds.includes(hint.id),
  );
  return (
    <section className="workspace-hints" aria-labelledby="hints-title">
      <button
        type="button"
        className="hint-toggle"
        aria-expanded={open}
        aria-controls="hint-panel-content"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="hint-toggle-icon">
          <Lightbulb size={17} aria-hidden="true" />
        </span>
        <span>
          <strong id="hints-title">Field guidance</strong>
          <small>
            {revealed.length} of {hints.length} hints revealed ·{" "}
            {progress.revealedHintIds.length} this session
          </small>
        </span>
        <ChevronDown
          className={open ? "hint-chevron is-open" : "hint-chevron"}
          size={17}
          aria-hidden="true"
        />
      </button>
      <div id="hint-panel-content">
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              className="hint-panel-content"
              initial={reduced ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={reduced ? undefined : { opacity: 0, height: 0 }}
              transition={{
                duration: reduced ? 0 : motionTiming.interaction,
                ease: motionEase,
              }}
            >
              <p className="workspace-muted">
                Reveal one clue at a time. Hints stay visible while you work on
                this objective.
              </p>
              <ol className="hint-levels">
                {hints.map((hint) => {
                  const isRevealed = progress.revealedHintIds.includes(hint.id);
                  const isNext = next?.id === hint.id;
                  return (
                    <li
                      key={hint.id}
                      className={`hint-level ${isRevealed ? "is-revealed" : ""}`}
                    >
                      <div className="hint-level-heading">
                        <span className="hint-level-number">0{hint.level}</span>
                        <div>
                          <strong>{levelNames[hint.level - 1]}</strong>
                          <small>
                            {isRevealed
                              ? "Revealed"
                              : isNext
                                ? "Available"
                                : "Unlocks next"}
                          </small>
                        </div>
                        {isRevealed ? (
                          <Check size={15} aria-hidden="true" />
                        ) : isNext ? (
                          <Lightbulb size={15} aria-hidden="true" />
                        ) : (
                          <LockKeyhole size={15} aria-hidden="true" />
                        )}
                      </div>
                      {isRevealed ? (
                        <div className="hint-revealed-content">
                          {hint.content ? (
                            <>
                              <h3>{hint.title}</h3>
                              <p>{hint.content}</p>
                            </>
                          ) : (
                            <p role="status">Loading revealed hint…</p>
                          )}
                          {hint.sqlConcept && (
                            <p className="hint-concept">
                              SQL concept: {hint.sqlConcept}
                            </p>
                          )}
                          {hint.exampleQuery && (
                            <pre aria-label="Partial SQL example">
                              <code>{hint.exampleQuery}</code>
                            </pre>
                          )}
                        </div>
                      ) : isNext ? (
                        <button
                          type="button"
                          className="hint-reveal-button"
                          onClick={() => onReveal(hint.id)}
                        >
                          Reveal level {hint.level}
                        </button>
                      ) : (
                        <p className="hint-locked-copy">
                          Reveal the previous level first.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
              {!next && (
                <p className="hint-complete" role="status">
                  All hints for this objective have been revealed. Your SQL
                  editor is ready when you are.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
