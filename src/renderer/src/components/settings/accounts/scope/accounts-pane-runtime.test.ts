import { describe, expect, it } from 'vitest'
import { getDefaultSettings } from '../../../../../../shared/mio-profiles/constants'
import { getSelectedAccountRuntime } from './accounts-pane-runtime'

const baseSettings = getDefaultSettings('/tmp')

function wslSettings(distro: string | null) {
  return {
    ...baseSettings,
    localAccountRuntime: 'wsl' as const,
    localAccountWslDistro: distro
  }
}

describe('getSelectedAccountRuntime', () => {
  it('keeps a missing pinned distro concrete and marks it unavailable', () => {
    expect(
      getSelectedAccountRuntime(wslSettings('Missing'), true, true, ['Ubuntu'], false)
    ).toMatchObject({
      runtime: 'wsl',
      wslDistro: 'Missing',
      wslDefault: false,
      unavailable: true,
      label: 'WSL Missing'
    })
  })

  it('uses the installed spelling for a case-insensitive distro match', () => {
    expect(
      getSelectedAccountRuntime(wslSettings('ubuntu'), true, true, ['Ubuntu'], false)
    ).toMatchObject({
      wslDistro: 'Ubuntu',
      wslDefault: false,
      unavailable: false
    })
  })

  it('keeps the pinned distro read-only until the capabilities refresh confirms it', () => {
    expect(getSelectedAccountRuntime(wslSettings('Ubuntu'), true, false, [], true)).toMatchObject({
      wslDistro: 'Ubuntu',
      wslDefault: false,
      unavailable: true
    })
  })

  it('marks an unresolved default target unavailable while loading or empty', () => {
    expect(
      getSelectedAccountRuntime(wslSettings(null), true, true, ['Ubuntu'], true)
    ).toMatchObject({
      wslDistro: null,
      wslDefault: true,
      unavailable: true
    })
    expect(getSelectedAccountRuntime(wslSettings(null), true, true, [], false)).toMatchObject({
      wslDistro: null,
      unavailable: true
    })
  })

  it('resolves the default WSL lane to the first installed distro once loaded', () => {
    expect(
      getSelectedAccountRuntime(wslSettings(null), true, true, ['', ' Ubuntu ', 'Debian'], false)
    ).toMatchObject({
      wslDistro: 'Ubuntu',
      wslDefault: true,
      unavailable: false,
      label: 'WSL Ubuntu'
    })
  })

  it('marks WSL unavailable after loading finishes or WSL is missing', () => {
    expect(
      getSelectedAccountRuntime(wslSettings('Ubuntu'), true, false, ['Ubuntu'], false)
    ).toMatchObject({
      wslDistro: 'Ubuntu',
      unavailable: true
    })
  })

  it('keeps a WSL host distro unavailable when it disappears', () => {
    expect(
      getSelectedAccountRuntime(baseSettings, false, true, ['Ubuntu'], false, 'Debian')
    ).toMatchObject({
      runtime: 'wsl',
      wslDistro: 'Debian',
      unavailable: true
    })
  })

  it('leaves the host runtime unaffected by WSL availability', () => {
    expect(
      getSelectedAccountRuntime(
        { ...baseSettings, localAccountRuntime: 'host' },
        true,
        false,
        [],
        false
      )
    ).toMatchObject({ runtime: 'host' })
  })
})
