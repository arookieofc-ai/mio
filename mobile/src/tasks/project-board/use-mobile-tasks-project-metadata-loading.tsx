import type { RpcResponse } from '../../transport/rpc/rpc-wire-types'
import { translate } from '../../i18n/mobile-i18n'
import type { ProjectDetailLoadingModel } from './use-mobile-tasks-project-detail-loading'
import { useEffect } from 'react'
import type { GitHubIssueType } from '../mobile-tasks-view-state-types'
import { splitRepositorySlug } from '../item-detail/mobile-tasks-item-mapping'
import {
  githubProjectAssignableUserListRead,
  githubProjectIssueTypeListRead,
  githubProjectLabelListRead
} from './mobile-task-project-board-operations'

export function useMobileTasksProjectMetadataLoading(model: ProjectDetailLoadingModel) {
  const {
    activeGitHubProjectHost,
    client,
    projectIssueTypeRepository,
    projectMetadataRepository,
    projectMetadataSeedLogins,
    setProjectAssignableUsers,
    setProjectAssignableUsersError,
    setProjectAssignableUsersLoading,
    setProjectAvailableLabels,
    setProjectIssueTypes,
    setProjectIssueTypesError,
    setProjectIssueTypesLoading,
    setProjectLabelsError,
    setProjectLabelsLoading,
    tasksSupported
  } = model

  function loadList<Result extends { ok?: boolean; error?: { message?: string } }, Value>(
    repository: string | null,
    operation: {
      request: typeof githubProjectAssignableUserListRead.request
      interpret: (response: RpcResponse) => Result
    },
    options: {
      read: (result: Result) => Value[]
      setValues: (values: Value[]) => void
      setLoading: (loading: boolean) => void
      setError: (message: string) => void
      failure: () => string
      seedLogins?: string
    }
  ) {
    const { read, setValues, setLoading, setError, failure, seedLogins } = options
    const slug = splitRepositorySlug(repository)
    setValues([])
    if (!tasksSupported || !client || !slug) {
      setLoading(false)
      setError('')
      return
    }

    let stale = false
    setError('')
    setLoading(true)
    void operation
      .request(
        client,
        {
          ...slug,
          host: activeGitHubProjectHost,
          ...(seedLogins ? { seedLogins: seedLogins.split(',') } : {})
        },
        { timeoutMs: 30_000 }
      )
      .then((response) => {
        if (stale) {
          return
        }
        const result = operation.interpret(response)
        if (!result.ok) {
          throw new Error(result.error?.message ?? failure())
        }
        setValues(read(result))
      })
      .catch((err) => {
        if (!stale) {
          setError(err instanceof Error ? err.message : failure())
        }
      })
      .finally(() => {
        if (!stale) {
          setLoading(false)
        }
      })

    return () => {
      stale = true
    }
  }

  useEffect(
    () =>
      loadList(projectMetadataRepository, githubProjectLabelListRead, {
        read: (result) => result.labels ?? [],
        setValues: setProjectAvailableLabels,
        setLoading: setProjectLabelsLoading,
        setError: setProjectLabelsError,
        failure: () => translate('tasks.itemActions.loadLabelsFailed', 'Failed to load labels')
      }),
    [activeGitHubProjectHost, client, projectMetadataRepository, tasksSupported]
  )

  useEffect(
    () =>
      loadList(projectMetadataRepository, githubProjectAssignableUserListRead, {
        read: (result) => result.users ?? [],
        setValues: setProjectAssignableUsers,
        setLoading: setProjectAssignableUsersLoading,
        setError: setProjectAssignableUsersError,
        failure: () =>
          translate('tasks.itemActions.loadAssigneesFailed', 'Failed to load assignees'),
        seedLogins: projectMetadataSeedLogins
      }),
    [
      activeGitHubProjectHost,
      client,
      projectMetadataRepository,
      projectMetadataSeedLogins,
      tasksSupported
    ]
  )

  useEffect(
    () =>
      loadList(projectIssueTypeRepository, githubProjectIssueTypeListRead, {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the schema requires the `id` the issue-type write sends and types `name`; `color` and `description` are declared non-nullable by GitHubIssueType but absent from the recorded reply, so requiring them would drop a row main renders.
        read: (result) => (result.types ?? []) as GitHubIssueType[],
        setValues: setProjectIssueTypes,
        setLoading: setProjectIssueTypesLoading,
        setError: setProjectIssueTypesError,
        failure: () =>
          translate('tasks.projectBoard.loadIssueTypesFailed', 'Failed to load issue types')
      }),
    [activeGitHubProjectHost, client, projectIssueTypeRepository, tasksSupported]
  )
  return model
}

export type ProjectMetadataLoadingModel = ReturnType<typeof useMobileTasksProjectMetadataLoading>
