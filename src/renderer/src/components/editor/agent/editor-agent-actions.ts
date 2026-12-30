// @protected-copy scope=file
import { toast } from 'sonner'
import type { EditorCommandEntry } from '@/store/code-intelligence/editor-command-request'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import {
  selectDockedChatSidebarVisible,
  selectDockedChatGroupId
} from '@/app-shell/sidebar-chat-dock'
import { getStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { deriveNotesSendAgentTargets } from '@/lib/agent-session/messaging/notes-send-agent-targets'
import { formatShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import {
  hiddenCharacterRemovalNotice,
  stripHiddenPromptCharacters
} from '../../../../../shared/text/prompt-hidden-characters'
import { formatNativeChatQuote } from '../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { EDITOR_REFERENCE_NODE } from '../../native-chat/composer/editor/native-chat-prompt-document-text'
import {
  addQuoteToWorkspaceChat,
  workspaceChatTargetFor
} from '../../native-chat/selection-quotes/native-chat-workspace-selection'
import {
  openAddToChatMenuAt,
  type AddToChatSource
} from '../../native-chat/selection-quotes/add-to-chat-point-menu'
import { caretPopupAnchor } from '../codemirror/openidea-text-position'
import { useEditorFileProblems } from '../codemirror/editor-file-problems'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  currentSourceFile,
  sameEditorHost,
  type EditorAgentSource,
  useEditorAgentViews
} from './editor-agent-source'
import { editorExcerpt, editorReference, MAX_EDITOR_SELECTION } from './editor-selection'

export function editorAgentLabels(t = translate) {
  return {
    add: t('editorAgent.add', 'Add to chat'),
    choose: t('editorAgent.choose', 'Choose agent…'),
    inline: t('editorAgent.inline', 'Edit inline with AI'),
    explain: t('editorAgent.explain', 'Explain code'),
    refactor: t('editorAgent.refactor', 'Refactor code'),
    fix: t('editorAgent.fix', 'Fix code'),
    tests: t('editorAgent.tests', 'Generate tests'),
    problems: t('editorAgent.problems', 'Ask agent to fix diagnostics')
  }
}
export type EditorAgentAction = keyof ReturnType<typeof editorAgentLabels>
export const EDITOR_AGENT_INSTRUCTIONS = ['explain', 'refactor', 'fix', 'tests'] as const

function addToVisibleChat(source: EditorAgentSource, draft: AddToChatSource) {
  const state = useAppStore.getState()
  if (!selectDockedChatSidebarVisible(state)) {
    return false
  }
  const { worktreeId } = source
  const groupId = selectDockedChatGroupId(state, worktreeId)
  const activeTab = state.groupsByWorktree[worktreeId]?.find(
    (group) => group.id === groupId
  )?.activeTabId
  if (!activeTab) {
    return false
  }
  const targets = deriveNotesSendAgentTargets(
    state,
    worktreeId,
    getStructuredChatTabNames()
  ).filter((candidate) => {
    const chat = workspaceChatTargetFor(state, worktreeId, candidate.messageTarget)
    return (
      candidate.status === 'eligible' &&
      chat?.tab.id === activeTab &&
      sameEditorHost(source, chat.tab.executionHostId, state)
    )
  })
  return (
    targets.length === 1 &&
    addQuoteToWorkspaceChat(worktreeId, targets[0].messageTarget, draft.quote, draft.draftDocument)
  )
}

function staleEditor() {
  toast.info(
    translate('editorAgent.stale', 'The editor or workspace changed. Try again from the file.')
  )
  return false
}

export function runEditorAgentAction(
  source: EditorAgentSource,
  action: EditorAgentAction,
  anchor?: { x: number; y: number },
  problemIndex?: number
) {
  const file = currentSourceFile(source)
  if (!file) {
    return staleEditor()
  }
  const { view, viewId, worktreeId } = source
  const { doc, selection } = view.state
  const ranges = selection.ranges.filter((range) => !range.empty)
  if (action === 'inline') {
    if (file.readOnly || view.state.readOnly || source.getContext().readOnly) {
      return false
    }
    if (selection.ranges.length !== 1 || !ranges.length) {
      toast.info(translate('editorAgent.one', 'Select one block of code to edit.'))
      return false
    }
    if (ranges[0].to - ranges[0].from > MAX_EDITOR_SELECTION) {
      return selectionTooLarge()
    }
    useEditorAgentViews.setState({
      inline: { source, doc, selection, revision: createNonSecureContextUuid() }
    })
    return true
  }
  const diagnostics = useEditorFileProblems.getState().reports[viewId]?.problems ?? []
  const issues =
    action === 'problems'
      ? diagnostics.filter((_, index) => problemIndex == null || index === problemIndex)
      : []
  if (
    action === 'problems' &&
    (!issues.length || issues.some(({ line }) => line < 1 || line > doc.lines))
  ) {
    return staleEditor()
  }
  const reported = issues.slice(0, 20)
  const excerpts = reported.length
    ? [...new Set(reported.map((issue) => issue.line))].map((line) => doc.line(line))
    : ranges
  if (
    excerpts.length > 32 ||
    excerpts.reduce((size, range) => size + range.to - range.from, 0) > MAX_EDITOR_SELECTION
  ) {
    return selectionTooLarge()
  }
  if (issues.length > 20) {
    toast.info(
      translate('editorAgent.omitted', 'Showing the first {{count}} diagnostics.', { count: 20 })
    )
  }
  const parts = (excerpts.length ? excerpts : [undefined]).map((range) => {
    const excerpt = range && editorExcerpt(doc, range)
    const messages = reported
      .filter((issue) => issue.line === excerpt?.line)
      .map(
        ({ line, column, diagnostic }) =>
          `${line}:${column} ${diagnostic.severity} ${diagnostic.source?.slice(0, 128) ?? ''} ${diagnostic.message.slice(0, 1000)}`
      )
    const { label, quote } = editorReference(source, file.isDirty, excerpt)
    const raw = messages.length ? quote + formatNativeChatQuote(messages.join('\n')) : quote
    const { text, removed } = stripHiddenPromptCharacters(raw)
    if (removed) {
      toast.info(hiddenCharacterRemovalNotice(removed, translate))
    }
    return {
      label: stripHiddenPromptCharacters(label).text,
      token: text.trimEnd(),
      referenceId: range && !messages.length ? source.ranges.track(range) : null,
      dirty: file.isDirty
    }
  })
  const instruction = action === 'add' || action === 'choose' ? '' : editorAgentLabels()[action]
  const draft: AddToChatSource = {
    worktreeId,
    launchSource: 'native_chat',
    quote: `${[...parts.map((part) => part.token), instruction].filter(Boolean).join('\n\n')}\n\n`,
    draftDocument: {
      type: 'doc',
      content: [
        ...parts.flatMap((attrs, index) => [
          ...(index ? [{ type: 'paragraph' }] : []),
          { type: 'paragraph', content: [{ type: EDITOR_REFERENCE_NODE, attrs }] }
        ]),
        ...(instruction
          ? [
              { type: 'paragraph' },
              { type: 'paragraph', content: [{ type: 'text', text: instruction }] }
            ]
          : [])
      ]
    },
    canSendPrompt: (hostId) =>
      (Boolean(currentSourceFile(source)) && sameEditorHost(source, hostId)) || staleEditor()
  }
  if (action !== 'choose' && addToVisibleChat(source, draft)) {
    return true
  }
  openAddToChatMenuAt({ ...draft, ...(anchor ?? caretPopupAnchor(view)) })
  return true
}

function selectionTooLarge() {
  toast.info(translate('editorAgent.limit', 'Select up to 32 ranges and 32,768 characters.'))
  return false
}

export function editorAgentCommands(viewId: string): EditorCommandEntry[] {
  const source = useEditorAgentViews.getState().views.get(viewId)
  if (!source || !currentSourceFile(source)) {
    return []
  }
  const labels = editorAgentLabels()
  const keys = useAppStore.getState().keybindings
  const actions: EditorAgentAction[] = ['add', 'choose']
  const { selection, readOnly } = source.view.state
  if (selection.ranges.some((range) => !range.empty)) {
    if (selection.ranges.length === 1 && !readOnly && !source.getContext().readOnly) {
      actions.push('inline')
    }
    actions.push(...EDITOR_AGENT_INSTRUCTIONS)
  }
  if (useEditorFileProblems.getState().reports[viewId]?.problems.length) {
    actions.push('problems')
  }
  return actions.map((action) => ({
    id: `agent.${action}`,
    label: labels[action],
    edit: action === 'inline',
    key:
      action === 'add'
        ? formatShortcutLabel('editor.addToChat', keys)
        : action === 'inline'
          ? formatShortcutLabel('editor.inlineEdit', keys)
          : undefined,
    run: () => runEditorAgentAction(source, action)
  }))
}
