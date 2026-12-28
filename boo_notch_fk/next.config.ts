import type { NextConfig } from "next";

// The card images had short names before: links to them keep working.
const RENAMED_IMAGES = {
  open: "focus-timer-tasks",
  insights: "weekly-focus-insights",
  awake: "keep-awake-timer",
  meet: "meeting-reminder",
  music: "music-player-lyrics",
  claude: "claude-code-approval",
  limits: "ai-usage-limits",
  files: "file-shelf-airdrop",
  yours: "pixel-companion-settings",
  pair: "mac-windows-sync",
  quiet: "focus-do-not-disturb",
  reminders: "apple-reminders-iphone",
};

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  redirects: async () => Object.entries(RENAMED_IMAGES).map(([from, to]) => ({ source: `/images/${from}.png`, destination: `/images/boo-notch-${to}.png`, permanent: true })),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
