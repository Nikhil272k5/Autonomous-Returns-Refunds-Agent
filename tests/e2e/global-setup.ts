import { spawnSync } from "node:child_process";
import path from "node:path";

/** Resets and seeds the database so every E2E run starts from the same demo state. */
export default function globalSetup() {
  if (process.env.E2E_SKIP_SEED) return;
  const run = (args: string[]) => {
    const r = spawnSync(process.execPath, args, { env: process.env, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`E2E database setup failed:\n${r.stdout}\n${r.stderr}`);
  };
  run([path.resolve("node_modules/prisma/build/index.js"), "migrate", "reset", "--force"]);
  run([path.resolve("node_modules/tsx/dist/cli.mjs"), "prisma/seed.ts"]);
}
