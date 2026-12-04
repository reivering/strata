import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import * as schema from './schema';

export type Db = LibSQLDatabase<typeof schema> & { $client: Client };

const sqlLiteral = (value: unknown): string => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object') return `'${JSON.stringify(value).replace(/'/g, "''")}'`;
  return `'${String(value).replace(/'/g, "''")}'`;
};

function columnDdl(col: ReturnType<typeof getTableConfig>['columns'][number], forAlter = false): string {
  const parts = [`"${col.name}"`, col.getSQLType()];
  if (col.primary) parts.push('PRIMARY KEY');
  // SQLite cannot ADD a NOT NULL column without a default.
  if (col.notNull && !col.primary && (!forAlter || col.hasDefault)) parts.push('NOT NULL');
  if (col.hasDefault && col.default !== undefined && typeof col.default !== 'function') {
    parts.push(`DEFAULT ${sqlLiteral(col.default)}`);
  }
  if (col.isUnique && !forAlter) parts.push('UNIQUE');
  return parts.join(' ');
}

/**
 * Auto-migration: create every table declared in schema.ts and add any column that a newer
 * schema introduced. Destructive changes are never applied automatically.
 */
export async function migrate(client: Client): Promise<void> {
  const tables = (Object.values(schema) as unknown[]).filter(
    (v): v is SQLiteTable => typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v
  );
  for (const table of tables) {
    const cfg = getTableConfig(table);
    await client.execute(
      `CREATE TABLE IF NOT EXISTS "${cfg.name}" (${cfg.columns.map((c) => columnDdl(c)).join(', ')})`
    );
    const existing = await client.execute(`PRAGMA table_info("${cfg.name}")`);
    const have = new Set(existing.rows.map((r) => String(r.name)));
    for (const col of cfg.columns) {
      if (!have.has(col.name)) {
        await client.execute(`ALTER TABLE "${cfg.name}" ADD COLUMN ${columnDdl(col, true)}`);
      }
    }
    for (const idx of cfg.indexes) {
      const cols = idx.config.columns.map((c) => `"${(c as { name: string }).name}"`).join(', ');
      await client.execute(`CREATE INDEX IF NOT EXISTS "${idx.config.name}" ON "${cfg.name}" (${cols})`);
    }
  }
}

/** Open (and migrate) a database. `url` is a libSQL URL such as `file:./data/strata.db` or `:memory:`. */
export async function openDb(url: string): Promise<Db> {
  if (url.startsWith('file:')) {
    const file = url.slice('file:'.length);
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  const client = createClient({ url });
  await client.execute('PRAGMA journal_mode = WAL').catch(() => undefined);
  await client.execute('PRAGMA foreign_keys = ON');
  await migrate(client);
  return drizzle(client, { schema }) as Db;
}
