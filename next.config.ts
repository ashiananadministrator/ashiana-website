import { execSync } from "node:child_process";
import type { NextConfig } from "next";
import { formatIstShortDate, pickLatestShortDate } from "./scripts/update-last-updated.mjs";
import { SITE_LAST_UPDATED } from "./src/lib/site-meta";

function resolveBuildLastUpdatedIst(): string {
  let date = new Date();
  try {
    const iso = execSync("git log -1 --format=%cI", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (iso) {
      const parsed = new Date(iso);
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    }
  } catch {
    // Fallback to build time when .git metadata is unavailable
  }
  return pickLatestShortDate(formatIstShortDate(date), SITE_LAST_UPDATED);
}

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_SITE_LAST_UPDATED:
      process.env.NEXT_PUBLIC_SITE_LAST_UPDATED || resolveBuildLastUpdatedIst(),
  },
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=(), payment=()",
          },
          {
            key: "X-DNS-Prefetch-Control",
            value: "off",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
