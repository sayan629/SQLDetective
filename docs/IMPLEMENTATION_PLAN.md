# Implementation plan

1. **Phase 1, Foundation** — application shell, visual system, navigation, and documentation. Complete.
2. **Phase 2, Landing page and authentication UI** — landing section and preview account screens. Complete. Forms validate locally and do not send credentials.
3. **Phase 3, Detective dashboard** — responsive dashboard with fictional sample profile, case progress, challenge, and achievements. Complete.
4. **Phase 4, Case files and selection** — typed fictional catalog, filterable library, case briefings, and investigation handoff. Complete.
5. **Phase 5, Browser SQL engine** — DuckDB-WASM service, isolated investigation datasets, and browser tests. Complete.
6. **Phase 6, Investigation workspace** — CodeMirror editor, case reference panels, schema explorer, results, and session query history. Complete.
7. **Phase 7, Puzzle validation** — typed case objectives, result-based checks, evidence unlocking, and session-only case completion for the two seeded cases. Complete.
8. **Phase 8, Progressive hints** — three ordered hints for each playable objective, contextual SQL guidance, and session-only tracking. Complete.
9. **Phase 9, Scoring and progression** — deterministic case score, XP, levels, achievements, completion view, and temporary dashboard session record. Complete.
10. **Phase 10, Authentication and persistence** — Supabase SSR email/password and Google authentication, protected account route, versioned PostgreSQL migration, own-row RLS, transactional reward functions, and saved progress restoration. Implemented locally; live integration awaits project configuration and migration application.
11. **Later phases** — further case content and any additional services require separate approval.

This plan describes intent. No later phase is implemented by the current app.
