import { useEffect, useMemo, useState } from 'react'
import { MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  subscribeSessionWorkerNotices,
  useOrchestrationSessionsWorkers
} from '@/lib/orchestration-session-workers'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { sendStructuredAgentSessionMessage } from '@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { AutomationRun } from '../../../../../shared/automations/history/automation-run'
import {
  activeWorkflowDecision,
  summarizePipelineRun
} from '../../../../../shared/automations/pipeline-run-summary'
import type { AutomationAuthorityRef } from '../../../../../shared/automations/ownership/automation-owner-ref'
import { getAutomationAuthorityTarget } from '../hosts/automation-host-client'

import { PipelineRunApprovalHistory } from './PipelineRunApprovalHistory'
import { BugfixRunEvidence } from './BugfixRunEvidence'
import { PipelineEvidenceWalkthrough } from './PipelineEvidenceWalkthrough'
import { PipelineCurrentWork } from './PipelineCurrentWork'
import { PipelineActivityTimeline } from './PipelineActivityTimeline'
import { GitHubWorkflowRunEvidence } from './GitHubWorkflowRunEvidence'
import { PipelineRunTrace, type PipelineRunTasks } from './PipelineRunTrace'
import { PipelineRunBaselineComparison } from './PipelineRunBaselineComparison'

