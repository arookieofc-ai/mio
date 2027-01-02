import { screenStateFields } from '../../hooks/screen-state-fields'
import { useMobileTasksSelection } from '../item-detail/github-task-identity'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type {
  GitHubIssueSourceError,
  GitHubIssueSourceFallback
} from '../hosted-review/github-work-item-source-errors'
import type { GitHubRepoSlugCacheEntry } from '../project-board/github-project-repo-match'
import { useHostClient } from '../../transport/connection/host-client-hooks'
import { useHostRepoList } from '../repositories/use-host-repo-list'
import { useCallback, useMemo, useRef, useState } from 'react'
import { reconcileRepoSelection } from '../repositories/hosted-repo-selection'
import {
  useLastConnectedAt,
  useRelayRecoveryStatus,
  useReconnectAttempt
} from '../../transport/connection/client-context-connection-metrics'
import { useLocalSearchParams } from 'expo-router'
import { useRouteHandoff as useRouter } from '../../navigation/route-handoff'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  type TaskProvider,
  normalizeVisibleTaskProviders
} from '../../../../src/shared/work-items/task-providers'
import { newTabRepoListRead } from '../../session/agent-launch/mobile-runtime-repo-operations'
import { useHostProtocolGates } from '../../components/host-connection/host-protocol-gates-context'
import { useTaskHostRepos } from '../repositories/use-task-host-repos'
import { DEFAULT_LINEAR_DISPLAY_PROPERTIES } from '../task-list/mobile-tasks-options'
import { useHiddenTaskSources } from '../task-list/hidden-task-sources'
import { taskBaseQuery, type TasksView, type TaskState } from '../task-list/task-view'
import type {
  GitHubProjectRow,
  GitHubTaskKind,
  LinearDisplayProperty,
  LinearFilter,
  LinearGroupBy,
  LinearOrderBy,
  LinearWorkspace,
  TaskResumeState,
  TaskSort
} from '../mobile-tasks-view-state-types'
import type {
  GitHubRepoSources,
  LinearTeam,
  RepoSummary,
  TasksSupportState
} from '../mobile-tasks-provider-detail-types'
import type {
  PendingHostedMerge,
  PendingHostedStateChange,
  PendingProjectGitHubMerge,
  TaskItem
} from '../mobile-tasks-project-workspace-types'
import { useMobileTasksItemState } from '../item-detail/use-mobile-tasks-item-state'
import { useTaskCommentDraft, useTaskCreateDraft } from '../item-detail/task-draft-rows'
import { bindTrackerAccount, type TrackerAccountBinding } from '../task-list/tracker-account-host'
import { useMobileJiraConnectionState } from '../providers/jira/use-mobile-jira-connection-state'
import { JIRA_MOBILE_CONNECT_RUNTIME_CAPABILITY } from '../../../../src/shared/work-items/task-source-runtime-capabilities'

