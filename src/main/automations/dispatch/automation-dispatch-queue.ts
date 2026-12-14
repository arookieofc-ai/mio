import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import { isMiodFencedAutomation } from '../ownership/miod-fenced-automation'
import { AutomationDispatchCancelledError } from './automation-dispatch-cancelled-error'
import { requestAutomationDispatch } from './automation-dispatch-request'
import { WorkflowCheckoutQueue } from './workflow-checkout-queue'
import { workflowCheckoutReservation } from './workflow-checkout-reservation'

type DispatchContext = Parameters<typeof requestAutomationDispatch>[0]
type Target = Parameters<typeof requestAutomationDispatch>[3]
type LaunchContext = Pick<
  DispatchContext,
  | 'store'
  | 'runs'
  | 'botDispatcher'
  | 'resolveTarget'
  | 'markDispatchResult'
  | 'watchRun'
  | 'onRunRefused'
> & {
  generation(): number
  isActive(generation: number): boolean
  launcher(): ReturnType<DispatchContext['launcher']>
  chatDispatcher(): DispatchContext['chatDispatcher']
  runPrecheck(automationId: string, runId: string): ReturnType<DispatchContext['runPrecheck']>
}

export function createAutomationDispatchQueue(ctx: LaunchContext) {
  const lanes = new Map<string, Promise<void>>()
  const inLane = <T>(id: string, operation: () => Promise<T>) =>
    runKeyedSerializedOperation(lanes, id, operation)
  const dispatch = (
    automation: Automation,
    run: AutomationRun,
    target: Target,
    generation: number
  ) =>
    inLane(automation.id, () =>
      requestAutomationDispatch(
        {
          ...ctx,
          isActive: () => ctx.isActive(generation),
          chatDispatcher: ctx.chatDispatcher(),
          runPrecheck: () => ctx.runPrecheck(automation.id, run.id)
        },
        automation,
        run,
        target
      )
    )
  async function fail(run: AutomationRun, generation: number, error: unknown) {
    if (!ctx.isActive(generation) || error instanceof AutomationDispatchCancelledError) {
      return
    }
    const current = ctx.store.listAutomationRuns(run.automationId).find(({ id }) => id === run.id)
    if (current?.status === 'pending' || current?.status === 'dispatching') {
      const message = error instanceof Error ? error.message : String(error)
      await ctx.markDispatchResult({ runId: run.id, status: 'dispatch_failed', error: message })
    }
  }
  const queue = new WorkflowCheckoutQueue(
    () => ctx.store.listAutomationRuns(),
    (run) => {
      const generation = ctx.generation()
      if (!ctx.isActive(generation)) {
        return
      }
      const automation = ctx.store.findListedAutomation(run.automationId)
      if (
        !automation ||
        isMiodFencedAutomation(ctx.store, automation) ||
        (!automation.bot && !ctx.chatDispatcher())
      ) {
        return
      }
      return (async () => {
        const target = ctx.resolveTarget(automation)
        const current = await workflowCheckoutReservation(ctx.store, automation, target)
        if (
          current?.key !== run.checkoutReservation?.key ||
          current?.definition !== run.checkoutReservation?.definition
        ) {
          throw new Error('The queued workflow or checkout changed before launch. Start a new run.')
        }
        await dispatch(automation, run, target, generation)
      })().catch((error: unknown) => fail(run, generation, error))
    }
  )
  return {
    inLane,
    drain: () => queue.drain(),
    request(automation: Automation, run: AutomationRun, target: Target, generation: number) {
      if (run.checkoutReservation) {
        queue.drain()
        return Promise.resolve(run)
      }
      return dispatch(automation, run, target, generation)
    },
    launch(
      automation: Automation,
      run: AutomationRun,
      target: Target,
      generation: number,
      afterCreate?: () => Promise<unknown>
    ): void {
      void (async () => {
        await afterCreate?.()
        await this.request(automation, run, target, generation)
      })()
        .catch((error: unknown) => fail(run, generation, error))
        .catch((error: unknown) =>
          console.error('[automations] could not record a failed launch', error)
        )
    }
  }
}