export function PipelineRunPanel({
  run,
  runs,
  authority,
  now
}: {
  run: AutomationRun
  runs: readonly AutomationRun[]
  authority: AutomationAuthorityRef
  now: number
}) {
  const t = useTranslate()
  const target = useMemo(() => getAutomationAuthorityTarget(authority), [authority])
  const session = run.chatSessionId
  const bySession = useOrchestrationSessionsWorkers(target, session ? [session] : [], {
    visible: true
  })
  const workers = session ? bySession.get(session) : undefined
  const [snapshot, setSnapshot] = useState<PipelineRunTasks>({ tasks: [] })
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(
    () =>
      session
        ? subscribeSessionWorkerNotices(target, session, () => setAttempt((value) => value + 1))
        : undefined,
    [session, target]
  )
  useEffect(() => {
    if (!session) {
      return
    }
    const controller = new AbortController()
    void callRuntimeRpc<PipelineRunTasks>(
      target,
      'orchestration.taskList',
      { run: run.orchestrationRunId, brief: true, graph: true },
      {
        signal: controller.signal,
        background: true,
        expectedEnvironmentPairingRevision:
          authority.kind === 'runtime' ? authority.pairingRevision : undefined
      }
    ).then(
      (result) => {
        if (!controller.signal.aborted) {
          setSnapshot(result)
          setError('')
        }
      },
      (cause) => {
        if (!controller.signal.aborted) {
          setError(String(cause))
        }
      }
    )
    return () => controller.abort()
  }, [session, run.orchestrationRunId, run.status, workers, authority, target, attempt])
  const pendingMerge = snapshot.pipeline?.stopped
    ? undefined
    : snapshot.pipeline?.visits.find(
        (visit) =>
          !visit.next &&
          !visit.rejected &&
          visit.github?.kind === 'merge' &&
          visit.github.state === 'pending'
      )
  const checkedParent =
    pendingMerge &&
    snapshot.pipeline?.visits.find(
      (visit) => pendingMerge.parents.includes(visit.taskId) && visit.github?.kind === 'checks'
    )
  const automaticMerge = snapshot.pipeline?.graph.nodes.find(
    (node) => node.id === pendingMerge?.nodeId
  )?.githubGate?.automatic
  const reviewReportTask = automaticMerge ? checkedParent?.parents[0] : pendingMerge?.taskId
  const workflowSummary = snapshot.pipeline && summarizePipelineRun(snapshot.pipeline, run.status)
  const decision = activeWorkflowDecision(run.workflowSummary, now)
  const send = async (text: string, clearDraft = false) => {
    if (!session || sending || !text.trim()) {
      return
    }
    setSending(true)
    setNotice('')
    try {
      const pending = sendStructuredAgentSessionMessage({
        sessionId: session,
        target,
        text: text.trim(),
        callerKeepsText: true
      })
      if ((await pending?.outcome) === 'recorded') {
        if (clearDraft) {
          setMessage('')
        }
        setNotice(t('automations.pipeline.sent', 'Message recorded in the coordinator chat.'))
      } else {
        setNotice(
          t(
            'automations.pipeline.unconfirmed',
            'Open the coordinator chat to check delivery before sending again.'
          )
        )
      }
    } catch (cause) {
      setNotice(String(cause))
    }
    setSending(false)
  }
  const coordinatorPanel = (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <MessagesSquare className="size-4" />
          {t('automations.pipeline.coordinator', 'Run coordinator')}
        </h3>
        {session && run.workspaceId && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void activateAiVaultStructuredSession(
                { structuredSession: { sessionId: session, workspaceId: run.workspaceId! } },
                undefined,
                target
              )
            }
          >
            {t('automations.pipeline.openChat', 'Open coordinator chat')}
          </Button>
        )}
      </div>
      {workflowSummary && (workflowSummary.issueUrl || workflowSummary.pullRequestUrl) && (
        <div className="flex flex-wrap gap-1">
          {workflowSummary.issueUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={workflowSummary.issueUrl} target="_blank" rel="noreferrer">
                {t('automations.pipeline.openIssue', 'Open issue')}
              </a>
            </Button>
          )}
          {workflowSummary.pullRequestUrl && !pendingMerge && (
            <Button asChild variant="outline" size="sm">
              <a href={workflowSummary.pullRequestUrl} target="_blank" rel="noreferrer">
                {t('automations.pipeline.github.open', 'Open pull request')}
              </a>
            </Button>
          )}
        </div>
      )}
      {run.status === 'pending' && run.checkoutReservation && (
        <p role="status" className="text-xs text-muted-foreground">
          {t(
            'automations.pipeline.checkoutQueued',
            'Waiting for the checkout to become available.'
          )}
        </p>
      )}
      {run.status === 'dispatched' && (
        <PipelineCurrentWork
          snapshot={snapshot}
          workers={workers}
          target={target}
          session={session}
          now={now}
        />
      )}
      {pendingMerge && pendingMerge.github && session && run.status === 'dispatched' && (
        <GitHubWorkflowRunEvidence
          evidence={pendingMerge.github}
          approval={{
            checks: checkedParent ? checkedParent.github : undefined,
            report: snapshot.tasks.find((task) => task.id === reviewReportTask)?.result,
            busy: sending,
            recheck: automaticMerge
              ? undefined
              : () =>
                  void send(
                    `Verify the GitHub merge gate for task ${pendingMerge.taskId} in Run ${run.orchestrationRunId} now. Read the current workflow before acting. Use task-route --verify-github. Leave the merge to the user.`
                  )
          }}
        />
      )}
      {session && snapshot.pipeline && (
        <PipelineRunApprovalHistory
          sessionId={session}
          taskIds={new Set(snapshot.tasks.map((task) => task.id))}
          target={target}
        />
      )}
      {session && (
        <div className="flex flex-col items-start gap-2">
          <Textarea
            value={message}
            disabled={sending}
            aria-label={t('automations.pipeline.message', 'Message the coordinator')}
            placeholder={t(
              'automations.pipeline.placeholder',
              'Ask for progress or change this run’s plan…'
            )}
            onChange={(e) => setMessage(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!message.trim() || sending}
            onClick={() => void send(message, true)}
          >
            {t('automations.pipeline.send', 'Send to coordinator')}
          </Button>
          {notice && (
            <p role="status" className="text-xs text-muted-foreground">
              {notice}
            </p>
          )}
        </div>
      )}
      {session && run.orchestrationRunId && snapshot.pipeline && (
        <PipelineActivityTimeline
          key={JSON.stringify([authority, run.orchestrationRunId])}
          authority={authority}
          target={target}
          runId={run.orchestrationRunId}
          snapshot={snapshot}
          workers={workers}
          revision={attempt}
        />
      )}
      {session && (
        <div className="flex items-center justify-between border-t pt-2">
          <h4 className="text-sm font-medium">{t('automations.pipeline.nodes', 'Nodes')}</h4>
          <Button size="sm" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>
            {t('automations.pipeline.refresh', 'Refresh nodes')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <PipelineRunTrace
        {...snapshot}
        workers={workers}
        target={target}
        pairingRevision={authority.kind === 'runtime' ? authority.pairingRevision : undefined}
      />
      {snapshot.pipeline && (
        <PipelineRunBaselineComparison
          run={run}
          runs={runs}
          current={snapshot.pipeline}
          currentTasks={snapshot.tasks}
          target={target}
          pairingRevision={authority.kind === 'runtime' ? authority.pairingRevision : undefined}
        />
      )}
    </section>
  )
  const hasRegressionGate = Boolean(
    snapshot.pipeline?.graph.nodes.some((node) => node.testGate && 'regression' in node.testGate)
  )
  return (
    <>
      {hasRegressionGate && snapshot.pipeline && (
        <BugfixRunEvidence
          state={snapshot.pipeline}
          objective={snapshot.objective}
          target={target}
          active={run.status === 'pending' || run.status === 'dispatched'}
          decision={run.status === 'dispatched' ? (decision?.node ?? decision?.kind) : undefined}
        />
      )}
      {!hasRegressionGate && snapshot.pipeline && (
        <PipelineEvidenceWalkthrough
          state={snapshot.pipeline}
          objective={snapshot.objective}
          target={target}
        />
      )}
      {coordinatorPanel}
    </>
  )
}
