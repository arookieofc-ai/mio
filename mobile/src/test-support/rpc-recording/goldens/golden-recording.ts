import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeGoldenFile } from './golden-difference'
import { internRecording } from './golden-value-pool'
import type { Recording } from '../scenarios/recording-scenario'

// Version 6 omits provenance; each run derives recordings from the current tree.
export const GOLDEN_FORMAT_VERSION = 6
export type GoldenRecording = {
  goldenFormatVersion: number
  operation: string
  family: string
  namedDeltas: string[]
  recording: Recording
}

export function recordHint(id: string): string {
  return `If the change is intended, re-record it: pnpm --dir mobile rpc:record ${id}`
}
function goldenBytes(golden: GoldenRecording): string {
  const { recording: _value, ...header } = golden
  const interned = internRecording(golden.recording)
  return `${JSON.stringify({ ...header, values: interned.values, recording: interned.recording })}\n`
}
export function readGolden(directory: string, id: string): GoldenRecording {
  const path = goldenPath(directory, id)
  if (!existsSync(path)) {
    throw new Error(`No golden recorded for ${id}. Record it: pnpm --dir mobile rpc:record ${id}`)
  }
  const file: unknown = withRecordHint(id, () => JSON.parse(readFileSync(path, 'utf8')))
  const version =
    file && typeof file === 'object' && 'goldenFormatVersion' in file
      ? file.goldenFormatVersion
      : undefined
  if (version !== GOLDEN_FORMAT_VERSION) {
    throw new Error(
      `Golden ${id} has format version ${JSON.stringify(version)}; this reader requires ${GOLDEN_FORMAT_VERSION}.\n${recordHint(id)}`
    )
  }
  return withRecordHint(id, () => ({
    goldenFormatVersion: GOLDEN_FORMAT_VERSION,
    ...decodeGoldenFile(file, id)
  }))
}
function withRecordHint<T>(id: string, read: () => T): T {
  try {
    return read()
  } catch (error) {
    throw new Error(
      `Golden ${id}: ${error instanceof Error ? error.message : String(error)}\n${recordHint(id)}`
    )
  }
}
export async function writeGolden(
  directory: string,
  golden: GoldenRecording,
  mode: string
): Promise<void> {
  if (mode !== '--record') {
    throw new Error('Golden writes require --record')
  }
  mkdirSync(directory, { recursive: true })
  writeFileSync(goldenPath(directory, golden.recording.scenario), goldenBytes(golden))
}
function goldenPath(directory: string, id: string): string {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) {
    throw new Error(`Unsafe scenario id: ${id}`)
  }
  return join(directory, `${id}.json`)
}
