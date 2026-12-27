import type { Metadata } from "next";
import Link from "next/link";
import { Trophy, Medal, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  leaderboardPageSize,
  leaderboardParams,
  type LeaderboardResult,
} from "@/lib/leaderboard";
import { LeaderboardSearch } from "@/components/leaderboard/search";
import { Reveal } from "@/components/shared/reveal";

export const metadata: Metadata = { title: "Global Leaderboard" };
export const dynamic = "force-dynamic";

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  const params = await searchParams;
  const { search, page } = leaderboardParams(
    Array.isArray(params.q) ? (params.q[0] ?? "") : (params.q ?? ""),
    Array.isArray(params.page) ? (params.page[0] ?? "1") : (params.page ?? "1"),
  );
  let result: LeaderboardResult | null = null;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("global_leaderboard", {
      p_search: search,
      p_offset: (page - 1) * leaderboardPageSize,
      p_limit: leaderboardPageSize,
    });
    if (
      !error &&
      data &&
      Array.isArray(data.rows) &&
      Array.isArray(data.podium)
    )
      result = data as LeaderboardResult;
  }
  function pageLink(next: number) {
    const query = new URLSearchParams({ page: String(next) });
    if (search) query.set("q", search);
    return "/leaderboard?" + query.toString();
  }
  return (
    <main id="main" className="container leaderboard-page">
      <div className="section-kicker">
        <span /> Detective rankings
      </div>
      <h1>Global Leaderboard</h1>
      <p className="leaderboard-intro">
        Explore the detectives leading the investigation archive.
      </p>
      {!result ? (
        <div className="leaderboard-surface" role="alert">
          Leaderboard unavailable. Please try again later.
        </div>
      ) : (
        <>
          <Reveal entrance>
            <section aria-label="Top detectives" className="leaderboard-podium">
              {result.podium.map((entry) => (
                <article
                  key={entry.key}
                  className={
                    "leaderboard-surface podium-card rank-" + entry.rank
                  }
                >
                  <Medal aria-hidden="true" />
                  <span className="micro-label">Rank {entry.rank}</span>
                  <h2>{entry.name}</h2>
                  <strong>{entry.xp.toLocaleString()} XP</strong>
                  <p>
                    Level {entry.level} · {entry.completed} cases
                  </p>
                </article>
              ))}
            </section>
          </Reveal>
          {result.current && (
            <section className="leaderboard-surface current-rank">
              <UserRound aria-hidden="true" />
              <div>
                <span className="micro-label">Your global position</span>
                <h2>
                  #{result.current.rank} · {result.current.name}
                </h2>
              </div>
              <strong>
                Level {result.current.level} ·{" "}
                {result.current.xp.toLocaleString()} XP
              </strong>
            </section>
          )}
          {!result.current && (
            <p>
              <Link href="/sign-in">Sign in</Link> to see your position.
            </p>
          )}
          <section
            className="leaderboard-surface leaderboard-list"
            aria-label="Global rankings"
          >
            <div className="leaderboard-list-heading">
              <h2>Detective rankings</h2>
              <LeaderboardSearch initial={search} key={search} />
            </div>
            <div
              className="leaderboard-columns leaderboard-table-head"
              aria-hidden="true"
            >
              <span>Rank</span>
              <span>Detective</span>
              <span>Level</span>
              <span>XP</span>
              <span>Cases</span>
            </div>
            {result.rows.length ? (
              <ul className="leaderboard-rows">
                {result.rows.map((entry) => (
                  <li
                    key={entry.key}
                    className={
                      "leaderboard-columns" +
                      (entry.isCurrent ? " is-current" : "")
                    }
                  >
                    <span>#{entry.rank}</span>
                    <span>
                      {entry.name}
                      {entry.isCurrent ? " (you)" : ""}
                    </span>
                    <span>
                      <small>Level </small>
                      {entry.level}
                    </span>
                    <span>{entry.xp.toLocaleString()} XP</span>
                    <span>
                      <small>Cases </small>
                      {entry.completed}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">
                {search
                  ? "No detectives match your search."
                  : "No detectives to display yet."}
              </p>
            )}
            <nav
              className="leaderboard-pagination"
              aria-label="Leaderboard pages"
            >
              {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
              <span>Page {page}</span>
              {page * leaderboardPageSize < result.total && (
                <Link href={pageLink(page + 1)}>Next</Link>
              )}
            </nav>
          </section>
        </>
      )}
      <div className="leaderboard-footer">
        <Trophy size={16} aria-hidden="true" /> Rankings use cumulative XP and
        completed cases.
      </div>
    </main>
  );
}
