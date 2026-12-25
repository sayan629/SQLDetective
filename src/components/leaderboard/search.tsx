"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

export function LeaderboardSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    if (value.trim() === initial) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (value.trim()) params.set("q", value.trim());
      startTransition(() =>
        router.replace("/leaderboard?" + params.toString()),
      );
    }, 350);
    return () => window.clearTimeout(timer);
  }, [value, initial, router]);
  return (
    <label className="leaderboard-search">
      <Search size={18} aria-hidden="true" />
      <input
        value={value}
        maxLength={80}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search detective names"
        aria-label="Search detective names"
      />
      <span role="status">{pending ? "Searching…" : ""}</span>
    </label>
  );
}
