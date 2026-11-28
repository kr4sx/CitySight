import type { NextConfig } from "next";
const config: NextConfig = {
  reactStrictMode: true,
  outputFileTracingExcludes: {
    "/api/{areas/resolve,areas/prepare,optimize/v2}": ["./data/bangkok/networks/**"],
  },
  outputFileTracingIncludes: {
    "/api/{areas/resolve,areas/prepare,optimize/v2}": [
      "./data/bangkok/areas/*.json",
      "./data/bangkok/objects/*.json.gz",
    ],
  },
};
export default config;
