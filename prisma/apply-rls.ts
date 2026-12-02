import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

async function main() {
  const prisma = new PrismaClient();
  const sqlPath = path.join(process.cwd(), "prisma", "rls.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  // Split statements carefully while preserving $$ plpgsql blocks
  const statements: string[] = [];
  let current = "";
  let inDollarQuote = false;
  const lines = sql.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("--") && !inDollarQuote) continue;
    const dollarMatches = line.match(/\$\$/g);
    if (dollarMatches && dollarMatches.length % 2 === 1) {
      inDollarQuote = !inDollarQuote;
    }
    current += line + "\n";
    if (!inDollarQuote && trimmed.endsWith(";")) {
      if (current.trim().length > 0) {
        statements.push(current.trim());
      }
      current = "";
    }
  }

  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(stmt);
  }

  console.log(`Applied ${statements.length} PostgreSQL RLS & immutability statements successfully.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("Failed to apply RLS policies:", err);
  process.exit(1);
});
