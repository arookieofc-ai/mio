import { Square } from 'lucide-react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../shared/mio-profiles/constants'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { AntigravityChatAuthDetection } from '../../../../../shared/rpc-contract/accounts/antigravity-accounts-params'
import { AppRail } from '../../app-rail/AppRail'
import {
  NativeChatAntigravityAuthContext,
  type NativeChatAntigravityAuth
} from '../../native-chat/antigravity-auth/native-chat-antigravity-auth'
import { NativeChatComposerWorkspace } from '../../native-chat/composer/controls/NativeChatComposerWorkspace'
import { FileExplorerLibraries } from '../../right-sidebar/file-explorer/libraries/FileExplorerLibraries'
import SidebarToolbar from '../../sidebar/chrome/SidebarToolbar'
import WorkspaceBottomPanel from './WorkspaceBottomPanel'
import { useWorkspacePanel } from './workspace-panel-state'

const REPO: Repo = {
  id: 'seam-repo',
  path: '/preview/sawfish',
  displayName: 'sawfish',
  badgeColor: '',
  addedAt: 1,
  kind: 'git',
  executionHostId: 'local'
}

const WORKTREE: Worktree = {
  id: `${REPO.id}::${REPO.path}`,
  repoId: REPO.id,
  hostId: 'local',
  instanceId: 'seam-instance',
  path: REPO.path,
  displayName: 'sawfish',
  branch: 'main',
  head: 'a1b2c3d4',
  isBare: false,
  isMainWorktree: true,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1
}

const AUTH_DETECTION: AntigravityChatAuthDetection = {
  method: 'oauth-personal',
  googleSignIn: { personal: true, business: false },
  apiKey: { available: false, source: null },
  adc: { available: false, project: null },
  liveChats: 0,
  agyVersion: '1.5.13'
}

const ANTIGRAVITY_AUTH: NativeChatAntigravityAuth = {
  host: { kind: 'local' },
  ownLogin: false,
  detection: AUTH_DETECTION,
  keyAndAdc: false,
  switching: null,
  switchTo: () => undefined,
  signInWithGoogle: () => undefined,
  openSettings: () => undefined,
  refresh: () => undefined
}

const BASE_STORE = {
  repos: [REPO],
  worktreesByRepo: { [REPO.id]: [WORKTREE] },
  activeWorktreeId: WORKTREE.id,
  activeView: 'terminal' as const,
  unifiedTabsByWorktree: {
    [WORKTREE.id]: [
      {
        id: 'seam-tab',
        entityId: 'seam-session',
        contentType: 'agent-session' as const,
        agentSessionAgent: 'antigravity' as const,
        worktreeId: WORKTREE.id,
        groupId: 'seam-group',
        executionHostId: 'local' as const,
        label: 'Chat',
        customLabel: null,
        color: null,
        sortOrder: 0,
        createdAt: 1
      }
    ]
  }
}

function centerY(element: Element): number {
  const rect = element.getBoundingClientRect()
  return rect.top + rect.height / 2
}

function assertAligned(a: number, b: number, label: string, tolerancePx = 0.5): void {
  if (Math.abs(a - b) > tolerancePx) {
    throw new Error(`${label} misaligned: ${a.toFixed(2)} vs ${b.toFixed(2)}`)
  }
}

