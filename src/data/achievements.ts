import type { AchievementDefinition } from "@/types/game";

// Guest previews use the same built-in designations as the database registry.
export const builtinJoinObjectiveIds: readonly string[] = [
  "silent-office-evidence",
  "silent-signal-trail",
  "harbor-pier-access",
  "harbor-cargo-trail",
  "harbor-gate-record",
];

export const achievementCatalog: readonly AchievementDefinition[] = [
  {
    id: "first-discovery",
    name: "First Discovery",
    description: "Complete your first investigation objective.",
    icon: "search",
    criterion: { kind: "objectives", minimum: 1 },
    rarity: "common",
  },
  {
    id: "first-case-solved",
    name: "First Case Solved",
    description: "Complete your first case investigation.",
    icon: "folder-check",
    criterion: { kind: "cases", minimum: 1 },
    rarity: "common",
  },
  {
    id: "no-hints-needed",
    name: "No Hints Needed",
    description: "Complete a case without revealing a hint.",
    icon: "lightbulb-off",
    criterion: { kind: "hint-free-case" },
    rarity: "uncommon",
  },
  {
    id: "sql-explorer",
    name: "SQL Explorer",
    description: "Complete ten distinct verified investigation objectives.",
    icon: "database",
    criterion: { kind: "verified-objectives", minimum: 10 },
    rarity: "uncommon",
  },
  {
    id: "join-specialist",
    name: "JOIN Specialist",
    description: "Complete three verified JOIN-designated objectives.",
    icon: "git-merge",
    criterion: { kind: "join-designated-objectives", minimum: 3 },
    rarity: "uncommon",
  },
  {
    id: "evidence-collector",
    name: "Evidence Collector",
    description: "Complete six investigation objectives.",
    icon: "archive",
    criterion: { kind: "objectives", minimum: 6 },
    rarity: "rare",
  },
  {
    id: "perfect-investigation",
    name: "Perfect Investigation",
    description: "Earn 1,000 points on a case.",
    icon: "badge-check",
    criterion: { kind: "perfect-case" },
    rarity: "rare",
  },
  {
    id: "master-investigator",
    name: "Master Investigator",
    description: "Complete two distinct cases.",
    icon: "trophy",
    criterion: { kind: "cases", minimum: 2 },
    rarity: "legendary",
  },
];
