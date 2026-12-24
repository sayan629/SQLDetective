import { Check, LockKeyhole, Search, ShieldCheck } from "lucide-react";
import type {
  InvestigationObjective,
  InvestigationProgress,
  ObjectiveFeedback,
} from "@/types/objectives";
import { getObjectiveStatus } from "@/lib/objectives/validation";

export function ObjectivePanel({
  objectives,
  progress,
  selectedId,
  onSelect,
  saved,
}: {
  objectives: readonly InvestigationObjective[];
  progress: InvestigationProgress;
  selectedId: string;
  onSelect: (id: string) => void;
  saved?: boolean;
}) {
  return (
    <section
      className="workspace-sidebar-section"
      aria-labelledby="objective-list-title"
    >
      <div className="workspace-sidebar-heading">
        <h2 id="objective-list-title">Objectives</h2>
        <span>
          {progress.completedObjectiveIds.length}/{objectives.length}
        </span>
      </div>
      <p className="workspace-muted">
        {saved
          ? "Progress saved to your account"
          : "Session progress · not saved"}
      </p>
      <ol className="objective-list">
        {objectives.map((objective, index) => {
          const status = getObjectiveStatus(objective, progress);
          return (
            <li key={objective.id}>
              <button
                type="button"
                className={`objective-choice ${selectedId === objective.id ? "is-selected" : ""}`}
                onClick={() => onSelect(objective.id)}
                disabled={status === "locked"}
                aria-current={selectedId === objective.id ? "step" : undefined}
              >
                <span className="objective-number">0{index + 1}</span>
                <span>
                  <strong>{objective.title}</strong>
                  <small>
                    {status === "completed"
                      ? "Complete"
                      : status === "locked"
                        ? "Locked"
                        : "Available"}
                  </small>
                </span>
                {status === "completed" ? (
                  <Check size={15} aria-hidden="true" />
                ) : status === "locked" ? (
                  <LockKeyhole size={15} aria-hidden="true" />
                ) : (
                  <Search size={15} aria-hidden="true" />
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {progress.discoveredEvidenceIds.length > 0 && (
        <div className="objective-evidence">
          <strong>
            <ShieldCheck size={15} aria-hidden="true" /> Evidence discovered
          </strong>
          <ul>
            {progress.discoveredEvidenceIds.map((id) => (
              <li key={id}>{id.replaceAll("-", " ")}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function ObjectiveCheck({
  objective,
  progress,
  feedback,
  canCheck,
  onCheck,
}: {
  objective: InvestigationObjective;
  progress: InvestigationProgress;
  feedback: ObjectiveFeedback | null;
  canCheck: boolean;
  onCheck: () => void;
}) {
  const status = getObjectiveStatus(objective, progress);
  return (
    <section
      className="workspace-objective-check"
      aria-labelledby="active-objective-title"
    >
      <div className="workspace-panel-heading">
        <div>
          <span className="micro-label">Discovery / 03</span>
          <h2 id="active-objective-title">{objective.title}</h2>
        </div>
        <span className={`objective-state objective-state-${status}`}>
          {status}
        </span>
      </div>
      <p>{objective.description}</p>
      <p className="workspace-muted">{objective.instructions}</p>
      {objective.requiredEvidence.length > 0 && (
        <p className="workspace-muted">
          Required evidence:{" "}
          {objective.requiredEvidence
            .map((id) => id.replaceAll("-", " "))
            .join(", ")}
        </p>
      )}
      <div className="objective-check-actions">
        <span>Check the latest SQL result against this objective.</span>
        <button
          type="button"
          className="button button-primary button-small"
          onClick={onCheck}
          disabled={!canCheck || status === "locked"}
        >
          Check result
        </button>
      </div>
      {feedback && (
        <div
          className={`objective-feedback objective-feedback-${feedback.outcome}`}
          role="status"
          aria-live="polite"
        >
          <strong>
            {feedback.outcome === "case-solved"
              ? "Case complete"
              : feedback.outcome === "correct"
                ? "Discovery confirmed"
                : feedback.outcome === "incomplete"
                  ? "Incomplete evidence"
                  : feedback.outcome === "empty"
                    ? "No evidence found"
                    : feedback.outcome === "incorrect"
                      ? "Result does not match"
                      : feedback.outcome === "already-completed"
                        ? "Already recorded"
                        : "Objective locked"}
          </strong>
          <p>{feedback.message}</p>
        </div>
      )}
    </section>
  );
}
