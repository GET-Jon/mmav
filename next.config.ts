import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // This review-only branch contains the shadow UI. Do not depend on optional
  // Netlify branch variables (Deploy Preview builds can omit or rename them).
  // Explicit production contexts are always blocked; do not merge this branch.
  env: {
    NEXT_PUBLIC_LL_ENGINE_REVIEW: process.env.CONTEXT === "production" ? "0" : "1",
  },
};

export default nextConfig;
