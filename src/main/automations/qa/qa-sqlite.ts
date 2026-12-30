import type { SqliteStatement } from '../../sqlite/sqlite-statement'

export type QaDatabase = {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
  close(): void
}
