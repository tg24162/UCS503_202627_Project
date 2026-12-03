/* Tiny dependency-free test harness + node:sqlite adapter for the repository layer. */
import { randomBytes as nodeRandomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Db, SqlParam } from '../src/db/types';
import { runMigrations } from '../src/db/migrations';
import { setRandomSource } from '../src/services/passwordHasher';

setRandomSource((n) => new Uint8Array(nodeRandomBytes(n)));

type TestFn = () => void | Promise<void>;
const tests: { name: string; fn: TestFn }[] = [];
export function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

export class AssertionError extends Error {}
export function eq<T>(actual: T, expected: T, msg = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new AssertionError(`${msg}\n    expected: ${e}\n    actual:   ${a}`);
}
export function ok(cond: unknown, msg = 'expected truthy') {
  if (!cond) throw new AssertionError(msg);
}
export async function rejects(p: Promise<unknown>, match: RegExp) {
  try {
    await p;
  } catch (e) {
    if (!match.test(String((e as Error).message))) throw new AssertionError(`wrong error: ${(e as Error).message}`);
    return;
  }
  throw new AssertionError(`expected rejection matching ${match}`);
}

export async function run() {
  let passed = 0;
  const failures: string[] = [];
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log(`  ✓ ${t.name}`);
    } catch (e) {
      failures.push(t.name);
      console.log(`  ✗ ${t.name}\n    ${(e as Error).message}`);
    }
  }
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

/** Fresh in-memory database with all migrations applied (or none, for migration tests). */
export async function memoryDb(migrate = true): Promise<Db> {
  const native = new DatabaseSync(':memory:');
  native.exec('PRAGMA foreign_keys = ON');
  const norm = (p: SqlParam[] = []) => p;
  let depth = 0;
  const db: Db = {
    async run(sql, params) {
      const r = native.prepare(sql).run(...norm(params));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async all<T>(sql: string, params?: SqlParam[]) {
      return native.prepare(sql).all(...norm(params)) as T[];
    },
    async first<T>(sql: string, params?: SqlParam[]) {
      return (native.prepare(sql).get(...norm(params)) as T) ?? null;
    },
    async exec(sql) {
      native.exec(sql);
    },
    async transaction(task) {
      if (depth > 0) throw new Error('nested transaction'); // mirrors expo-sqlite behaviour
      depth++;
      native.exec('BEGIN');
      try {
        await task();
        native.exec('COMMIT');
      } catch (e) {
        native.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  };
  if (migrate) await runMigrations(db);
  return db;
}
