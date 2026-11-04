import { defineConfig } from "drizzle-kit";

// Local runs read DATABASE_URL from packages/db/.env.local. CI and servers set it directly.
try {
  process.loadEnvFile(".env.local");
} catch {
  // no local file, rely on the environment
}

const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  ...(url ? { dbCredentials: { url, ssl: "require" } } : {}),
});
