import { copyFileSync, existsSync, renameSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { MIGRATIONS } from './migrations'

export type Row = Record<string, unknown>

export class Database {
  private readonly db: DatabaseSync

  constructor(readonly path: string, migrations: string[] = MIGRATIONS) {
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;')
      this.migrate(migrations)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  get version(): number {
    return Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version)
  }

  private migrate(migrations: string[]): void {
    const from = this.version
    if (from > migrations.length) {
      throw new Error(`This database was created by a newer version of NeuroDesk AI (schema ${from}).`)
    }
    if (from === migrations.length) return
    if (from > 0 && this.path !== ':memory:') {
      // Fold the WAL into the main file first so the copy is complete.
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
      copyFileSync(this.path, `${this.path}.v${from}.bak`)
    }
    for (let i = from; i < migrations.length; i++) {
      this.transaction(() => {
        this.db.exec(migrations[i]!)
        this.db.exec(`PRAGMA user_version = ${i + 1}`)
      })
    }
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  all(sql: string, ...params: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...params) as Row[]
  }
  get(sql: string, ...params: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined
  }
  run(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...params).changes)
  }
  exec(sql: string): void {
    this.db.exec(sql)
  }
  close(): void {
    this.db.close()
  }
}

/**
 * Opens the database. A corrupt file is moved aside, never deleted, so its contents can still be recovered.
 * Returns the path of the set-aside file when that happened.
 */
export function openDatabase(path: string): { db: Database; recoveredFrom: string | null } {
  try {
    return { db: new Database(path), recoveredFrom: null }
  } catch (error) {
    const corrupt = /malformed|not a database|SQLITE_(CORRUPT|NOTADB)/i.test(String(error))
    if (!corrupt || !existsSync(path)) throw error
    const aside = `${path}.corrupt-${Date.now()}`
    renameSync(path, aside)
    for (const suffix of ['-wal', '-shm']) if (existsSync(path + suffix)) renameSync(path + suffix, aside + suffix)
    return { db: new Database(path), recoveredFrom: aside }
  }
}
