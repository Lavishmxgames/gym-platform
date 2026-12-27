import { defineConfig } from "drizzle-kit";
import { drizzleCredentials } from "./scripts/tls.mjs";

// DATABASE_URL comes from the environment, never from a default file, so nobody migrates a database by accident.
// Locally use `pnpm db:migrate:dev` or `pnpm db:migrate:qae`, which load packages/db/.env.dev.local or .env.qae.local.
// CI and servers set DATABASE_URL directly and call `pnpm db:migrate`.
const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  ...(url ? { dbCredentials: drizzleCredentials(url) } : {}),
});
