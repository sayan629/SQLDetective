"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { motionEase, motionTiming } from "@/components/shared/motion-presets";
const MotionLink = motion.create(Link);
import {
  ArrowUpRight,
  Clock3,
  Database,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { type CaseDifficulty, type CaseStatus } from "@/data/cases";
import type { CaseCard } from "@/lib/case-catalog";

const difficulties: readonly (CaseDifficulty | "All difficulties")[] = [
  "All difficulties",
  "Beginner",
  "Intermediate",
  "Advanced",
  "Expert",
];
const statuses: readonly (CaseStatus | "all")[] = [
  "all",
  "available",
  "locked",
  "in-progress",
  "completed",
];
const statusLabel: Record<CaseStatus, string> = {
  available: "Available",
  locked: "Locked",
  "in-progress": "In Progress",
  completed: "Completed",
};

export function CaseLibrary({ files }: { files: readonly CaseCard[] }) {
  const reduced = useReducedMotion();
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<
    CaseDifficulty | "All difficulties"
  >("All difficulties");
  const [status, setStatus] = useState<CaseStatus | "all">("all");
  const results = useMemo(
    () =>
      files.filter((file) => {
        const matchesSearch = `${file.title} ${file.description}`
          .toLowerCase()
          .includes(query.trim().toLowerCase());
        return (
          matchesSearch &&
          (difficulty === "All difficulties" ||
            file.difficulty === difficulty) &&
          (status === "all" || file.status === status)
        );
      }),
    [query, difficulty, status, files],
  );
  return (
    <>
      <div className="archive-controls">
        <label className="archive-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search cases by title or description</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search case files..."
          />
        </label>
        <div className="archive-select">
          <SlidersHorizontal size={16} aria-hidden="true" />
          <label className="sr-only" htmlFor="difficulty">
            Filter by difficulty
          </label>
          <select
            id="difficulty"
            value={difficulty}
            onChange={(event) =>
              setDifficulty(
                event.target.value as CaseDifficulty | "All difficulties",
              )
            }
          >
            {difficulties.map((value) => (
              <option value={value} key={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="archive-select">
          <label className="sr-only" htmlFor="status">
            Filter by status
          </label>
          <select
            id="status"
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as CaseStatus | "all")
            }
          >
            {statuses.map((value) => (
              <option value={value} key={value}>
                {value === "all" ? "All statuses" : statusLabel[value]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="archive-results" role="status" aria-live="polite">
        Showing {results.length} of {files.length} case files
      </div>
      {results.length ? (
        <div className="archive-grid">
          {results.map((file, index) => (
            <MotionLink
              href={`/cases/${file.id}`}
              className="archive-card"
              key={file.id}
              initial={reduced ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{
                duration: reduced ? 0 : motionTiming.reveal,
                ease: motionEase,
                delay: reduced ? 0 : Math.min(index, 5) * motionTiming.stagger,
              }}
              whileHover={reduced ? undefined : { y: -3 }}
            >
              <div className="archive-card-art" aria-hidden="true">
                <span>0{index + 1}</span>
                <span className="archive-cross">+</span>
              </div>
              <div className="archive-card-content">
                <div className="archive-card-overline">
                  <span>
                    CASE FILE / {file.id.toUpperCase().replaceAll("-", " ")}
                  </span>
                  <span className={`case-status status-${file.status}`}>
                    {statusLabel[file.status]}
                  </span>
                </div>
                <h2>{file.title}</h2>
                <p>{file.description}</p>
                <div className="archive-tags">
                  <span>{file.category}</span>
                  <span
                    className={`difficulty difficulty-${file.difficulty.toLowerCase()}`}
                  >
                    {file.difficulty}
                  </span>
                </div>
                <div className="archive-card-bottom">
                  <span>
                    <Clock3 size={14} aria-hidden="true" />{" "}
                    {file.estimatedMinutes} min
                  </span>
                  <span>
                    <Database size={14} aria-hidden="true" />{" "}
                    {file.evidenceCount} evidence sets
                  </span>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </div>
              </div>
            </MotionLink>
          ))}
        </div>
      ) : (
        <div className="archive-empty">
          <Search size={27} aria-hidden="true" />
          <h2>No case files found</h2>
          <p>Try another search or adjust the filters.</p>
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              setQuery("");
              setDifficulty("All difficulties");
              setStatus("all");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
    </>
  );
}
