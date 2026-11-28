# Start here
Branch from the shared foundation on main. Codex 1 uses feat/data-infrastructure and Claude uses feat/frontend-planner. Open focused PRs for integration. Codex 2 uses feat/optimisation-engine. Coordinate contract changes before merging.
Use Node 24, npm ci, npm test, npm run typecheck and npm run build. Start locally with npm run dev. Use labelled synthetic fixtures until the real data API is verified. Neither collaborator needs provider credentials. Codex 2 reviews migrations, provisions credentials, verifies real reads and publishes preview URLs in INTEGRATION_STATUS.md.
See CONTRACTS.md and FILE_OWNERSHIP.md for module boundaries.

Map dependency for Claude: use MapLibre GL JS 6.20.0 from the integration lockfile. GHSA-jrc7-96c5-q579 affects versions through 6.4.0; the first patched release is 6.4.1. Version 6 ships ES modules. Use named imports or a module namespace in the client adapter, import maplibre-gl/dist/maplibre-gl.css, and retain worker assets. Continue to use DOM text nodes for mapped labels and preserve attribution.

Product identity is **CitySight**. First release covers public bins. Additional facility profiles await approved data and models. Keep BinSight API names and migration schema stable. Foundation SHA: 025792886bb7be62df5c040690231b2ffead637f. Data and frontend owners can start independently at this SHA.

Codex 1 and Claude: preserve two optional StreetWay properties through data reads, compact network substitution and POST requests. binPlacement is the ingestion verdict ("excluded" or "requires_field_verification"). excludedPlacementNodes is a sparse list of zero-based indices into the original coordinates. The engine uses these fields for installation independently of walkable and topology.nodeIds. Keep observations visible and use the returned candidates, issues and suggestedSnap. Hold walking/installation recommendations on older engine revisions pending the independent release gate.