export const codeModeBottomSeam = defineFixture({
  width: 960,
  store: BASE_STORE,
  setup: () => {
    useWorkspacePanel.setState({ request: null })
    useAppStore.setState((state) => ({
      settings: {
        ...getDefaultSettings('/home/fixture'),
        ...state.settings,
        experimentalAppRail: true
      }
    }))
    window.api.settings.set = async (updates) => {
      const current = useAppStore.getState().settings
      if (!current) {
        throw new Error('The fixture store has no settings to update.')
      }
      return { ...current, ...updates }
    }
  },
  render: () => (
    <div className="flex h-[220px] flex-col bg-background">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex w-[200px] shrink-0 flex-col justify-end border-r border-border bg-sidebar">
          <FileExplorerLibraries workspace={WORKTREE} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-end bg-chat-pane">
          <div className="native-chat-appearance bg-chat-pane">
            <div className="native-chat-composer-gutter pt-2 pb-3">
              <div
                data-seam-composer-card=""
                className="native-chat-composer-card rounded-xl border border-chat-composer-border bg-chat-composer-surface p-1.5 shadow-xs"
              >
                <div className="flex items-center justify-end gap-2 pt-0.5 text-xs text-chat-foreground-faint">
                  <span className="mr-auto pl-2">High</span>
                  <Button
                    type="button"
                    size="icon-round"
                    variant="secondary"
                    data-seam-composer-primary=""
                    aria-label="Stop"
                  >
                    <Square className="size-3.5 fill-current" />
                  </Button>
                </div>
              </div>
              <NativeChatAntigravityAuthContext value={ANTIGRAVITY_AUTH}>
                <NativeChatComposerWorkspace terminalTabId="seam-tab" />
              </NativeChatAntigravityAuthContext>
            </div>
          </div>
          <WorkspaceBottomPanel />
        </div>
        <div className="flex shrink-0 border-l border-worktree-sidebar-border bg-worktree-sidebar">
          <div
            data-sidebar-content-shell=""
            className="flex w-[180px] shrink-0 flex-col justify-end"
          >
            <SidebarToolbar workspaceBoardOpen={false} onWorkspaceBoardToggle={() => {}} />
          </div>
          <div className="flex min-h-0 shrink-0 flex-col">
            <AppRail listVisible />
          </div>
        </div>
      </div>
      <div className="flex h-6 shrink-0 items-center border-t border-border bg-[var(--bg-titlebar,var(--card))] px-3 text-xs text-muted-foreground">
        Status Bar
      </div>
    </div>
  ),
  interact: (frame) => {
    const libraries = frame.querySelector<HTMLElement>(
      'section[data-ignore-file-explorer-keys="true"]'
    )
    const panel = frame.querySelector<HTMLElement>('section[data-workspace-bottom-panel]')
    const toolbar = frame.querySelector<HTMLElement>(
      '[data-sidebar-content-shell] [class*="border-t"]'
    )
    const panelButton = panel?.querySelector<HTMLButtonElement>('button')
    const boardButton = frame.querySelector<HTMLButtonElement>('[data-workspace-board-trigger]')
    const railAccountButton = frame.querySelector<HTMLButtonElement>(
      '[data-app-rail-item="account"]'
    )
    const primaryButton = frame.querySelector<HTMLElement>('[data-seam-composer-primary]')
    const authChip = frame.querySelector<HTMLElement>('[data-antigravity-auth-chip]')
    if (
      !libraries ||
      !panel ||
      !toolbar ||
      !panelButton ||
      !boardButton ||
      !railAccountButton ||
      !primaryButton ||
      !authChip
    ) {
      throw new Error('Missing expected seam alignment elements in codeModeBottomSeam fixture')
    }
    assertAligned(
      panel.getBoundingClientRect().top,
      toolbar.getBoundingClientRect().top,
      'Panel vs SidebarToolbar top border'
    )
    assertAligned(
      libraries.getBoundingClientRect().top,
      panel.getBoundingClientRect().top,
      'FileExplorerLibraries vs Panel top border'
    )
    assertAligned(
      centerY(panelButton),
      centerY(boardButton),
      'Panel button vs SidebarToolbar button center'
    )
    assertAligned(
      centerY(panelButton),
      centerY(railAccountButton),
      'Panel button vs AppRail account button center'
    )
    assertAligned(
      authChip.getBoundingClientRect().right,
      primaryButton.getBoundingClientRect().right,
      'Auth chip right edge vs Composer Stop button right edge',
      2
    )
  }
})

export const dockedControls = defineFixture({
  width: 672,
  store: BASE_STORE,
  setup: () => {
    useWorkspacePanel.setState({ request: null })
    useAppStore.setState((state) => ({
      settings: {
        ...getDefaultSettings('/home/fixture'),
        ...state.settings,
        experimentalAppRail: true
      },
      activityBarSideById: { 'app-rail:terminal': 'right' }
    }))
  },
  render: () => (
    <div className="flex h-[680px] bg-background">
      <AppRail listVisible workspaceChromeActive />
      <div className="flex min-w-0 flex-1 flex-col justify-end">
        <WorkspaceBottomPanel inAppRail />
      </div>
    </div>
  )
})

export const narrowSingleRow = defineFixture({
  width: 240,
  store: BASE_STORE,
  setup: () => {
    useWorkspacePanel.setState({ request: null })
  },
  render: () => <WorkspaceBottomPanel />,
  interact: (frame) => {
    const panel = frame.querySelector<HTMLElement>('section[data-workspace-bottom-panel]')
    const scroller = panel?.querySelector<HTMLElement>('.overflow-x-auto')
    if (!panel || !scroller) {
      throw new Error('Missing panel or scroller in narrowSingleRow fixture')
    }
    if (panel.getBoundingClientRect().height > 38) {
      throw new Error(
        `Narrow WorkspaceBottomPanel wrapped to height ${panel.getBoundingClientRect().height}px`
      )
    }
    if (scroller.scrollWidth <= scroller.clientWidth) {
      throw new Error(
        'Narrow WorkspaceBottomPanel should overflow horizontally in a 240px container'
      )
    }
  }
})

export const expandedHeader = defineFixture({
  width: 480,
  store: {
    repos: [],
    worktreesByRepo: {},
    activeWorktreeId: WORKTREE.id,
    activeView: 'terminal'
  },
  setup: () => {
    useWorkspacePanel.setState({
      request: { view: 'todo', worktreeId: WORKTREE.id, hostId: 'local' }
    })
  },
  render: () => <WorkspaceBottomPanel />,
  interact: async (frame) => {
    await new Promise((resolve) => setTimeout(resolve, 100))
    const panel = frame.querySelector<HTMLElement>('section[data-workspace-bottom-panel]')
    const collapseButton = panel?.querySelector<HTMLButtonElement>(
      ':scope > div:not([data-workspace-bottom-panel-resize]) > button'
    )
    const todoButton = panel?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')
    if (!panel || !collapseButton || !todoButton) {
      throw new Error('Missing expanded header controls in expandedHeader fixture')
    }
    assertAligned(
      centerY(collapseButton),
      centerY(todoButton),
      'Collapse button vs active tab button center'
    )
  }
})
