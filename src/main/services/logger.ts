import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { LogEntry } from '@shared/types'
import { redact } from './redact'

const MAX_ENTRIES = 1000
const MAX_FILE = 2_000_000

/** Keeps recent entries for the Logs panel and appends them, redacted, to a local file. */
export class Logger {
  private entries: LogEntry[] = []
  private file: string | null = null
  onEntry: (entry: LogEntry) => void = () => {}

  writeTo(dir: string): void {
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'neurodesk.log')
    if (existsSync(this.file) && statSync(this.file).size > MAX_FILE) renameSync(this.file, `${this.file}.1`)
  }
  info(scope: string, message: string): void {
    this.add('info', scope, message)
  }
  warn(scope: string, message: string): void {
    this.add('warn', scope, message)
  }
  error(scope: string, error: unknown): void {
    this.add('error', scope, error instanceof Error ? error.message : String(error))
  }
  list(): LogEntry[] {
    return this.entries
  }
  private add(level: LogEntry['level'], scope: string, message: string): void {
    const entry: LogEntry = { time: Date.now(), level, scope, message: redact(message).slice(0, 4000) }
    this.entries.push(entry)
    if (this.entries.length > MAX_ENTRIES) this.entries.splice(0, this.entries.length - MAX_ENTRIES)
    if (this.file) {
      try {
        appendFileSync(this.file, `${new Date(entry.time).toISOString()} ${level} [${scope}] ${entry.message}\n`)
      } catch {
        this.file = null
      }
    }
    this.onEntry(entry)
  }
}

export const log = new Logger()
