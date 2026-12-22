import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'

export function writeClaudeProfilePointer(path: string, home: string): void {
  // Avoid rewriting the pointer on every launch.
  let currentHome: string | null = null
  try {
    currentHome = readFileSync(path, 'utf8')
  } catch {
    currentHome = null
  }
  if (currentHome !== home) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    writeFileAtomically(path, home, { mode: 0o600 })
  }
}
