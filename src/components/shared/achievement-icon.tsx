import {
  Archive,
  BadgeCheck,
  Database,
  FolderCheck,
  GitMerge,
  LightbulbOff,
  Search,
  Trophy,
} from "lucide-react";
import type { AchievementIcon as AchievementIconName } from "@/types/game";

const icons = {
  search: Search,
  "folder-check": FolderCheck,
  "lightbulb-off": LightbulbOff,
  database: Database,
  "git-merge": GitMerge,
  archive: Archive,
  "badge-check": BadgeCheck,
  trophy: Trophy,
};

export function AchievementIcon({
  name,
  size = 16,
}: {
  name: AchievementIconName;
  size?: number;
}) {
  const Icon = icons[name];
  return <Icon size={size} aria-hidden="true" />;
}
