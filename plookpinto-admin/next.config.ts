import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Avoid persistent SSTable disk cache thrashing when project lives on a USB/HDD drive
    turbopackFileSystemCacheForDev: false,
    optimizePackageImports: ["lucide-react", "recharts", "@tanstack/react-table"],
  },
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
