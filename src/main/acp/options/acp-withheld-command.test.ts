import { expect, it } from 'vitest'
import { HERMES_ACP_DIALECT } from '../acp-dialects/hermes-dialect'
import { isAcpWithheldCommand } from './acp-session-slash-command'

it('matches withheld commands in any case but keeps longer names', () => {
  expect(isAcpWithheldCommand(HERMES_ACP_DIALECT, 'reset')).toBe(true)
  expect(isAcpWithheldCommand(HERMES_ACP_DIALECT, 'Reset')).toBe(true)
  expect(isAcpWithheldCommand(HERMES_ACP_DIALECT, 'Resets')).toBe(false)
})
