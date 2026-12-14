import { describe, expect, it } from 'vitest'
import { buildNativeDeleteEnv } from './session-delete-command'

describe('buildNativeDeleteEnv', () => {
  it('clears and overrides store env keys case-insensitively on Windows only', () => {
    const baseEnv: NodeJS.ProcessEnv = {
      PATH: '/usr/bin',
      codex_home: 'C:\\stale-codex',
      OpenCode_Db: 'C:\\stale\\opencode.db',
      xdg_data_home: 'C:\\stale-xdg'
    }

    const clearedWin = buildNativeDeleteEnv(
      baseEnv,
      {},
      ['CODEX_HOME', 'OPENCODE_DB', 'XDG_DATA_HOME'],
      'win32'
    )
    expect(clearedWin).toEqual({ PATH: '/usr/bin' })

    const overriddenWin = buildNativeDeleteEnv(
      baseEnv,
      { CODEX_HOME: 'C:\\target-codex', OPENCODE_DB: 'C:\\target\\opencode.db' },
      [],
      'win32'
    )
    expect(overriddenWin).toEqual({
      PATH: '/usr/bin',
      xdg_data_home: 'C:\\stale-xdg',
      CODEX_HOME: 'C:\\target-codex',
      OPENCODE_DB: 'C:\\target\\opencode.db'
    })

    const clearedPosix = buildNativeDeleteEnv(
      { ...baseEnv, CODEX_HOME: '/upper-codex' },
      {},
      ['CODEX_HOME'],
      'linux'
    )
    expect(clearedPosix).toEqual(baseEnv)
  })
})
