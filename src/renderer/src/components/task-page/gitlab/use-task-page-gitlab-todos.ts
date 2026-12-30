import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { gitLabApiFor } from '@/runtime/repository-gitlab/gitlab-owner-api'
import { useAppStore } from '@/store/index'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { GitLabTodo } from '../../../../../shared/gitlab/gitlab-types'
import { getTaskPageRepoSourceContext } from '../../../lib/work-items/task-repo-source-context'
import type { GitLabDialogRepoSelector } from '../../gitlab-item-dialog/gitlab-item-dialog-types'
import type { TaskPageProviderMetadataModel } from '../use-task-page-provider-metadata'

type PrimaryGitLabRepo = NonNullable<TaskPageProviderMetadataModel['primaryRepo']>

function gitLabTodoRepoSelector(repo: PrimaryGitLabRepo): GitLabDialogRepoSelector {
  return {
    repoPath: repo.path,
    repoId: repo.id,
    sourceContext: getTaskPageRepoSourceContext(repo, 'gitlab'),
    repoOwnerExecutionHostId: getRepoExecutionHostId(repo)
  }
}

async function runMarkGitLabTodoDone({
  primaryRepo,
  todoId,
  gitlabTodoState,
  setGitlabTodos,
  decrementGitlabTodosPendingCount,
  inFlightIds,
  setMarkingGitlabTodoIds
}: {
  primaryRepo: PrimaryGitLabRepo
  todoId: number
  gitlabTodoState: GitLabTodosHookInput['gitlabTodoState']
  setGitlabTodos: GitLabTodosHookInput['setGitlabTodos']
  decrementGitlabTodosPendingCount: (by: number) => void
  inFlightIds: Set<number>
  setMarkingGitlabTodoIds: React.Dispatch<React.SetStateAction<ReadonlySet<number>>>
}): Promise<void> {
  try {
    const selector = gitLabTodoRepoSelector(primaryRepo)
    const result = await gitLabApiFor(selector).markTodoAsDone({ ...selector, todoId })
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    if (gitlabTodoState === 'pending') {
      setGitlabTodos((current) => current.filter((todo) => todo.id !== todoId))
      decrementGitlabTodosPendingCount(1)
    }
  } catch (error) {
    toast.error(
      readIpcErrorDetail(error) ??
        translate(
          'auto.components.TaskPage.gitlabTodoMarkDoneFailed',
          'Failed to mark GitLab to-do as done.'
        )
    )
  } finally {
    inFlightIds.delete(todoId)
    setMarkingGitlabTodoIds((current) => {
      if (!current.has(todoId)) {
        return current
      }
      const next = new Set(current)
      next.delete(todoId)
      return next
    })
  }
}

async function runMarkAllGitLabTodosDone({
  primaryRepo,
  gitlabTodoState,
  setGitlabTodos,
  setGitlabTodosPendingCount,
  setMarkingAllGitlabTodos
}: {
  primaryRepo: PrimaryGitLabRepo
  gitlabTodoState: GitLabTodosHookInput['gitlabTodoState']
  setGitlabTodos: GitLabTodosHookInput['setGitlabTodos']
  setGitlabTodosPendingCount: (count: number) => void
  setMarkingAllGitlabTodos: React.Dispatch<React.SetStateAction<boolean>>
}): Promise<void> {
  try {
    const selector = gitLabTodoRepoSelector(primaryRepo)
    const result = await gitLabApiFor(selector).markAllTodosAsDone(selector)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    if (gitlabTodoState === 'pending') {
      setGitlabTodos([])
    }
    setGitlabTodosPendingCount(0)
    toast.success(
      translate(
        'auto.components.TaskPage.gitlabTodosMarkedAllDone',
        'All GitLab to-dos marked as done.'
      )
    )
  } catch (error) {
    toast.error(
      readIpcErrorDetail(error) ??
        translate(
          'auto.components.TaskPage.gitlabTodosMarkAllDoneFailed',
          'Failed to mark all GitLab to-dos as done.'
        )
    )
  } finally {
    setMarkingAllGitlabTodos(false)
  }
}

type GitLabTodosHookInput = Pick<
  TaskPageProviderMetadataModel,
  | 'primaryRepo'
  | 'taskSource'
  | 'gitlabRefreshNonce'
  | 'gitlabView'
  | 'gitlabTodoState'
  | 'setGitlabTodoState'
  | 'gitlabTodoAction'
  | 'setGitlabTodoAction'
  | 'gitlabTodos'
  | 'setGitlabTodos'
  | 'gitlabTodosLoading'
  | 'setGitlabTodosLoading'
  | 'gitlabTodosError'
  | 'setGitlabTodosError'
>

