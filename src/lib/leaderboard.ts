export interface LeaderboardEntry {
  key: string;
  name: string;
  xp: number;
  level: number;
  completed: number;
  rank: number;
  isCurrent: boolean;
}

export interface LeaderboardResult {
  total: number;
  rows: LeaderboardEntry[];
  podium: LeaderboardEntry[];
  current: LeaderboardEntry | null;
}

export const leaderboardPageSize = 20;

export function leaderboardParams(search: string, page: string) {
  const parsed = Number(page);
  return {
    search: search.trim().slice(0, 80),
    page:
      Number.isSafeInteger(parsed) && parsed > 0
        ? Math.min(parsed, 50000000)
        : 1,
  };
}
