import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Loader2, MoreHorizontal, Pause, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { AutomationAuthorityRef } from '../../../../../shared/automations/ownership/automation-owner-ref'
import type { QaAction, QaView } from '../../../../../shared/automations/qa-workflow'

type AutomationQaPanelProps = {
  automationId: string
  authority: AutomationAuthorityRef
  command: string | null
}

function runtimeTarget(authority: AutomationAuthorityRef) {
  return authority.kind === 'desktop'
    ? ({ kind: 'local' } as const)
    : ({ kind: 'environment', environmentId: authority.environmentId } as const)
}

function statusLabel(view: QaView, t: ReturnType<typeof useTranslate>): string {
  const active = view.run
    ? Object.entries(view.run.pipeline.stages).find(([, state]) => state === 'active')?.[0]
    : null
  if (view.run?.pipeline.completed) {
    return t('auto.components.automations.qa.done', 'Done')
  }
  switch (active) {
    case 'testing':
      return t('auto.components.automations.qa.testing', 'Self-test running')
    case 'ready':
      return t('auto.components.automations.qa.ready', 'Ready to submit')
    case 'submitting':
      return t('auto.components.automations.qa.submitting', 'Submitting to QA')
    case 'reconcile':
      return t('auto.components.automations.qa.reconcile', 'Submission needs checking')
    case 'waiting':
      return t('auto.components.automations.qa.waiting', 'Waiting for QA feedback')
    case 'analyzing':
      return t('auto.components.automations.qa.analyzing', 'Summarizing feedback')
    case 'decision':
      return t('auto.components.automations.qa.decision', 'Needs your decision')
    case 'blocked':
      return t('auto.components.automations.qa.blocked', 'Self-test failed')
    default:
      return t('auto.components.automations.qa.enabled', 'Enabled')
  }
}

export function AutomationQaPanel({
  automationId,
  authority,
  command
}: AutomationQaPanelProps): React.JSX.Element | null {
  const t = useTranslate()
  const [view, setView] = useState<QaView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const request = useCallback(
    async (action: QaAction, background = false): Promise<QaView | null> => {
      const result = await callRuntimeRpc<QaView | null>(
        runtimeTarget(authority),
        'automation.qa',
        { automationId, action },
        {
          timeoutMs: 15_000,
          background,
          ...(authority.kind === 'runtime'
            ? { expectedEnvironmentPairingRevision: authority.pairingRevision }
            : {})
        }
      )
      if (result) {
        setView(result)
      }
      return result
    },
    [authority, automationId]
  )

  const refresh = useCallback(async (): Promise<QaView | null> => {
    try {
      setError(null)
      return await request({ type: 'read' }, true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return null
    }
  }, [request])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async (): Promise<void> => {
      const result = await refresh()
      if (cancelled || (!command?.trim() && !result?.rule)) {
        return
      }
      timer = setTimeout(() => void poll(), 30_000)
    }
    void poll()
    return () => {
      cancelled = true
      if (timer) {
        clearTimeout(timer)
      }
    }
  }, [command, refresh])

  const run = view?.run
  const decisionOpen = run?.pipeline.stages.decision === 'active'
  const blocked = run?.pipeline.stages.blocked === 'attention'
  const summary = view?.run?.summary?.trim()
  const testOutput = view?.run?.test?.passed === false ? view.run.test.output.trim() : ''
  const title = useMemo(() => t('auto.components.automations.qa.title', 'QA workflow'), [t])

  const act = async (action: QaAction): Promise<void> => {
    if (!run) {
      return
    }
    setPending(true)
    try {
      setError(null)
      const next = await callRuntimeRpc<QaView>(
        runtimeTarget(authority),
        'automation.qa',
        {
          automationId,
          runId: run.id,
          revision: run.revision,
          action
        },
        {
          timeoutMs: 30_000,
          ...(authority.kind === 'runtime'
            ? { expectedEnvironmentPairingRevision: authority.pairingRevision }
            : {})
        }
      )
      setView(next)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPending(false)
    }
  }

  const enable = async (): Promise<void> => {
    if (!command?.trim()) {
      return
    }
    setPending(true)
    try {
      setError(null)
      const next = await request({
        type: 'start',
        command: command.trim(),
        submit: true,
        ai: false,
        automatic: true
      })
      if (next) {
        setView(next)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPending(false)
    }
  }

  const disable = async (): Promise<void> => {
    setPending(true)
    try {
      setError(null)
      const next = await request({ type: 'disable' })
      if (next) {
        setView(next)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPending(false)
    }
  }

  if (!view?.rule && !command?.trim()) {
    return null
  }

  return (
    <section className="min-w-0 rounded-lg border border-border/60">
      <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5">
        <h3 className="text-sm font-medium">{title}</h3>
        {view?.rule ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" disabled={pending} aria-label={title}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void disable()}>
                <Pause className="size-3.5" />
                {t('auto.components.automations.qa.disable', 'Turn off')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <div className="flex flex-col gap-3 px-4 py-3 text-sm">
        {!view?.rule ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">
              {command
                ? t('auto.components.automations.qa.off', 'Run the self-test after each agent run.')
                : t(
                    'auto.components.automations.qa.noCommand',
                    'Add a precheck command to enable QA.'
                  )}
            </span>
            <Button size="sm" disabled={!command?.trim() || pending} onClick={() => void enable()}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('auto.components.automations.qa.enable', 'Enable')}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              <span>
                {run
                  ? statusLabel(view, t)
                  : t(
                      'auto.components.automations.qa.waitingRun',
                      'Waiting for the next agent run'
                    )}
              </span>
            </div>
            {summary ? (
              <pre className="scrollbar-sleek max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-xs leading-5">
                {summary}
              </pre>
            ) : null}
            {testOutput ? (
              <pre className="scrollbar-sleek max-h-32 overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-xs leading-5">
                {testOutput}
              </pre>
            ) : null}
            {blocked ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => void act({ type: 'retry' })}
              >
                <RotateCcw className="size-4" />
                {t('auto.components.automations.qa.retry', 'Run self-test again')}
              </Button>
            ) : null}
            {decisionOpen ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" disabled={pending}>
                    {t('auto.components.automations.qa.choose', 'Choose next step')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem
                    onSelect={() => void act({ type: 'decide', decision: 'accepted' })}
                  >
                    {t('auto.components.automations.qa.accept', 'Accept')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void act({ type: 'decide', decision: 'manual' })}
                  >
                    {t('auto.components.automations.qa.manual', 'I will handle it')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void act({ type: 'decide', decision: 'returned' })}
                  >
                    {t('auto.components.automations.qa.return', 'Return to QA')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void act({ type: 'decide', decision: 'deferred' })}
                  >
                    {t('auto.components.automations.qa.defer', 'Defer')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        )}
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </section>
  )
}
