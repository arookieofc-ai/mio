import { expect, it } from 'vitest'
import { keybindingFromInputWithOptions } from './input'

it('records a Cmd+Ctrl chord with both modifiers named on every platform', () => {
  const input = { key: 'k', code: 'KeyK', meta: true, control: true, alt: false, shift: false }
  expect(keybindingFromInputWithOptions(input, 'darwin')).toEqual({ ok: true, value: 'Cmd+Ctrl+K' })
  expect(keybindingFromInputWithOptions(input, 'win32')).toEqual({ ok: true, value: 'Cmd+Ctrl+K' })
})
