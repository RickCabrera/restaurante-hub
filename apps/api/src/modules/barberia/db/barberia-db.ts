import { Inject } from '@nestjs/common';
import type { Pool } from 'pg';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PG_POOL } from '../../../db/db.module';
import * as schema from './schema';

export type BDb = NodePgDatabase<typeof schema>;
export type BTx = Parameters<Parameters<BDb['transaction']>[0]>[0];
export type BDbOrTx = BDb | BTx;

export const BDB = Symbol('BARBERIA_DB');
export const InjectBDb = () => Inject(BDB);

/** Drizzle con el schema "barberia" sobre el MISMO pool de Postgres que el resto de la app. */
export const barberiaDbProvider = {
  provide: BDB,
  inject: [PG_POOL],
  useFactory: (pool: Pool) => drizzle(pool, { schema, casing: 'snake_case' }),
};

export function createBarberiaDb(pool: Pool): BDb {
  return drizzle(pool, { schema, casing: 'snake_case' });
}
