/**
 * Minimal database interface used by every repository.
 *
 * Repositories depend on this interface rather than on expo-sqlite directly so that
 * the exact same SQL and business logic can be exercised by the Node test-suite
 * (tests/ uses Node's built-in node:sqlite behind an adapter with this shape).
 */
export type SqlParam = string | number | null;

export interface RunResult {
  lastInsertRowId: number;
  changes: number;
}

export interface Db {
  run(sql: string, params?: SqlParam[]): Promise<RunResult>;
  all<T>(sql: string, params?: SqlParam[]): Promise<T[]>;
  first<T>(sql: string, params?: SqlParam[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  /** Runs `task` inside BEGIN/COMMIT, rolling back if it throws. */
  transaction(task: () => Promise<void>): Promise<void>;
}
