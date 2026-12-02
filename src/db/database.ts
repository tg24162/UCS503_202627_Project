import * as SQLite from 'expo-sqlite';
import { runMigrations } from './migrations';
import type { Db, SqlParam } from './types';

export const DATABASE_NAME = 'prudencemoney.db';

/** expo-sqlite implementation of the repository Db interface. */
function wrap(native: SQLite.SQLiteDatabase): Db {
  return {
    async run(sql, params: SqlParam[] = []) {
      const r = await native.runAsync(sql, params);
      return { lastInsertRowId: Number(r.lastInsertRowId), changes: r.changes };
    },
    all: (sql, params: SqlParam[] = []) => native.getAllAsync(sql, params),
    first: (sql, params: SqlParam[] = []) => native.getFirstAsync(sql, params),
    exec: (sql) => native.execAsync(sql),
    transaction: (task) => native.withTransactionAsync(task),
  };
}

let instance: Promise<Db> | null = null;

/** Opens the database once, enables foreign keys/WAL and applies pending migrations. */
export function getDatabase(): Promise<Db> {
  if (!instance) {
    instance = (async () => {
      const native = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await native.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      const db = wrap(native);
      await runMigrations(db);
      return db;
    })().catch((e) => {
      instance = null; // allow a retry from the UI
      throw e;
    });
  }
  return instance;
}
