import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  transpilePackages: ["@tbld/cards", "@tbld/search", "@tbld/rules"],
  poweredByHeader: false,
  // The old "Agentbla." profile was merged into "Agentbla" on 2027-01-01.
  async redirects() {
    return [
      { source: "/players/agentbla.", destination: "/players/agentbla", permanent: true },
      { source: "/players/agentbla./matches", destination: "/players/agentbla/matches", permanent: true },
    ];
  },
};
export default config;
