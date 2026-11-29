import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // Build-time flag: deliberately excluded from production and unrelated branches.
  env: {
    NEXT_PUBLIC_LL_ENGINE_REVIEW: process.env.CONTEXT !== "production" &&
      (process.env.BRANCH === "lot-logic-2.0-engine-review" || process.env.NODE_ENV === "development" ||
        process.env.LL_ENGINE_REVIEW === "1") ? "1" : "0",
  },
};

export default nextConfig;
