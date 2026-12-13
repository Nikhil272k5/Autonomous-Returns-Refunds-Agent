import { spawnSync } from "node:child_process";
import path from "node:path";

/** Applies all migrations to a clean test database once before the integration suite. */
export default function setup() {
  const url =
    process.env.TEST_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5433/refundops_test?schema=public";
  if (!/_test\b/.test(url))
    throw new Error("Refusing to reset a database whose name does not contain '_test'");
  const prisma = path.resolve("node_modules/prisma/build/index.js");
  const res = spawnSync(process.execPath, [prisma, "migrate", "reset", "--force"], {
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
  });
  if (res.status !== 0) throw new Error(`Test database migration failed:\n${res.stdout}\n${res.stderr}`);
}
