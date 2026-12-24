# Implementation plan

1. **Phase 1, Foundation** — application shell, visual system, navigation, and documentation. Complete.
2. **Phase 2, Landing page and authentication UI** — closing landing section and preview account screens. Complete. The forms validate inputs locally and do not send or save credentials.
3. **Phase 3, Detective dashboard** � responsive workspace with clearly labeled fictional sample profile, cases, progression, challenge, and achievements. Complete.
4. **Phase 4, Case files and selection** � typed fictional catalog, filterable library, case briefings, and investigation handoff. Complete.
5. **Phase 5, Browser SQL engine** � DuckDB-WASM service, isolated investigation datasets, SQL preview and browser tests. Complete.
6. **Phase 6, Investigation workspace** � CodeMirror editor, case reference panels, schema explorer, results, and session query history. Complete.
7. **Later phases** — case content, investigation workspace, progression, and browser SQL workspace with DuckDB-WASM and CodeMirror 6. Each requires separate approval.
8. **Phase 10, Authentication integration** — connect the account UI to a real authentication provider, subject to approval. Supabase has not been integrated.

This plan describes intent. No later phase is implemented by the current app.
