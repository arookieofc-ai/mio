import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  resolveCompatibilityCliCommand,
  resolvePackagedWindowsCompatibilityCommand
} from './runtime-compatibility'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('resolvePackagedWindowsCompatibilityCommand', () => {
  it('accepts the packaged launcher path a shared tool process publishes', () => {
    vi.stubEnv('MIO_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv(
      'MIO_CLI_COMMAND',
      'C:\\Users\\alice\\AppData\\Local\\Programs\\mio\\resources\\bin\\mio.exe'
    )
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('mio')
  })

  it('accepts a POSIX launcher path', () => {
    vi.stubEnv('MIO_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('MIO_CLI_COMMAND', '/opt/stably-mio/bin/mio')
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('mio')
  })

  it('accepts mixed-case Windows executable basenames', () => {
    vi.stubEnv('MIO_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('MIO_CLI_COMMAND', 'C:\\Program Files\\Mio\\resources\\bin\\Mio.exe')
    expect(resolvePackagedWindowsCompatibilityCommand()).toBe('mio')
  })

  it('still refuses anything that is not the Mio launcher', () => {
    vi.stubEnv('MIO_WINDOWS_PACKAGED_CLI_LAUNCHER', '1')
    vi.stubEnv('MIO_CLI_COMMAND', 'C:\\Tools\\mio-dev.exe')
    expect(() => resolvePackagedWindowsCompatibilityCommand()).toThrow(
      'did not provide a valid resume command'
    )
  })
})

describe('resolveCompatibilityCliCommand', () => {
  it('names a dev launcher path as mio-dev', () => {
    vi.stubEnv('MIO_CLI_COMMAND', '/home/alice/mio/out/mio-dev')
    expect(resolveCompatibilityCliCommand()).toBe('mio-dev')
  })
})
