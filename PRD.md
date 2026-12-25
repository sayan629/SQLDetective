# SQL Detective product requirements

## Global leaderboard

Show real detective rankings using persisted XP and completed cases. Public entries contain an opaque leaderboard key, display name, level, XP, completed case count and rank. The caller can see their own position regardless of the page or search. Search and pagination preserve global ranks. No seasonal ranking is implemented.

The database function exposes only this projection and a caller-specific flag. Existing private records and reward permissions remain protected.

## Phase 12 administration

Administrators can create and publish versioned case documents through /admin/cases. Published versions use the existing DuckDB workspace and reward functions. Existing built-in cases retain their original IDs and source definitions.
