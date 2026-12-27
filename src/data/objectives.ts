import type { InvestigationObjective } from "@/types/objectives";

// Server-side built-in answer rules. Player components import player-objectives instead.
const objectives: readonly InvestigationObjective[] = [
  {
    id: "silent-office-access",
    caseId: "silent-platform",
    title: "Trace office access",
    description:
      "Identify the suspect who entered the supervisor office twice.",
    difficulty: "Beginner",
    instructions:
      "Use suspects and access_logs to return the suspect's name and their number of office visits. Name the columns name and visits.",
    requiredEvidence: [],
    unlocksEvidence: ["office-access-log"],
    requiresObjectiveIds: [],
    mandatory: true,
    expected: {
      columns: [
        { name: "name", kind: "text" },
        { name: "visits", kind: "number" },
      ],
      rows: [["Iris Chen", 2]],
    },
  },
  {
    id: "silent-office-evidence",
    caseId: "silent-platform",
    title: "Connect the office evidence",
    description:
      "Find both exhibits collected in the supervisor office and their linked suspects.",
    difficulty: "Beginner",
    instructions:
      "Join evidence to suspects. Return each office exhibit label and suspect name as label and name. Both office exhibits are required.",
    requiredEvidence: ["office-access-log"],
    unlocksEvidence: ["office-exhibits"],
    requiresObjectiveIds: ["silent-office-access"],
    mandatory: true,
    expected: {
      columns: [
        { name: "label", kind: "text" },
        { name: "name", kind: "text" },
      ],
      rows: [
        ["Unmarked tea cup", "Iris Chen"],
        ["Altered shift sheet", "Owen Marsh"],
      ],
    },
  },
  {
    id: "silent-signal-trail",
    caseId: "silent-platform",
    title: "Follow the signal trail",
    description:
      "Identify the person linked to the signal room's digital exhibit.",
    difficulty: "Beginner",
    instructions:
      "Return the digital exhibit's label and linked suspect name as label and name.",
    requiredEvidence: ["office-exhibits"],
    unlocksEvidence: ["signal-trail"],
    requiresObjectiveIds: ["silent-office-evidence"],
    mandatory: true,
    expected: {
      columns: [
        { name: "label", kind: "text" },
        { name: "name", kind: "text" },
      ],
      rows: [["Signal override", "Caleb Moss"]],
    },
  },
  {
    id: "harbor-pier-access",
    caseId: "harbor",
    title: "Trace pier access",
    description: "Identify the suspect recorded entering Pier 14.",
    difficulty: "Beginner",
    instructions:
      "Join suspects and access_logs. Return the name of the suspect who entered Pier 14 in a column named name.",
    requiredEvidence: [],
    unlocksEvidence: ["pier-access-log"],
    requiresObjectiveIds: [],
    mandatory: true,
    expected: {
      columns: [{ name: "name", kind: "text" }],
      rows: [["Mara Flint"]],
    },
  },
  {
    id: "harbor-cargo-trail",
    caseId: "harbor",
    title: "Examine the cargo trail",
    description:
      "Connect the cargo exhibits to the suspects named in the evidence register.",
    difficulty: "Beginner",
    instructions:
      "Return the physical and document exhibit labels with their linked suspect names as label and name. Both are required.",
    requiredEvidence: ["pier-access-log"],
    unlocksEvidence: ["cargo-exhibits"],
    requiresObjectiveIds: ["harbor-pier-access"],
    mandatory: true,
    expected: {
      columns: [
        { name: "label", kind: "text" },
        { name: "name", kind: "text" },
      ],
      rows: [
        ["Broken seal", "Mara Flint"],
        ["Shift ledger", "Theo Banks"],
      ],
    },
  },
  {
    id: "harbor-gate-record",
    caseId: "harbor",
    title: "Resolve the gate record",
    description:
      "Identify the suspect connected to the gatehouse digital record.",
    difficulty: "Beginner",
    instructions:
      "Return the digital exhibit label and its linked suspect name as label and name.",
    requiredEvidence: ["cargo-exhibits"],
    unlocksEvidence: ["gate-record"],
    requiresObjectiveIds: ["harbor-cargo-trail"],
    mandatory: true,
    expected: {
      columns: [
        { name: "label", kind: "text" },
        { name: "name", kind: "text" },
      ],
      rows: [["Gate camera still", "Nell Avery"]],
    },
  },
];

export function getCaseObjectives(
  caseId: string,
): readonly InvestigationObjective[] {
  return objectives.filter((objective) => objective.caseId === caseId);
}
