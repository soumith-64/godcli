import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

/** Folders in the app's own data where agents work apart from the project and from each other. */
export class Workspaces {
  constructor(private readonly baseDir: string) {}

  folder(conversationId: string): string {
    if (!/^[\w-]+$/.test(conversationId)) throw new Error('Invalid conversation')
    return join(this.baseDir, conversationId)
  }
  async remove(conversationId: string): Promise<void> {
    await rm(this.folder(conversationId), { recursive: true, force: true, maxRetries: 3 })
  }
  /** Removes copies whose conversation no longer exists, such as after old conversations were cleared. */
  async sweep(conversationIds: string[]): Promise<void> {
    const kept = new Set(conversationIds)
    for (const name of await readdir(this.baseDir).catch(() => [])) if (!kept.has(name)) await this.remove(name).catch(() => {})
  }
}
