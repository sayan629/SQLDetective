# Project overview

SQL Detective is a fictional investigation game where players will inspect evidence and use SQL to develop a theory of a mystery.

## Phase 1

The responsive application shell, visual system, static field briefing, and error pages are complete.

## Phase 2

The landing page includes a closing invitation. Sign-in, account creation, and password reset pages provide an accessible preview of account entry. The forms validate locally and display a clear message that accounts are not active. They do not send or save credentials.

Case gameplay, SQL execution, and real authentication are unavailable. Real authentication is planned for Phase 10.

## Phase 3

The detective dashboard previews profile rank, XP progression, featured and available cases, an in-progress case, completed cases, a daily challenge prompt, and achievements. All values are fictional sample data. Interactive case play is still unavailable.

## Phase 4

The case archive contains fictional murder mysteries with four difficulty levels and sample statuses. Search and filters run locally. Each case has a briefing with incident, victim, objectives, and evidence overview. The Start Investigation action leads to a handoff preview until the SQL workspace is implemented.

## Phase 5

The browser SQL engine uses DuckDB-WASM 1.32.0. Two Beginner cases have isolated fictional datasets. The investigation handoff includes a small read-only query preview for testing the engine. CodeMirror and the full workspace remain for Phase 6.

## Phase 6

The two seeded Beginner cases now open an interactive investigation workspace with CodeMirror, a case reference sidebar, database schema explorer, read-only SQL execution, results, error states, and tab-session query history. Other cases retain an informative dataset-unavailable page.

## Phase 7

The Silent Platform and Harbor Lights each have three playable SQL objectives. Players run a query, then explicitly check its structured result against the selected objective. Correct discoveries reveal evidence and unlock the next step. All mandatory discoveries complete the case for the current view. Progress is not saved; dashboard and catalog statuses remain preview data.

## Phase 8

Each playable objective has three optional hints: a gentle nudge, SQL concept guidance, and stronger table and column guidance. Players reveal them one at a time. Previously revealed hints remain visible when switching objectives during the same workspace view. The panel can be collapsed while editing. Hint use is tracked only in memory and has no effect on validation or completion. XP awards and real account integration remain unavailable.
