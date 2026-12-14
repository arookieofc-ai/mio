import { expect, it } from 'vitest'
import { keybindingFromInputWithOptions, keyTokenFromInput } from './input'
import { keybindingMatchesInput } from './matching-input'

it('records a Cmd+Ctrl chord with both modifiers named on every platform', () => {
  const input = { key: 'k', code: 'KeyK', meta: true, control: true, alt: false, shift: false }
  expect(keybindingFromInputWithOptions(input, 'darwin')).toEqual({ ok: true, value: 'Cmd+Ctrl+K' })
  expect(keybindingFromInputWithOptions(input, 'win32')).toEqual({ ok: true, value: 'Cmd+Ctrl+K' })
})

it('records and matches a non-Latin Alt+letter by its physical key on Windows and Linux', () => {
  const russianAltW = { key: 'ц', code: 'KeyW', alt: true }
  expect(keyTokenFromInput(russianAltW, 'win32')).toBe('W')
  expect(keybindingFromInputWithOptions(russianAltW, 'win32')).toEqual({
    ok: true,
    value: 'Alt+W'
  })
  expect(keybindingMatchesInput('Alt+W', russianAltW, 'win32')).toBe(true)
  expect(keybindingMatchesInput('Alt+W', russianAltW, 'linux')).toBe(true)
})
