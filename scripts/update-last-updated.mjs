import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Formats a Date in Asia/Kolkata (IST) as 'DD Mon YYYY' (e.g. '02 Dec 2026').
 */
export function formatIstShortDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "2-digit",
  }).formatToParts(date);

  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const monthIdx = Number(parts.find((p) => p.type === "month")?.value ?? "1") - 1;
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = MONTHS[monthIdx] ?? "Jan";
  return `${day} ${month} ${year}`;
}

export function parseShortDateUtcMs(label) {
  const m = /^\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s*$/.exec(String(label || ""));
  if (!m) return NaN;
  const idx = MONTHS.findIndex((mon) => mon.toLowerCase() === m[2].toLowerCase());
  if (idx < 0) return NaN;
  return Date.UTC(Number(m[3]), idx, Number(m[1]));
}

export function pickLatestShortDate(dateA, dateB) {
  const msA = parseShortDateUtcMs(dateA);
  const msB = parseShortDateUtcMs(dateB);
  if (Number.isNaN(msA)) return dateB;
  if (Number.isNaN(msB)) return dateA;
  return msA >= msB ? dateA : dateB;
}

function resolveTargetDate(argv) {
  const explicitArg = argv.find((arg) => arg.startsWith("--date="));
  if (explicitArg) {
    const val = explicitArg.slice("--date=".length).trim();
    if (/^\d{2} [A-Za-z]{3} \d{4}$/.test(val)) {
      return val;
    }
    throw new Error(`Invalid --date format "${val}". Expected 'DD Mon YYYY'.`);
  }

  if (argv.includes("--from-git")) {
    try {
      const iso = execSync("git log -1 --format=%cI", { encoding: "utf8" }).trim();
      if (iso) {
        const parsed = new Date(iso);
        if (!Number.isNaN(parsed.getTime())) {
          return formatIstShortDate(parsed);
        }
      }
    } catch {
      // Fall back to current date when git metadata is unavailable
    }
  }

  return formatIstShortDate(new Date());
}

export function stampLastUpdatedInRepo(rootDir, formattedDate) {
  const updates = [
    {
      relPath: "index.html",
      replace(content) {
        return content.replace(
          /(data-i18n="stat_last_updated_val">)([^<]+)(<\/span>)/g,
          `$1${formattedDate}$3`
        );
      },
    },
    {
      relPath: "translations.js",
      replace(content) {
        return content.replace(
          /(stat_last_updated_val:\s*")([^"]+)(")/g,
          `$1${formattedDate}$3`
        );
      },
    },
    {
      relPath: "src/lib/site-meta.ts",
      replace(content) {
        return content.replace(
          /(export const SITE_LAST_UPDATED = ")([^"]+)(")/g,
          `$1${formattedDate}$3`
        );
      },
    },
  ];

  const changedFiles = [];
  for (const item of updates) {
    const fullPath = path.join(rootDir, item.relPath);
    if (!fs.existsSync(fullPath)) continue;
    const before = fs.readFileSync(fullPath, "utf8");
    const after = item.replace(before);
    if (after !== before) {
      fs.writeFileSync(fullPath, after, "utf8");
      changedFiles.push(item.relPath);
    }
  }
  return changedFiles;
}

const isCliEntry =
  typeof process !== "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const rootDir = process.cwd();
  const targetDate = resolveTargetDate(process.argv.slice(2));
  const changed = stampLastUpdatedInRepo(rootDir, targetDate);
  console.log(
    changed.length > 0
      ? `Updated Website Last Updated to "${targetDate}" in: ${changed.join(", ")}`
      : `Website Last Updated already at "${targetDate}".`
  );
}