export function useMobileTasksRouteAndItemState() {
  const { hostId } = useLocalSearchParams<{ hostId: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { client: desktopClient, state: connState } = useHostClient(hostId)
  const { hostCapabilities } = useHostProtocolGates()
  const reconnectAttempts = useReconnectAttempt(hostId)
  const lastConnectedAt = useLastConnectedAt(hostId)
  const relayRecovery = useRelayRecoveryStatus(hostId)
  const clientRef = useRef<RpcClient | null>(null)
  const loadGenerationRef = useRef(0)
  const taskResumeRef = useRef<TaskResumeState>({})
  const repoList = useHostRepoList<RepoSummary>(
    desktopClient,
    desktopClient && connState === 'connected'
      ? async () => {
          const reply = await newTabRepoListRead.request(desktopClient)
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Preserve the established response shape at this boundary.
          return newTabRepoListRead.interpret(reply) as RepoSummary[]
        }
      : null
  )
  // One routed client sends each server repo’s calls to its owner.
  const { client, repos, serverRepoList, repoListEnsureLoaded, repoListReload, repoHostLabels } =
    useTaskHostRepos({
      hostId,
      desktopClient,
      connState,
      hostCapabilities,
      desktopRepoList: repoList
    })
  const [tasksView, setTasksView] = useState<TasksView>('for-you')
  const [taskState, setTaskState] = useState<TaskState>('open')
  const { hiddenSources, setHiddenSources } = useHiddenTaskSources()
  // GitHub's paged list backs Issues and Pull requests; a board names its own source.
  const [provider, setProvider] = useState<TaskProvider>('github')
  const [createSource, setCreateSource] = useState<TaskProvider>('github')
  const [gitlabMissing, setGitlabMissing] = useState(false)
  const [visibleProviders, setVisibleProviders] = useState<TaskProvider[]>(() =>
    normalizeVisibleTaskProviders(undefined)
  )
  const [linearConnected, setLinearConnected] = useState(false)
  const [jiraConnection, setJiraConnection] = useMobileJiraConnectionState(client, connState)
  const jiraStatusRequestIdRef = useRef(0)
  const [githubMode, setGithubMode] = useState<'items' | 'project'>('items')
  const [githubKind, setGithubKind] = useState<GitHubTaskKind>('issues')
  const [selectedGitLabTodoRepoId, setSelectedGitLabTodoRepoId] = useState<string | null>(null)
  const [todoSourceHostId, setTodoSourceHostId] = useState(hostId)
  if (todoSourceHostId !== hostId) {
    setTodoSourceHostId(hostId)
    setSelectedGitLabTodoRepoId(null)
  }
  const linearView = screenStateFields({
    linearFilter: useState<LinearFilter>('all'),
    linearGroupBy: useState<LinearGroupBy>('none'),
    linearOrderBy: useState<LinearOrderBy>('priority'),
    linearDisplayProperties: useState<ReadonlySet<LinearDisplayProperty>>(
      () => new Set(DEFAULT_LINEAR_DISPLAY_PROPERTIES)
    ),
    linearTeamPropertyTouched: useState(false),
    linearWorkspaces: useState<LinearWorkspace[]>([]),
    selectedLinearWorkspaceId: useState<string | null>(null),
    selectedLinearTeamIds: useState<Set<string>>(new Set())
  })
  const defaultLinearTeamSelectionRef = useRef<string[] | null>(null)
  const [showLinearConnect, setShowLinearConnect] = useState(false)
  const linearAccountBindingRef = useRef<TrackerAccountBinding | null>(null)
  // Called as Linear setup opens; its connect and workspace switch go only to that confirmed host.
  const bindLinearAccountHost = useCallback(() => {
    linearAccountBindingRef.current = client
      ? bindTrackerAccount(client, hostCapabilities, hostId)
      : null
  }, [client, hostCapabilities, hostId])
  const jiraConnectSupported = hostCapabilities.includes(JIRA_MOBILE_CONNECT_RUNTIME_CAPABILITY)
  const [showJiraConnect, setShowJiraConnect] = useState(false)
  const jiraAccountBindingRef = useRef<TrackerAccountBinding | null>(null)
  // Called as Jira setup opens; its connect and the status read after it share one host.
  const bindJiraAccountHost = useCallback(() => {
    jiraAccountBindingRef.current = client
      ? bindTrackerAccount(client, hostCapabilities, hostId)
      : null
  }, [client, hostCapabilities, hostId])
  const linearSetup = screenStateFields({
    linearApiKeyDraft: useState(''),
    linearConnectState: useState<'idle' | 'connecting' | 'error'>('idle'),
    linearConnectError: useState('')
  })
  const [taskSort, setTaskSort] = useState<TaskSort>('updated')
  const [selectedRepoIds, setSelectedRepoIds] = useState<Set<string>>(new Set())
  // Readers narrow saved ids without pruning; only user edits may drop temporarily absent server repos.
  const effectiveRepoKey = [...reconcileRepoSelection(repos, [...selectedRepoIds])]
    .sort()
    .join('\n')
  const effectiveRepoIds = useMemo(
    (): ReadonlySet<string> => new Set(effectiveRepoKey ? effectiveRepoKey.split('\n') : []),
    [effectiveRepoKey]
  )
  const taskList = screenStateFields({
    items: useState<TaskItem[]>([]),
    githubPages: useState<Extract<TaskItem, { provider: 'github' }>[][]>([]),
    githubCountedTotalPages: useState<number | null>(null),
    githubPaginationLoading: useState(false),
    githubRepoSources: useState<Record<string, GitHubRepoSources>>({}),
    githubSourceErrors: useState<GitHubIssueSourceError[]>([]),
    githubSourceFallbacks: useState<GitHubIssueSourceFallback[]>([]),
    retryingGithubSourceRepoPaths: useState<Set<string>>(new Set()),
    githubRepoSlugCache: useState<Record<string, GitHubRepoSlugCacheEntry | undefined>>({}),
    query: useState(taskBaseQuery('issues', 'open')),
    appliedQuery: useState(taskBaseQuery('issues', 'open')),
    showFilterSheet: useState(false)
  })
  const [showCreateTask, setShowCreateTask] = useState(false)
  const [showCreateTargetPicker, setShowCreateTargetPicker] = useState(false)
  const createDraft = useTaskCreateDraft(showCreateTask)
  const taskStatus = screenStateFields({
    createRepoId: useState<string | null>(null),
    createTeamId: useState<string | null>(null),
    linearTeams: useState<LinearTeam[]>([]),
    creatingTask: useState(false),
    loading: useState(false),
    // False until a list read settles, so an unread list is not shown as an empty one.
    taskListSettled: useState(false),
    refreshing: useState(false),
    tasksSupportState: useState<TasksSupportState>({
      kind: 'unknown',
      client: null
    }),
    error: useState('')
  })
  const itemState = useMobileTasksItemState()
  const itemSelection = useMobileTasksSelection(
    client,
    itemState.readDetailPayload,
    itemState.reconcilePrFileConnection
  )
  const [itemCommentDraft, setItemCommentDraft] = useTaskCommentDraft(itemSelection.actionItem)
  const pendingReviews = screenStateFields({
    mergeMethodTaskItem: useState<
      Extract<TaskItem, { provider: 'github' }> | Extract<TaskItem, { provider: 'gitlab' }> | null
    >(null),
    mergeMethodProjectRow: useState<GitHubProjectRow | null>(null),
    pendingHostedMerge: useState<PendingHostedMerge | null>(null),
    pendingProjectGitHubMerge: useState<PendingProjectGitHubMerge | null>(null),
    pendingHostedStateChange: useState<PendingHostedStateChange | null>(null)
  })
  return {
    hostId,
    router,
    insets,
    client,
    desktopClient,
    hostCapabilities,
    connState,
    reconnectAttempts,
    lastConnectedAt,
    relayRecovery,
    clientRef,
    loadGenerationRef,
    taskResumeRef,
    repoList,
    repos,
    serverRepoList,
    repoHostLabels,
    repoListEnsureLoaded,
    repoListReload,
    tasksView,
    setTasksView,
    taskState,
    setTaskState,
    hiddenSources,
    setHiddenSources,
    createSource,
    setCreateSource,
    gitlabMissing,
    setGitlabMissing,
    provider,
    setProvider,
    visibleProviders,
    setVisibleProviders,
    linearConnected,
    setLinearConnected,
    jiraConnection,
    setJiraConnection,
    jiraStatusRequestIdRef,
    githubMode,
    setGithubMode,
    githubKind,
    setGithubKind,
    selectedGitLabTodoRepoId,
    setSelectedGitLabTodoRepoId,
    ...linearView,
    defaultLinearTeamSelectionRef,
    showLinearConnect,
    setShowLinearConnect,
    linearAccountBindingRef,
    bindLinearAccountHost,
    jiraConnectSupported,
    showJiraConnect,
    setShowJiraConnect,
    jiraAccountBindingRef,
    bindJiraAccountHost,
    ...linearSetup,
    taskSort,
    setTaskSort,
    selectedRepoIds,
    effectiveRepoIds,
    setSelectedRepoIds,
    ...taskList,
    showCreateTask,
    setShowCreateTask,
    showCreateTargetPicker,
    setShowCreateTargetPicker,
    ...createDraft,
    ...taskStatus,
    ...itemSelection,
    ...pendingReviews,
    ...itemState,
    itemCommentDraft,
    setItemCommentDraft
  }
}

export type RouteAndItemStateModel = ReturnType<typeof useMobileTasksRouteAndItemState>
