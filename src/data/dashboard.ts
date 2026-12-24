import { caseFiles, type CaseDifficulty, type CaseStatus } from "@/data/cases";
export type Difficulty = CaseDifficulty;
export interface CasePreview {
  id: string;
  title: string;
  setting: string;
  difficulty: Difficulty;
  evidence: number;
  duration: string;
  status: CaseStatus;
  progress?: number;
}
export interface AchievementPreview {
  id: string;
  name: string;
  description: string;
  earned: boolean;
}
export interface DetectiveDashboardData {
  detective: {
    name: string;
    rank: string;
    level: number;
    xp: number;
    nextLevelXp: number;
    completedCases: number;
  };
  featuredCaseId: string;
  cases: CasePreview[];
  achievements: AchievementPreview[];
  dailyChallenge: {
    title: string;
    description: string;
    rewardXp: number;
    prompt: string;
  };
}

// Fictional sample data for the Phase 3 dashboard. No user state is stored.
export const dashboardData: DetectiveDashboardData = {
  detective: {
    name: "Alex Morgan",
    rank: "Field Investigator",
    level: 4,
    xp: 720,
    nextLevelXp: 1000,
    completedCases: 2,
  },
  featuredCaseId: "midnight-ledger",
  cases: caseFiles.map((file) => ({
    id: file.id,
    title: file.title,
    setting: file.description,
    difficulty: file.difficulty,
    evidence: file.evidence.reduce((sum, item) => sum + item.records, 0),
    duration: `${file.estimatedMinutes - 5}�${file.estimatedMinutes + 5} min`,
    status: file.status,
    progress: file.id === "silent-platform" ? 42 : undefined,
  })),
  achievements: [
    {
      id: "first-lead",
      name: "First Lead",
      description: "Open your first case",
      earned: true,
    },
    {
      id: "pattern",
      name: "Pattern Finder",
      description: "Connect three clues",
      earned: true,
    },
    {
      id: "closer",
      name: "Case Closer",
      description: "Complete five cases",
      earned: false,
    },
  ],
  dailyChallenge: {
    title: "The Missing Hour",
    description:
      "A timestamp is missing from the night shift log. Find the gap in the timeline.",
    rewardXp: 50,
    prompt:
      "Which record would you inspect first to confirm when the shift changed hands?",
  },
};
