import type { HintLevel, InvestigationHint } from "@/types/hints";

// Server-side built-in hint copy. Player components import player-hints instead.

type HintCopy = Pick<
  InvestigationHint,
  "title" | "content" | "sqlConcept" | "exampleQuery"
>;

function hintSet(
  caseId: string,
  objectiveId: string,
  copy: readonly [HintCopy, HintCopy, HintCopy],
): InvestigationHint[] {
  return copy.map((hint, index) => ({
    ...hint,
    id: `${objectiveId}-hint-${index + 1}`,
    caseId,
    objectiveId,
    level: (index + 1) as HintLevel,
    revealOrder: index + 1,
  }));
}

const hints: readonly InvestigationHint[] = [
  ...hintSet("silent-platform", "silent-office-access", [
    {
      title: "Look at repeated visits",
      content:
        "The office may have more than one entry for the same person. Find where those movements are recorded.",
    },
    {
      title: "Count by person",
      content:
        "JOIN access_logs to suspects through person_id, then GROUP BY the suspect. COUNT(*) gives the number of visits.",
      sqlConcept: "JOIN · GROUP BY · COUNT",
    },
    {
      title: "Narrow the office",
      content:
        "The Supervisor Office has location_id 2. Filter access_logs to that location and keep groups with two visits. Return name and visits.",
      sqlConcept: "WHERE · HAVING",
      exampleQuery:
        "SELECT s.name, COUNT(*) AS visits FROM access_logs a JOIN suspects s ON a.person_id = s.id WHERE a.location_id = 2 GROUP BY s.name HAVING ...",
    },
  ]),
  ...hintSet("silent-platform", "silent-office-evidence", [
    {
      title: "Inspect where exhibits were found",
      content:
        "The evidence register includes a location for each exhibit. Focus on the office, then see whose name each record carries.",
    },
    {
      title: "Connect evidence to people",
      content:
        "JOIN evidence.suspect_id to suspects.id. A WHERE clause can select office exhibits by location_id.",
      sqlConcept: "JOIN · WHERE",
    },
    {
      title: "Return both office records",
      content:
        "Use evidence.location_id = 2. Select evidence.label and suspects.name; do not narrow to one evidence ID. Name the output columns label and name.",
      sqlConcept: "SELECT · JOIN",
      exampleQuery:
        "SELECT e.label, s.name FROM evidence e JOIN suspects s ON e.suspect_id = s.id WHERE e.location_id = ...",
    },
  ]),
  ...hintSet("silent-platform", "silent-signal-trail", [
    {
      title: "Follow the unusual record",
      content:
        "One exhibit is digital and linked to the signal room. The evidence register can lead you to a person.",
    },
    {
      title: "Filter before connecting",
      content:
        "Use WHERE on evidence.kind to isolate digital material, then JOIN the matching suspect. Selecting only the needed columns keeps the result focused.",
      sqlConcept: "WHERE · JOIN",
    },
    {
      title: "Inspect the digital exhibit",
      content:
        "The kind value is 'Digital'. Return evidence.label and suspects.name as label and name. The link is evidence.suspect_id = suspects.id.",
      sqlConcept: "JOIN · WHERE",
      exampleQuery:
        "SELECT e.label, s.name FROM evidence e JOIN suspects s ON e.suspect_id = s.id WHERE e.kind = ...",
    },
  ]),
  ...hintSet("harbor", "harbor-pier-access", [
    {
      title: "Start with movement records",
      content:
        "The access log records who entered each place. Find the entry for Pier 14 and connect it to a suspect.",
    },
    {
      title: "Use the location relationship",
      content:
        "JOIN access_logs to locations through location_id, then to suspects through person_id. WHERE can isolate the named pier.",
      sqlConcept: "JOIN · WHERE",
    },
    {
      title: "Target Pier 14",
      content:
        "Filter locations.name = 'Pier 14'. Return the matched suspects.name in a column named name.",
      sqlConcept: "JOIN · WHERE",
      exampleQuery:
        "SELECT s.name FROM access_logs a JOIN locations l ON a.location_id = l.id JOIN suspects s ON a.person_id = s.id WHERE l.name = ...",
    },
  ]),
  ...hintSet("harbor", "harbor-cargo-trail", [
    {
      title: "Compare exhibit categories",
      content:
        "The cargo trail uses more than one kind of exhibit. Search the evidence register for the physical and paper records.",
    },
    {
      title: "Filter two categories",
      content:
        "WHERE kind IN (...) can select Physical and Document exhibits together. JOIN evidence to suspects to identify the associated people.",
      sqlConcept: "IN · JOIN",
    },
    {
      title: "Keep both exhibits",
      content:
        "Select evidence.label and suspects.name as label and name, filtering evidence.kind to 'Physical' and 'Document'. Avoid limiting the result to one row.",
      sqlConcept: "WHERE · JOIN",
      exampleQuery:
        "SELECT e.label, s.name FROM evidence e JOIN suspects s ON e.suspect_id = s.id WHERE e.kind IN (...)",
    },
  ]),
  ...hintSet("harbor", "harbor-gate-record", [
    {
      title: "Follow the gatehouse clue",
      content:
        "One record captures gate activity. Look for an exhibit type that could preserve an image or recording.",
    },
    {
      title: "Isolate the digital record",
      content:
        "Filter evidence to the Digital kind, then JOIN its suspect_id to suspects.id. Return only the exhibit label and linked name.",
      sqlConcept: "WHERE · JOIN",
    },
    {
      title: "Use the evidence register",
      content:
        "The gate record has evidence.kind = 'Digital'. Return evidence.label and suspects.name in columns named label and name.",
      sqlConcept: "JOIN · WHERE",
      exampleQuery:
        "SELECT e.label, s.name FROM evidence e JOIN suspects s ON e.suspect_id = s.id WHERE e.kind = ...",
    },
  ]),
];

export function getCaseHints(caseId: string): readonly InvestigationHint[] {
  return hints.filter((hint) => hint.caseId === caseId);
}

export function getObjectiveHints(
  hintsForCase: readonly InvestigationHint[],
  objectiveId: string,
): readonly InvestigationHint[] {
  return hintsForCase
    .filter((hint) => hint.objectiveId === objectiveId)
    .sort((left, right) => left.revealOrder - right.revealOrder);
}
