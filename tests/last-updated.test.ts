import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatIstShortDate, pickLatestShortDate, stampLastUpdatedInRepo } from "../scripts/update-last-updated.mjs";

describe("Website Last Updated automation", () => {
  it("formats dates in Asia/Kolkata (IST) as DD Mon YYYY without locale quirks", () => {
    // 2026-09-05T10:00:00Z -> 05 Sep 2026 (never 'Sept')
    expect(formatIstShortDate(new Date("2026-09-05T10:00:00.000Z"))).toBe("05 Sep 2026");

    // 2026-12-02T19:00:00Z is 2026-12-03 00:30:00 IST
    expect(formatIstShortDate(new Date("2026-12-02T19:00:00.000Z"))).toBe("03 Dec 2026");

    expect(pickLatestShortDate("29 Nov 2026", "02 Dec 2026")).toBe("02 Dec 2026");
    expect(pickLatestShortDate("15 Dec 2026", "02 Dec 2026")).toBe("15 Dec 2026");
  });

  it("stamps index.html, translations.js, and src/lib/site-meta.ts cleanly and is idempotent", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ashiana-stamp-"));
    try {
      fs.mkdirSync(path.join(tmpRoot, "src", "lib"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, "index.html"),
        `<span class="hero-stat-val" data-i18n="stat_last_updated_val">29 Nov 2026</span>
<span data-i18n="stat_last_updated_val">29 Nov 2026</span>`,
        "utf8"
      );
      fs.writeFileSync(
        path.join(tmpRoot, "translations.js"),
        `en: { stat_last_updated_val: "29 Nov 2026" },
hi: { stat_last_updated_val: "29 Nov 2026" },
mr: { stat_last_updated_val: "29 Nov 2026" }`,
        "utf8"
      );
      fs.writeFileSync(
        path.join(tmpRoot, "src", "lib", "site-meta.ts"),
        `export const SITE_LAST_UPDATED = "29 Nov 2026";\n`,
        "utf8"
      );

      const firstRun = stampLastUpdatedInRepo(tmpRoot, "02 Dec 2026");
      expect(firstRun).toEqual(["index.html", "translations.js", "src/lib/site-meta.ts"]);

      expect(fs.readFileSync(path.join(tmpRoot, "index.html"), "utf8")).toBe(
        `<span class="hero-stat-val" data-i18n="stat_last_updated_val">02 Dec 2026</span>
<span data-i18n="stat_last_updated_val">02 Dec 2026</span>`
      );
      expect(fs.readFileSync(path.join(tmpRoot, "translations.js"), "utf8")).not.toContain("29 Nov 2026");
      expect(fs.readFileSync(path.join(tmpRoot, "src", "lib", "site-meta.ts"), "utf8")).toBe(
        `export const SITE_LAST_UPDATED = "02 Dec 2026";\n`
      );

      const secondRun = stampLastUpdatedInRepo(tmpRoot, "02 Dec 2026");
      expect(secondRun).toEqual([]);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
