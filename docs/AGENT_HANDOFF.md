# Start here
Branch from the shared foundation on main. Codex 1 uses feat/data-infrastructure and Claude uses feat/frontend-planner. Open focused PRs for integration. Codex 2 uses feat/optimisation-engine. Coordinate contract changes before merging.
Use Node 24, npm ci, npm test, npm run typecheck and npm run build. Start locally with npm run dev. Use labelled synthetic fixtures until the real data API is verified. Neither collaborator needs provider credentials. Codex 2 reviews migrations, provisions credentials, verifies real reads and publishes preview URLs in INTEGRATION_STATUS.md.
See CONTRACTS.md and FILE_OWNERSHIP.md for module boundaries.

Security gate: npm audit flags the specified MapLibre 5.24.1 for GHSA-jrc7-96c5-q579. Use textContent and DOM nodes for all labels, popups and untrusted map properties. Review sanitized HTML use including attribution controls and validate the patched major before public release.

Product identity is **CitySight**. First release covers public bins. Additional facility profiles await approved data and models. Keep BinSight API names and migration schema stable. Foundation SHA: 025792886bb7be62df5c040690231b2ffead637f. Data and frontend owners can start independently at this SHA.
