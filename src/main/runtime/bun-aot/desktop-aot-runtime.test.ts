import { describe, expect, it } from 'vitest'
import { desktopHelperEnrollment, HelperStartupCircuit } from './desktop-aot-runtime'

describe('desktop helper startup', () => {
  it('counts only consecutive startup failures for one role in the rolling window', () => {
    const circuit = new HelperStartupCircuit()
    expect(circuit.failed('daemon', 0)).toBe(false)
    expect(circuit.failed('scanner', 1)).toBe(false)
    circuit.ready('scanner')
    expect(circuit.failed('scanner', 2)).toBe(false)
    expect(circuit.failed('daemon', 600_001)).toBe(false)
    expect(circuit.failed('daemon', 1_200_000)).toBe(true)
    circuit.ready('scanner')
    expect(circuit.tripped).toBe(true)
  })

  it('applies the platform and disable guards before an explicit opt-in', () => {
    const enabled = { MIO_TAURI_PACKAGED: '1', MIO_BUN_AOT_RUNTIME: '1' }
    expect(desktopHelperEnrollment('win32', '/data', enabled)).toBeUndefined()
    expect(desktopHelperEnrollment('linux', '/data', enabled)).toBe('opt_in')
    expect(
      desktopHelperEnrollment('darwin', '/data', {
        ...enabled,
        MIO_DISABLE_BUN_AOT_RUNTIME: '1'
      })
    ).toBeUndefined()
  })
})
