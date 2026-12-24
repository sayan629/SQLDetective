export const XP_PER_LEVEL = 250;

export interface LevelProgress {
  level: number;
  rank: string;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpToNextLevel: number;
  percent: number;
}

export function rankForLevel(level: number): string {
  if (level <= 5) return "Rookie Detective";
  if (level <= 10) return "Junior Investigator";
  if (level <= 20) return "Senior Detective";
  if (level <= 35) return "Special Investigator";
  if (level <= 50) return "Master Detective";
  return "Legendary Detective";
}

export function levelForXp(totalXp: number): LevelProgress {
  const safeXp = Math.max(
    0,
    Math.floor(Number.isFinite(totalXp) ? totalXp : 0),
  );
  const level = Math.floor(safeXp / XP_PER_LEVEL) + 1;
  const currentLevelXp = (level - 1) * XP_PER_LEVEL;
  const nextLevelXp = level * XP_PER_LEVEL;
  const xpIntoLevel = safeXp - currentLevelXp;
  return {
    level,
    rank: rankForLevel(level),
    totalXp: safeXp,
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel,
    xpToNextLevel: nextLevelXp - safeXp,
    percent: (xpIntoLevel / XP_PER_LEVEL) * 100,
  };
}
