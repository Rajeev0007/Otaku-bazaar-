import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { LATEST_MIGRATION } from "@/server/setup";

describe("database setup guard", () => {
  it("LATEST_MIGRATION is the newest migration folder", () => {
    const folders = readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(LATEST_MIGRATION).toBe(folders.at(-1));
  });
});

/** Runs scripts/db-target.mjs with only the given variables. */
function target(env: Record<string, string>) {
  const out = execFileSync("node", ["scripts/db-target.mjs"], { env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return out;
}

describe("migration target (scripts/db-target.mjs)", () => {
  const pooled = "postgresql://u:p@ep-cool-1-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
  const directSame = "postgresql://u:p@ep-cool-1.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
  const directOther = "postgresql://u:p@ep-other-9.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

  it("uses the unpooled URL when it is the same database", () => {
    expect(target({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: directSame })).toBe(directSame);
  });
  it("migrates the site's database when the unpooled URL points elsewhere", () => {
    const out = target({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: directOther });
    expect(new URL(out).hostname).toBe("ep-cool-1.ap-southeast-1.aws.neon.tech");
    expect(new URL(out).pathname).toBe("/neondb");
  });
  it("derives a direct URL when only the pooled one exists", () => {
    expect(new URL(target({ DATABASE_URL: `${pooled}&pgbouncer=true` })).hostname).toBe("ep-cool-1.ap-southeast-1.aws.neon.tech");
    expect(target({ DATABASE_URL: `${pooled}&pgbouncer=true` })).not.toContain("pgbouncer");
  });
  it("leaves non-Neon URLs alone", () => {
    expect(target({ DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/otaku" })).toBe("postgresql://postgres@127.0.0.1:5432/otaku");
  });
});
