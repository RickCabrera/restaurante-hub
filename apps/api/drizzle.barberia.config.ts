import { defineConfig } from 'drizzle-kit';

// Migraciones del schema "barberia" (servicio de barbería). Separadas de las del restaurante (./drizzle).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/modules/barberia/db/schema.ts',
  out: './drizzle-barberia',
  casing: 'snake_case',
  schemaFilter: ['barberia'],
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/restaurante_hub' },
});
