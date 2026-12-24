import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

export interface Encryption {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(cipher: Buffer): string
}

/**
 * API keys, encrypted with a key held by the operating system (macOS Keychain, Windows DPAPI).
 * Without OS encryption nothing is stored: there is no plaintext fallback.
 */
export class Credentials {
  constructor(private readonly file: string, private readonly crypto: Encryption) {}

  get available(): boolean {
    return this.crypto.isEncryptionAvailable()
  }
  private load(): Record<string, string> {
    if (!existsSync(this.file)) return {}
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, string>
    } catch {
      return {}
    }
  }
  private save(data: Record<string, string>): void {
    const temp = `${this.file}.tmp`
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600 })
    renameSync(temp, this.file)
  }
  names(): string[] {
    return Object.keys(this.load())
  }
  has(name: string): boolean {
    return Object.hasOwn(this.load(), name)
  }
  get(name: string): string | null {
    const cipher = this.load()[name]
    if (!cipher) return null
    try {
      return this.crypto.decryptString(Buffer.from(cipher, 'base64'))
    } catch {
      return null
    }
  }
  set(name: string, value: string | null): void {
    const data = this.load()
    if (value === null) delete data[name]
    else {
      if (!this.available) throw new Error('This computer has no secure credential storage available, so the key was not saved.')
      data[name] = this.crypto.encryptString(value).toString('base64')
    }
    this.save(data)
  }
}
