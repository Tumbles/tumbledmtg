import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  transpilePackages: ["@tbld/cards", "@tbld/search", "@tbld/rules"],
  poweredByHeader: false,
};
export default config;
