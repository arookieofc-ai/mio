import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

type Addon = {
  getProcessCreationTime?: (pid: number) => number | undefined
  getProcessList: (
    callback: (
      rows: { pid: number; commandLine?: string; creationTimeMs?: number }[] | undefined
    ) => void,
    flags: number
  ) => void
}

const addonRequire = createRequire(import.meta.url)

// Same resolution as the patched lib/index.js: the per-ABI build wins over build/Release.
function addonPath(): string {
  const packageEntry = addonRequire.resolve('@vscode/windows-process-tree')
  const packageDir = join(packageEntry, '..', '..')
  const perAbi = join(
    packageDir,
    'build',
    `mio-napi-win32-${process.arch}`,
    'windows_process_tree.node'
  )
  return existsSync(perAbi)
    ? perAbi
    : join(packageDir, 'build', 'Release', 'windows_process_tree.node')
}

function loadAddon(): Addon {
  const addon: Addon = addonRequire(addonPath())
  return addon
}

// Windows must load our binary: the unpatched prebuilt emits identical text and would pass if skipped.
describe.runIf(process.platform === 'win32')('windows-process-tree command line addon', () => {
  let addon: Addon
  beforeAll(() => {
    addon = loadAddon()
  })
  const children: { kill: () => void }[] = []
  afterAll(() => {
    for (const child of children) {
      try {
        child.kill()
      } catch {
        // already gone
      }
    }
  })

  const scan = async (): Promise<Map<number, string>> =>
    new Promise((resolveScan) => {
      addon.getProcessList((rows) => {
        resolveScan(new Map((rows ?? []).map((row) => [row.pid, row.commandLine ?? ''])))
      }, 2 /* ProcessDataFlag.CommandLine */)
    })

  it('was built from the patched source, not the published prebuild', () => {
    // Import inspection distinguishes patched binaries; successful require and matching output cannot.
    const binary = readFileSync(addonPath())
    expect(binary.includes('ReadProcessMemory')).toBe(false)
  })

  it('recovers command lines byte-for-byte, quoting and trailing spaces included', async () => {
    const marker = `mio-cmdline-${Date.now()}`
    // Quotes and trailing whitespace are exactly what a re-quoting bug eats.
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)', `"${marker}"  `], {
      windowsHide: true,
      stdio: 'ignore'
    })
    children.push(child)
    await new Promise((r) => setTimeout(r, 400))

    const rows = await scan()
    const command = rows.get(child.pid!)
    expect(command).toBeDefined()
    expect(command).toContain(marker)
    expect(command!.endsWith('  "') || command!.endsWith('  ')).toBe(true)
  })

  it('reports the querying process and most of the table', async () => {
    const rows = await scan()
    expect(rows.has(process.pid)).toBe(true)
    const recovered = [...rows.values()].filter((command) => command.length > 0)
    // Protected and cross-session processes legitimately deny a handle; a
    // wholesale regression would show up as almost nothing recovered.
    expect(recovered.length).toBeGreaterThan(rows.size * 0.25)
  })

  it('reads creation times for access-denied processes without opening a process handle', async () => {
    const rows = await new Promise<{ pid: number; creationTimeMs?: number }[]>((resolveScan) => {
      addon.getProcessList((list) => resolveScan(list ?? []), 4 /* ProcessDataFlag.CreationTime */)
    })
    const accessDenied = rows.filter((row) => {
      try {
        process.kill(row.pid, 0)
        return false
      } catch (error) {
        return (
          typeof error === 'object' && error !== null && 'code' in error && error.code === 'EPERM'
        )
      }
    })
    const protectedRow =
      accessDenied.find((row) => row.pid !== 4) ??
      accessDenied[0] ??
      rows.find((row) => row.pid === 4)
    expect(protectedRow).toBeDefined()
    expect(typeof protectedRow?.creationTimeMs).toBe('number')
    expect(protectedRow?.creationTimeMs).toBeGreaterThan(Date.parse('2020-01-01T00:00:00Z'))
    expect(addon.getProcessCreationTime?.(protectedRow!.pid)).toBe(protectedRow?.creationTimeMs)
  })
})
