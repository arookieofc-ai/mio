import { useEffect, useState } from 'react'
import { useIntlLocale } from '@/i18n/use-translate'
import type { ArchitectureChanges } from './use-architecture-changes'
import { generateArchitecture, ProjectGraphFileError } from './generate-architecture'
import {
  appendSnapshot,
  readSnapshotHistory,
  saveSnapshotHistory,
  type SnapshotHistory,
  type ArchitectureWorkspace,
  type GraphProvider
} from './architecture-snapshot'

type Result = { history: SnapshotHistory; saved: boolean }
type Scope = Pick<ArchitectureChanges, 'data' | 'head' | 'ready' | 'prepareSnapshot'>
type Job = { provider: GraphProvider; result: Promise<Result | null> }
const jobs = new Map<string, Job>()

// Keep an explicitly requested analysis alive while the developer visits the editor.
function begin(
  workspace: ArchitectureWorkspace,
  provider: GraphProvider,
  language: 'zh' | 'en',
  history: SnapshotHistory,
  prepare: Scope['prepareSnapshot'],
  preferProject = false
): Job {
  const current = jobs.get(workspace.key)
  if (current) {
    return current
  }
  const controller = new AbortController()
  const timeout = setTimeout(
    () => controller.abort(),
    provider === 'scan' || provider === 'project' ? 60_000 : 325_000
  )
  const result = prepare(controller.signal)
    .then(async ({ head, data }) => {
      const output = await generateArchitecture(
        workspace,
        provider,
        language,
        controller.signal,
        data?.files ?? [],
        preferProject
      )
      controller.signal.throwIfAborted()
      if (!output) {
        return null
      }
      const next = appendSnapshot(history, { ...output, created: Date.now(), head })
      return { history: next, saved: saveSnapshotHistory(workspace, next) }
    })
    .finally(() => {
      clearTimeout(timeout)
      jobs.delete(workspace.key)
    })
  const job = { provider, result }
  jobs.set(workspace.key, job)
  return job
}

export function useArchitectureSnapshot(
  workspace: ArchitectureWorkspace,
  { data, head, ready, prepareSnapshot }: Scope
) {
  const language = useIntlLocale().startsWith('zh') ? 'zh' : 'en'
  const [history, setHistory] = useState(() => readSnapshotHistory(workspace))
  const snapshot = history.snapshots[0]
  const [job, setJob] = useState(() => jobs.get(workspace.key))
  const [error, setError] = useState<'empty' | 'scan' | 'agent' | 'cache' | 'project' | null>(null)
  useEffect(() => {
    if (!snapshot && !job && !error && ready) {
      setJob(begin(workspace, 'scan', language, history, async () => ({ head, data }), true))
    }
  }, [snapshot, job, error, ready, workspace, language, head, data, history])
  useEffect(() => {
    if (!job) {
      return
    }
    let live = true
    void job.result.then(
      (result) => {
        if (!live) {
          return
        }
        if (result) {
          setHistory(result.history)
          setError(result.saved ? null : 'cache')
        } else {
          setError('empty')
        }
        setJob(undefined)
      },
      (reason: unknown) => {
        if (!live) {
          return
        }
        setError(
          reason instanceof ProjectGraphFileError
            ? 'project'
            : job.provider === 'scan'
              ? 'scan'
              : 'agent'
        )
        setJob(undefined)
      }
    )
    return () => {
      live = false
    }
  }, [job])
  function generate(provider: GraphProvider) {
    setError(null)
    setJob(begin(workspace, provider, language, history, prepareSnapshot))
  }
  function pin(created?: number) {
    if (
      job ||
      !snapshot ||
      (created !== undefined && !history.snapshots.some((item) => item.created === created))
    ) {
      return
    }
    const next = { ...history, pinned: created }
    setHistory(next)
    if (!saveSnapshotHistory(workspace, next)) {
      setError('cache')
    } else if (error === 'cache') {
      setError(null)
    }
  }
  return { snapshot, history, pin, error, busy: job?.provider, generate }
}
