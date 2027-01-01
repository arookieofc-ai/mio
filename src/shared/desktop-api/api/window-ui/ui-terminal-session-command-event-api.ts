import type { OnDesktopEvent } from '../../desktop-contracts'
import type {
  RuntimeEditorTabReveal,
  RuntimeEditorFileOpen
} from '../../../file-access/runtime-editor-file-open'
import type {
  AgentLaunchTabPublishReply,
  AgentLaunchTabPublishRequest
} from '../../../agent-launch/contracts/agent-launch-tab-publication'
import type { AgentLaunchPaneVerdictEvent } from '../../../agent-launch/contracts/agent-launch-pane-verdict'
import type { PaneLaunchRecipe } from '../../../terminal/pty/lifecycle/terminal-attachment-launch-result'
import type {
  TerminalPaneMoveToNewTabReply,
  TerminalPaneMoveToNewTabRequest
} from '../../../workspace-layout/terminal-topology/terminal-leaf-move'
import type {
  TerminalPaneRevealReply,
  TerminalPaneRevealRequest
} from '../../../workspace-layout/terminal-surfaces/terminal-pane-reveal'
import type {
  AgentPaneActivityReply,
  AgentPaneActivityRequest
} from '../../../agent-status/presentation/agent-list-status'
import type { AgentProviderSessionMetadata } from '../../../agent-session/lifecycle/agent-session-resume'
import type { RendererTerminalSplitRequest } from '../../../workspace-layout/terminal-topology/renderer-terminal-split-request'
import type { RuntimeMobileSessionTabMove } from '../../../remote-runtime/session-graph/runtime-session-contracts'
import type {
  RuntimeTerminalAttachOptions,
  RuntimeTerminalCreateRequestPayload
} from '../../../terminal/runtime/runtime-terminal-open-options'
import type { TerminalTabCreateReply } from '../../../workspace-layout/terminal-surfaces/terminal-reveal-identity'
import type {
  SessionTabCloseRequest,
  SessionTabCloseResponse
} from '../../../workspace-layout/client-views/session-tab-close'

export type UiTerminalSessionCommandEventApi = {
  onCreateTerminal: OnDesktopEvent<
    RuntimeTerminalAttachOptions & {
      requestId?: string
      worktreeId: string
      command?: string
      env?: Record<string, string>
      resumeProviderSession?: AgentProviderSessionMetadata
      title?: string
      ptyId?: string
    }
  >
  onRequestTerminalCreate: OnDesktopEvent<RuntimeTerminalCreateRequestPayload>
  onRequestTerminalTabMount: OnDesktopEvent<{ worktreeId: string; tabId?: string; ptyId?: string }>
  replyTerminalCreate: (reply: TerminalTabCreateReply) => void
  onPublishAgentLaunchTab: OnDesktopEvent<AgentLaunchTabPublishRequest>
  replyAgentLaunchTabPublish: (reply: AgentLaunchTabPublishReply) => void
  onAgentLaunchPaneVerdict: OnDesktopEvent<AgentLaunchPaneVerdictEvent>
  onLaunchRecipe: OnDesktopEvent<PaneLaunchRecipe>
  onRevealTerminalPane: OnDesktopEvent<TerminalPaneRevealRequest>
  replyTerminalPaneReveal: (reply: TerminalPaneRevealReply) => void
  onApplyAgentPaneActivity: OnDesktopEvent<AgentPaneActivityRequest>
  replyAgentPaneActivity: (reply: AgentPaneActivityReply) => void
  onSplitTerminal: OnDesktopEvent<Omit<RendererTerminalSplitRequest, 'env'>>
  onRenameTerminal: OnDesktopEvent<{
    tabId: string
    title: string | null
    recordInteraction?: false
  }>
  onSetPaneTitle?: OnDesktopEvent<{ tabId: string; leafId: string; title: string | null }>
  onFocusTerminal: OnDesktopEvent<{
    tabId: string
    worktreeId: string
    leafId?: string | null
    ackPaneKeyOnSuccess?: string
    flashFocusedPane?: boolean
    scrollToBottomIfOutputSinceLastView?: boolean
  }>
  onFocusEditorTab: OnDesktopEvent<{
    tabId: string
    worktreeId: string
    /** Chat pane the request names, when the host tracks chat tabs by pane rather than tab id. */
    paneKey?: string
    /** A notification click authorizes revealing the tab. */
    userInitiated?: boolean
  }>
  onCloseSessionTab: OnDesktopEvent<{ tabId: string; worktreeId: string }>
  onSessionTabCloseRequest: OnDesktopEvent<SessionTabCloseRequest>
  respondSessionTabClose: (response: SessionTabCloseResponse) => void
  onMoveSessionTab: OnDesktopEvent<{ worktreeId: string } & RuntimeMobileSessionTabMove>
  onTerminalPaneMoveToNewTabRequest?: OnDesktopEvent<TerminalPaneMoveToNewTabRequest>
  replyTerminalPaneMoveToNewTab?: (reply: TerminalPaneMoveToNewTabReply) => void
  onOpenFileFromMobile: OnDesktopEvent<RuntimeEditorFileOpen>
  onRevealEditorTabFromRuntime: OnDesktopEvent<RuntimeEditorTabReveal>
}
