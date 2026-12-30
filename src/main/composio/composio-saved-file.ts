// A small JSON file whose updates are serialized and published durably. An unreadable file is
// never replaced, because doing so could silently drop pending cleanup work.
import { mkdir, readFile, rename } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { z } from 'zod'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'

export class ComposioSavedFile<T> {
  private lane: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly path: string,
    private readonly schema: z.ZodType<T>,
    private readonly empty: T
  ) {}

  async read(): Promise<T> {
    await this.lane
    return (await this.load()).held
  }

  update(change: (held: T) => T | null): Promise<void> {
    const run = this.lane.then(async () => {
      const { held, corrupt } = await this.load()
      const next = change(held)
      if (next === null) {
        return
      }
      if (corrupt) {
        await rename(this.path, `${this.path}.corrupt-${Date.now()}`)
      }
      await mkdir(dirname(this.path), { recursive: true })
      await writeFileDurable(
        durableWriteTempPath(this.path),
        this.path,
        `${JSON.stringify(next)}\n`,
        0o600
      )
    })
    this.lane = run.catch(() => undefined)
    return run
  }

  private async load(): Promise<{ held: T; corrupt: boolean }> {
    let contents: string
    try {
      contents = await readFile(this.path, 'utf8')
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        return { held: this.empty, corrupt: false }
      }
      throw error
    }
    try {
      return { held: this.schema.parse(JSON.parse(contents)), corrupt: false }
    } catch {
      return { held: this.empty, corrupt: true }
    }
  }
}
