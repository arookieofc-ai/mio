import { describe, expect, it } from 'vitest'
import { resolveHookCommand } from './windows-hook-command'

describe.skipIf(process.platform === 'win32')('resolveHookCommand', () => {
  it('runs fail-fast hooks with set -e and leaves prechecks with the last line deciding', async () => {
    const hook = await resolveHookCommand('exit 7\necho after')
    expect(hook.command).toContain('set -e')

    const precheck = await resolveHookCommand('exit 7\necho after', { failFast: false })
    expect(precheck.command).toBe('exit 7\necho after')
  })
})