export function useTaskPageGitLabTodos<Model extends GitLabTodosHookInput>(model: Model) {
  const {
    primaryRepo,
    taskSource,
    gitlabRefreshNonce,
    gitlabView,
    gitlabTodoState,
    gitlabTodoAction,
    setGitlabTodos,
    setGitlabTodosLoading,
    setGitlabTodosError
  } = model
  const gitlabTodosPollingRevision = useAppStore((s) => s.gitlabTodosPollingRevision)
  const gitlabTodosPendingCount = useAppStore((s) => s.gitlabTodosPendingCount)
  const setGitlabTodosPendingCount = useAppStore((s) => s.setGitlabTodosPendingCount)
  const decrementGitlabTodosPendingCount = useAppStore((s) => s.decrementGitlabTodosPendingCount)
  const [markingGitlabTodoIds, setMarkingGitlabTodoIds] = useState<ReadonlySet<number>>(
    () => new Set()
  )
  const markingGitlabTodoIdsRef = useRef<Set<number>>(new Set())
  const [markingAllGitlabTodos, setMarkingAllGitlabTodos] = useState(false)
  const lastRefreshRef = useRef<{ nonce: number; query: string } | null>(null)

  useEffect(() => {
    const query = JSON.stringify([
      taskSource,
      gitlabView,
      primaryRepo?.id,
      gitlabTodoState,
      gitlabTodoAction
    ])
    const userRefresh =
      lastRefreshRef.current !== null &&
      gitlabRefreshNonce !== lastRefreshRef.current.nonce &&
      query === lastRefreshRef.current.query
    lastRefreshRef.current = { nonce: gitlabRefreshNonce, query }
    if (taskSource !== 'gitlab' || gitlabView !== 'todos') {
      return
    }
    if (!primaryRepo?.path) {
      setGitlabTodos([])
      setGitlabTodosError(null)
      setGitlabTodosLoading(false)
      return
    }
    let stale = false
    setGitlabTodosLoading(true)
    setGitlabTodosError(null)
    const selector = gitLabTodoRepoSelector(primaryRepo)
    void gitLabApiFor(selector)
      .todos({
        ...selector,
        state: gitlabTodoState,
        ...(gitlabTodoAction ? { action: gitlabTodoAction } : {}),
        ...(userRefresh ? { wakeWslDistro: true } : {})
      })
      .then((todos) => {
        if (stale) {
          return
        }
        const typedTodos = todos as GitLabTodo[]
        setGitlabTodos(typedTodos)
        setGitlabTodosError(null)
        if (gitlabTodoState === 'pending' && gitlabTodoAction === null) {
          setGitlabTodosPendingCount(typedTodos.length)
        }
      })
      .catch((error: unknown) => {
        if (stale) {
          return
        }
        setGitlabTodos([])
        setGitlabTodosError(
          readIpcErrorDetail(error) ??
            translate(
              'auto.components.TaskPage.gitlabTodosLoadFailed',
              'Could not load GitLab to-dos. Refresh to try again.'
            )
        )
      })
      .finally(() => {
        if (!stale) {
          setGitlabTodosLoading(false)
        }
      })
    return () => {
      stale = true
    }
  }, [
    taskSource,
    gitlabView,
    gitlabTodoState,
    gitlabTodoAction,
    gitlabRefreshNonce,
    gitlabTodosPollingRevision,
    primaryRepo,
    setGitlabTodosLoading,
    setGitlabTodos,
    setGitlabTodosError,
    setGitlabTodosPendingCount
  ])

  const handleMarkGitLabTodoDone = useCallback(
    async (todoId: number): Promise<void> => {
      const inFlightIds = markingGitlabTodoIdsRef.current
      if (!primaryRepo?.path || inFlightIds.has(todoId)) {
        return
      }
      inFlightIds.add(todoId)
      setMarkingGitlabTodoIds((current) => {
        if (current.has(todoId)) {
          return current
        }
        const next = new Set(current)
        next.add(todoId)
        return next
      })
      await runMarkGitLabTodoDone({
        primaryRepo,
        todoId,
        gitlabTodoState,
        setGitlabTodos,
        decrementGitlabTodosPendingCount,
        inFlightIds,
        setMarkingGitlabTodoIds
      })
    },
    [decrementGitlabTodosPendingCount, gitlabTodoState, primaryRepo, setGitlabTodos]
  )

  const handleMarkAllGitLabTodosDone = useCallback(async (): Promise<void> => {
    if (!primaryRepo?.path || markingAllGitlabTodos) {
      return
    }
    setMarkingAllGitlabTodos(true)
    await runMarkAllGitLabTodosDone({
      primaryRepo,
      gitlabTodoState,
      setGitlabTodos,
      setGitlabTodosPendingCount,
      setMarkingAllGitlabTodos
    })
  }, [
    gitlabTodoState,
    markingAllGitlabTodos,
    primaryRepo,
    setGitlabTodos,
    setGitlabTodosPendingCount
  ])

  return {
    ...model,
    gitlabTodosPendingCount,
    markingGitlabTodoIds,
    markingAllGitlabTodos,
    handleMarkGitLabTodoDone,
    handleMarkAllGitLabTodosDone
  }
}
