import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

export interface Encryption {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(cipher: Buffer): string
  /** Leaves the app free while the system asks the person whether the key may be used. */
  decryptStringAsync(cipher: Buffer): Promise<{ result: string }>
}

/**
 * API keys, encrypted with a key held by the operating system (macOS Keychain, Windows DPAPI).
 * Without OS encryption nothing is stored: there is no plaintext fallback.
 */
export class Credentials {
  /** What `unlock` has read, by its encrypted form, so that a changed key is never confused with the old one. */
  private readonly unlocked = new Map<string, string>()

  /** `waiting` is called when the system takes a while, which means it is probably asking the person. */
  constructor(private readonly file: string, private readonly crypto: Encryption, private readonly waiting: () => void = () => {}, private readonly patience = 1500) {}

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
  /**
   * Reads saved keys ahead of `get`. After an update macOS asks for the password first, and `get` alone would stop
   * the whole app until that is answered.
   */
  async unlock(names: string[]): Promise<void> {
    const saved = this.load()
    const locked = names.map((name) => saved[name]).filter((c): c is string => !!c && !this.unlocked.has(c))
    if (locked.length === 0) return
    const timer = setTimeout(this.waiting, this.patience)
    try {
      for (const cipher of locked) this.unlocked.set(cipher, (await this.crypto.decryptStringAsync(Buffer.from(cipher, 'base64'))).result)
    } catch {
      // `get` tries the other way, and treats a key it cannot read as missing.
    } finally {
      clearTimeout(timer)
    }
  }
  get(name: string): string | null {
    const cipher = this.load()[name]
    if (!cipher) return null
    const known = this.unlocked.get(cipher)
    if (known !== undefined) return known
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
