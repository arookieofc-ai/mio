import { useEffect } from 'react'
import { CircleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { getIntlLocaleForCopy } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store/index'
import { localAgentInventoryContextKey } from '@/runtime/hosts/preflight/local-preflight-context-key'
import { onAgentHookNotice } from '@/lib/agent-hook-notice-window-event'
import {
  normalizeAgentHookWriteTarget,
  readAgentHookAdmission
} from '../../../../shared/agent-hook-listener/configuration/agent-hook-consent'
import { isAgentHookEditWanted } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import type { AgentHookEdit } from '../../../../shared/agent-hook-listener/configuration/agent-hook-notice'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { failureBody, type AgentHookFailure, type FailedAgentHook } from './agent-hook-failure-body'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { getSettingsTitleTargetId } from '../settings/section-layout/settings-target-highlight'
import { getAgentStatusHooksTitle } from '../settings/agents/behavior/agent-status-hooks-copy'

const NOTICE_TOAST_ID = 'agent-hooks-on'
const CARD_TOAST = { duration: Infinity, closeButton: false, unstyled: true } as const
const CARD_CLASS =
  'ml-auto w-(--width) rounded-lg border border-(--notice-border) bg-(--notice-surface) px-[18px] py-4 text-sm text-popover-foreground shadow-notice'
const TITLE_CLASS = 'text-[15px] leading-snug font-semibold [overflow-wrap:anywhere]'
const BODY_CLASS = 'mt-1.5 leading-[1.45] text-(--notice-description) [overflow-wrap:anywhere]'

function openAgentStatusHooksSetting(): void {
  const store = useAppStore.getState()
  store.openSettingsTarget({
    pane: 'agents',
    repoId: null,
    hostScope: { kind: 'local' },
    sectionId: getSettingsTitleTargetId(getAgentStatusHooksTitle())
  })
  store.openSettingsPage()
}

function CliHooksOnCard(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div data-toast-card className={CARD_CLASS}>
      <div role="status">
        <p className={TITLE_CLASS}>{t('agentHooks.noticeTitle', 'Live agent status is on')}</p>
        <p className={BODY_CLASS}>
          {t(
            'agentHooks.noticeBody',
            'Mio set up CLI hooks so you can see when agents are working, waiting for your input, or done.'
          )}
        </p>
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Button
            type="button"
            variant="link-underlined"
            size="inlineInherit"
            onClick={openAgentStatusHooksSetting}
          >
            {t('agentHooks.noticeSettingsLink', 'Settings › Agents')}
          </Button>
          <div className="ml-auto flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void setAllAgentHooks(false)}
            >
              {t('agentHooks.turnOff', 'Turn off')}
            </Button>
            <Button type="button" size="sm" onClick={() => toast.dismiss(NOTICE_TOAST_ID)}>
              {t('agentHooks.gotIt', 'Got it')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

// The agents each unanswered edit still speaks for: a newer edit takes its agents, a newly saved choice takes all.
const pendingEdits = new Set<Set<TuiAgent>>()

let shownFailure: (AgentHookFailure & { id: string | number }) | null = null

// Updates the toast on screen; a new one gets its own id, since sonner drops an id reshown while it closes.
function showFailure(failure: AgentHookFailure): void {
  const id = toast.custom(() => <FailedCard {...failure} />, {
    ...CARD_TOAST,
    id: shownFailure?.id,
    onDismiss: (dismissed) => {
      if (shownFailure?.id === dismissed.id) {
        shownFailure = null
      }
    }
  })
  shownFailure = { ...failure, id }
}

function dismissFailure(): void {
  if (shownFailure) {
    toast.dismiss(shownFailure.id)
    shownFailure = null
  }
}

/** A newer edit or a later success of these agents drops them from the toast; an unsaved edit goes as a whole. */
function retireFailure(agents: readonly TuiAgent[]): void {
  if (shownFailure) {
    const { failed, retry } = shownFailure
    const left = failed.filter(({ agent }) => retry === 'saved' && !agents.includes(agent))
    if (left.length === 0) {
      dismissFailure()
    } else if (left.length < failed.length) {
      showFailure({ ...shownFailure, failed: left })
    }
  }
}

function settleEdit(agents: readonly TuiAgent[], failure: AgentHookFailure): void {
  if (failure.failed.length) {
    showFailure(failure)
  } else if (shownFailure?.retry === 'saved') {
    // A success says nothing about a later save that failed.
    retireFailure(agents)
  }
}

function tryAgain({ failed, enabled, origin, retry }: AgentHookFailure): void {
  // A dismissed card stays clickable while it closes.
  if (shownFailure?.failed !== failed) {
    return
  }
  if (origin === 'master' && retry === 'unsaved') {
    void setAllAgentHooks(enabled)
  } else {
    void editAgentHooks({ agents: failed.map(({ agent }) => agent), enabled, origin, retry })
  }
}

/** Turns these agents' hooks on or off and shows one toast for those that failed. */
export async function editAgentHooks(edit: AgentHookEdit): Promise<void> {
  const { agents, enabled, origin } = edit
  for (const older of pendingEdits) {
    // The main switch waits with no agents of its own, so only a set emptied here goes.
    const waiting = older.size
    agents.forEach((agent) => older.delete(agent))
    if (waiting > 0 && older.size === 0) {
      pendingEdits.delete(older)
    }
  }
  const pending = new Set(agents)
  pendingEdits.add(pending)
  retireFailure(agents)
  let failed: FailedAgentHook[]
  let retry: AgentHookEdit['retry'] = 'saved'
  try {
    failed = (await window.api.settings.setAgentHookEnabled?.(edit)) ?? []
  } catch (error) {
    console.error('Failed to save agent hooks:', error)
    if (!pendingEdits.has(pending)) {
      return
    }
    failed = agents.map((agent) => ({ agent }))
    retry = edit.retry ?? 'unsaved'
  }
  pendingEdits.delete(pending)
  failed = failed.filter(({ agent }) => pending.has(agent))
  settleEdit([...pending], { failed, enabled, origin, retry })
}

/** The main switch: main reports failed installs and removals, so only a failed save is handled here. */
export async function setAllAgentHooks(enabled: boolean): Promise<void> {
  const pending = new Set<TuiAgent>()
  pendingEdits.clear()
  pendingEdits.add(pending)
  dismissFailure()
  try {
    await useAppStore.getState().updateSettingsOrThrow({ agentStatusHooksEnabled: enabled })
  } catch (error) {
    console.error('Failed to update settings:', error)
    if (pendingEdits.has(pending)) {
      const { localDetectedAgentIdsByContext, settings } = useAppStore.getState()
      // The switch is for this computer, even while the current project runs in WSL.
      // The complete inventory is known only once the list was opened.
      const detected =
        localDetectedAgentIdsByContext[localAgentInventoryContextKey(undefined, true)] ??
        localDetectedAgentIdsByContext[localAgentInventoryContextKey(undefined)]
      const agents = (detected ?? []).filter(
        (agent) =>
          normalizeAgentHookWriteTarget(agent) === agent &&
          isTuiAgentEnabled(agent, settings?.disabledTuiAgents)
      )
      const failed = agents.map((agent) => ({ agent }))
      showFailure({ failed, enabled, origin: 'master', retry: 'unsaved' })
    }
  }
  pendingEdits.delete(pending)
}

function FailedCard(failure: AgentHookFailure): React.JSX.Element {
  const { failed, enabled } = failure
  const t = useTranslate()
  const agent = new Intl.ListFormat(getIntlLocaleForCopy('agentHooks.liveStatusFailedTitle'), {
    type: 'conjunction'
  }).format(failed.map((entry) => getAgentLabel(entry.agent)))
  const vars = { agent, n: failed.length }
  let title = t('settings.agents.localSaveFailed', 'Agent settings could not be saved. Try again.')
  if (vars.n > 2) {
    title = enabled
      ? t(
          'agentHooks.liveStatusFailedTitleCount',
          'Couldn’t turn on live status for {{n}} agents',
          vars
        )
      : t('agentHooks.removeFailedTitleCount', 'Couldn’t remove CLI hooks for {{n}} agents', vars)
  } else if (vars.n) {
    title = enabled
      ? t('agentHooks.liveStatusFailedTitle', 'Couldn’t turn on live status for {{agent}}', vars)
      : t('agentHooks.removeFailedTitle', 'Couldn’t remove CLI hooks for {{agent}}', vars)
  }
  const body = failureBody(failed, vars, t)
  return (
    <div data-toast-card className={CARD_CLASS}>
      <div role="alertdialog" aria-label={title}>
        <div className="flex items-start gap-2">
          <CircleAlert className="mt-px size-4 shrink-0 text-destructive" aria-hidden />
          <p className={`min-w-0 flex-1 ${TITLE_CLASS}`}>{title}</p>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            className="-mt-0.5 -mr-1.5 shrink-0"
            aria-label={t('common.close', 'Close')}
            onClick={dismissFailure}
          >
            <X />
          </Button>
        </div>
        {/* pl-6 = icon + gap, so the body starts at the title's edge. */}
        {body ? <p className={`pl-6 ${BODY_CLASS}`}>{body}</p> : null}
        <div className="mt-3 flex justify-end">
          <Button type="button" size="sm" onClick={() => tryAgain(failure)}>
            {t('agentHooks.tryAgain', 'Try again')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// Beside the hook choice itself, these decide whether an agent's hooks are still wanted.
const ROUTE_KEYS = ['nativeChatProviders', 'agentDefaultSurface', 'disabledTuiAgents'] as const

/** A pty-scoped notice reaches every window; only the one showing that terminal toasts. */
function windowShowsPty(ptyId: string): boolean {
  const state = useAppStore.getState()
  if (Object.values(state.ptyIdsByTabId ?? {}).some((ids) => ids.includes(ptyId))) {
    return true
  }
  for (const tabs of Object.values(state.tabsByWorktree ?? {})) {
    if (tabs.some((tab) => tab.ptyId === ptyId)) {
      return true
    }
  }
  for (const layout of Object.values(state.terminalLayoutsByTabId ?? {})) {
    if (layout?.ptyIdsByLeafId && Object.values(layout.ptyIdsByLeafId).includes(ptyId)) {
      return true
    }
  }
  return false
}

/** Root-mounted: the notice at the first CLI launch and after a global switch to CLI, and the failures main reports. */
export function AgentHookNotices(): null {
  useEffect(() => {
    // The store holds committed settings only, so a rolled-back save changes nothing here.
    let saved = useAppStore.getState().settings
    return useAppStore.subscribe((state, previous) => {
      if (state.settings === previous.settings) {
        return
      }
      const was = saved
      saved = state.settings
      const off = saved?.agentStatusHooksEnabled === false
      const switched = off !== (was?.agentStatusHooksEnabled === false)
      // A repeated choice writes an equal record; only the phase moves by itself, at the first CLI hook.
      const [record, last] = [saved, was].map((settings) => settings?.agentHookAdmission)
      const [choice, before] = [record, last].map((from) =>
        JSON.stringify(from, ['selectedHookIds', 'autoOff'])
      )
      const phaseOnly =
        choice === before &&
        readAgentHookAdmission(saved)?.phase !== readAgentHookAdmission(was)?.phase
      const chosen = switched || (record !== last && !phaseOnly)
      if (chosen) {
        pendingEdits.clear()
        if (off) {
          toast.dismiss(NOTICE_TOAST_ID)
        }
      }
      const [shown, now] = [shownFailure, saved]
      if (shown?.retry === 'unsaved') {
        if (chosen) {
          dismissFailure()
        }
      } else if (shown && now && (chosen || ROUTE_KEYS.some((key) => now[key] !== was?.[key]))) {
        // Main can report what this change failed to do before the store shows it, so only unwanted agents go.
        const agents = shown.failed.map(({ agent }) => agent)
        retireFailure(agents.filter((agent) => !isAgentHookEditWanted(now, agent, shown)))
      }
    })
  }, [])
  useEffect(
    () =>
      onAgentHookNotice(({ ptyId, notice }) => {
        if (notice.kind === 'on') {
          if (ptyId && !windowShowsPty(ptyId)) {
            return
          }
          toast.custom(() => <CliHooksOnCard />, { ...CARD_TOAST, id: NOTICE_TOAST_ID })
          return
        }
        const { agents, enabled, origin } = notice
        const newer = [...pendingEdits]
        const failed = notice.failed.filter(({ agent }) => !newer.some((edit) => edit.has(agent)))
        settleEdit(agents, { failed, enabled, origin, retry: 'saved' })
      }),
    []
  )
  return null
}
