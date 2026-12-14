import { describe, expect, it } from 'vitest'
import { RuntimeRpcCallError } from '../../../../runtime/rpc/calls/runtime-rpc-result'
import {
  isolateBidi,
  PreservedBranchRendererRefusal,
  preservedBranchFailureCopy,
  toPreservedBranchForceDeleteFailure,
  type PreservedBranchFailureCopy
} from './preserved-branch-force-delete-failure'

const BRANCH = 'feature/x'
const IPC = "Error invoking remote method 'worktrees:forceDeletePreservedBranch': Error: "
const AMBIGUOUS_SELECTOR =
  "Workspace identity is ambiguous across hosts: id:repo::/tmp/Error occurred in handler for 'x': y. Retry with an explicit host."

function rpc(code: string, message: string): RuntimeRpcCallError {
  return new RuntimeRpcCallError({ id: '1', ok: false, error: { code, message } })
}

describe('toPreservedBranchForceDeleteFailure', () => {
  it.each([
    ['old host flattened token', rpc('runtime_error', 'repo_not_found'), 'project_unavailable'],
    ['passthrough code', rpc('runtime_unavailable', 'runtime_unavailable'), 'runtime_unavailable'],
    [
      'RPC English',
      rpc('runtime_error', `Local branch "${BRANCH}" is checked out in another worktree.`),
      'branch_checked_out'
    ],
    ['suffix is not a token', rpc('runtime_error', 'Host said: runtime_unavailable'), null],
    ['specific code beats its message', rpc('timeout', 'repo_not_found'), null],
    [
      'outermost specific code stops the cause walk',
      Object.assign(new Error('refused'), { code: 'forbidden', cause: { code: 'repo_not_found' } }),
      null
    ],
    [
      'generic wrapper defers to its cause',
      Object.assign(new Error('x'), { code: 'runtime_error', cause: { code: 'repo_not_found' } }),
      'project_unavailable'
    ],
    [
      'ambiguous owner stays unknown',
      new Error('Workspace identity is ambiguous across hosts. Refresh projects and try again.'),
      null
    ],
    [
      'multiple pending text without its renderer sentinel',
      new Error(
        `Multiple preserved branch cleanups are pending for "${BRANCH}"; specify the host.`
      ),
      null
    ],
    [
      'multiple pending sentinel',
      new PreservedBranchRendererRefusal('host_multiple_pending', 'any text'),
      'host_multiple_pending'
    ]
  ])('%s', (_name, err, expected) => {
    expect(toPreservedBranchForceDeleteFailure(err, BRANCH).refusalCode).toBe(expected)
  })

  it('never reads a cause past the outermost specific code', () => {
    const cause = {}
    Object.defineProperty(cause, 'code', {
      get() {
        throw new Error('deep getter')
      }
    })
    const err = Object.assign(new Error('repo_not_found'), { code: 'timeout', cause })
    expect(toPreservedBranchForceDeleteFailure(err, BRANCH).refusalCode).toBeNull()
  })

  it('preserves the host selector when the path contains wrapper-like text', () => {
    const failure = toPreservedBranchForceDeleteFailure(
      rpc('runtime_error', AMBIGUOUS_SELECTOR),
      BRANCH
    )
    expect(failure.refusalCode).toBe('host_ambiguous')
    expect(failure.detail).toBe(AMBIGUOUS_SELECTOR)
  })

  it('keeps a wrapper-like RPC message intact', () => {
    const message = `${IPC}repo_not_found`
    expect(toPreservedBranchForceDeleteFailure(rpc('runtime_error', message), BRANCH)).toEqual({
      ok: false,
      error: message,
      detail: message,
      refusalCode: null
    })
  })

  it('reads non-Error throws as text', () => {
    expect(toPreservedBranchForceDeleteFailure('a\nb', BRANCH)).toEqual({
      ok: false,
      error: 'a\nb',
      detail: 'a\nb',
      refusalCode: null
    })
  })
})

describe('preservedBranchFailureCopy', () => {
  function unknown(detail: string): PreservedBranchFailureCopy {
    return preservedBranchFailureCopy({ ok: false, error: detail, detail, refusalCode: null })
  }

  it('normalizes line breaks without collapsing Git whitespace', () => {
    expect(
      unknown('fatal: cannot lock ref\u2028hint:\n    retry\u000Blater\u000Cnow\r\n\tdone').detail
    ).toBe('fatal: cannot lock ref\nhint:\n    retry\nlater\nnow\n\tdone')
  })

  it('drops bidi and other hiding characters from Details', () => {
    expect(unknown('a\u202Eb\u2066c\u0007').detail).toBe('abc')
  })

  it('offers no Details for blank host text', () => {
    expect(unknown(' \r\n\u0085\u200B ').detail).toBeUndefined()
  })

  it('reports an ambiguous route without its host text', () => {
    const failure = toPreservedBranchForceDeleteFailure(
      new PreservedBranchRendererRefusal('host_multiple_pending', 'raw'),
      'a\u202Eb'
    )
    expect(failure.error).toBe('raw')
    expect(preservedBranchFailureCopy(failure).detail).toBeUndefined()
  })
})

describe('display isolation', () => {
  it('cannot be escaped by an embedded PDI and override', () => {
    expect(isolateBidi('a\u2069\u202Eb')).toBe('\u2068ab\u2069')
  })
})
