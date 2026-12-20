// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { GraphComparison } from '../../../../shared/architecture/knowledge-graph-diff'
import type { useKnowledgeGraph } from './use-knowledge-graph'
import { KnowledgeGraphComparison } from './KnowledgeGraphComparison'

vi.mock('@/i18n/use-translate', () => ({
  useIntlLocale: () => 'en-US',
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

afterEach(cleanup)

function comparison(offset: number): GraphComparison {
  return {
    baseline: { digest: 'baseline', savedAt: 1 },
    nodes: { added: 0, removed: 0, modified: 0 },
    edges: { added: 0, removed: 0, modified: 0 },
    total: 150,
    offset,
    items: Array.from({ length: 30 }, (_, index) => ({
      kind: 'nodes' as const,
      change: 'added' as const,
      name: `node-${offset + index}`,
      id: `node-${offset + index}`,
      type: 'file'
    }))
  }
}

type GraphCall = ReturnType<typeof useKnowledgeGraph>['call']

function state(call: GraphCall, revision = 0): ReturnType<typeof useKnowledgeGraph> {
  return {
    call,
    revision,
    running: false,
    request: { text: '' },
    mode: 'compare',
    language: 'en',
    setRequest: () => {},
    response: undefined,
    scope: undefined,
    pending: false,
    sameCanvas: true,
    result: undefined,
    canceling: false,
    generate: () => {},
    cancel: async () => {},
    reload: () => {}
  }
}

function graphCallMock() {
  const mock =
    vi.fn<(method: string, params: Record<string, unknown>) => Promise<GraphComparison | null>>()
  async function call<T>(
    method: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    timeoutMs?: number
  ): Promise<T>
  async function call(
    method: string,
    params: Record<string, unknown>,
    _signal?: AbortSignal,
    _timeoutMs?: number
  ): Promise<unknown> {
    return mock(method, params)
  }
  return { call, mock }
}

it('bounds cached comparison pages and refetches an evicted page', async () => {
  const { call, mock } = graphCallMock()
  mock.mockResolvedValueOnce(comparison(0))
  mock.mockResolvedValueOnce(comparison(1 * 30))
  mock.mockResolvedValueOnce(comparison(2 * 30))
  mock.mockResolvedValueOnce(comparison(3 * 30))
  mock.mockResolvedValueOnce(comparison(4 * 30))
  mock.mockResolvedValueOnce(comparison(0))
  const view = render(
    <KnowledgeGraphComparison state={state(call)} digest="digest-a" onSelect={() => {}} />
  )

  await waitFor(() => expect(mock).toHaveBeenCalledTimes(1))
  for (let page = 1; page <= 4; page++) {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(page + 1))
    expect(screen.getByText(`${page * 30 + 1}–${page * 30 + 30} / 150`)).toBeTruthy()
  }

  for (let page = 3; page >= 1; page--) {
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(screen.getByText(`${page * 30 + 1}–${page * 30 + 30} / 150`)).toBeTruthy()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
  await waitFor(() => expect(mock).toHaveBeenCalledTimes(6))
  expect(screen.getByText('1–30 / 150')).toBeTruthy()
  view.unmount()
})

it('clears comparison pages when the digest or workspace call changes', async () => {
  const first = graphCallMock()
  first.mock.mockResolvedValue(comparison(0))
  const view = render(
    <KnowledgeGraphComparison state={state(first.call)} digest="digest-a" onSelect={() => {}} />
  )
  await waitFor(() => expect(first.mock).toHaveBeenCalledTimes(1))

  view.rerender(
    <KnowledgeGraphComparison state={state(first.call)} digest="digest-b" onSelect={() => {}} />
  )
  await waitFor(() => expect(first.mock).toHaveBeenCalledTimes(2))

  const second = graphCallMock()
  second.mock.mockResolvedValue(comparison(0))
  view.rerender(
    <KnowledgeGraphComparison state={state(second.call)} digest="digest-b" onSelect={() => {}} />
  )
  await waitFor(() => expect(second.mock).toHaveBeenCalledTimes(1))
})
