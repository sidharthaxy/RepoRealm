import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Local development keeps settings in packages/server/.env (git-ignored); hosts set real env vars.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Migrations need a direct (unpooled) connection; Neon gives one as DIRECT_URL.
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
});
