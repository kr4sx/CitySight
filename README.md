# CitySight

[Open the public Bangkok pilot](https://citysight.vercel.app) · [V2 preview and verification](docs/V2_RELEASE.md)

CitySight is a municipal infrastructure planning platform. The first planning model covers public waste baskets in the Siam–Chula pilot area of Bangkok. See [the engineering handoff](docs/AGENT_HANDOFF.md), [wire contracts](docs/CONTRACTS.md), [integration evidence](docs/INTEGRATION_STATUS.md) and [operations](docs/OPERATIONS.md).

Run Node 24 and npm 11, then `npm ci`, `npm test`, `npm run typecheck`, `npm run build` and `npm start`. The mathematical endpoints accept self-contained datasets and work without cloud credentials.

Derived from the supplied BinSight Standalone Build Specification, including shared TypeScript contracts reproduced from that document. Development uses AI assistance. Competition eligibility is pending receipt of the applicable rules.
