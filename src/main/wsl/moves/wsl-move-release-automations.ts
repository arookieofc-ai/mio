import { z } from 'zod'
import { isFinalAutomationRunStatus } from '../../../shared/automations/history/automation-run'
import { AUTOMATION_RUN_STATUSES } from '../../../shared/bots/bot-activity-schema'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { WslMoveCutover } from '../../../shared/wsl-move/wsl-move-cutover'
import type { Store } from '../../persistence/loading-store/store'
import {
  applyWslMoveAutomationStatesHere,
  stopWslMoveHostAutomations,
  wslMoveAutomationIntentHere,
  type WslMoveHostAutomationPorts,
  type WslMoveLocalAutomationStateUpdate,
  type WslMoveHostAutomationStop
} from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-undo-host-automations'
import {
  AUTOMATION_NOT_FOUND,
  ShownAutomationSchema
} from '../host-lifecycle/wsl-host-automation-enable'
import type { HostRequest } from './wsl-move-destination'

const runsReply = lazyZodSchema(() =>
  z.object({ runs: z.array(z.object({ status: z.enum(AUTOMATION_RUN_STATUSES) })) })
)

function remoteAutomations(
  request: HostRequest
): Pick<WslMoveHostAutomationPorts, 'read' | 'restore' | 'disable'> {
  async function readOne(id: string) {
    try {
      return ShownAutomationSchema.parse(await request('automation.show', { id })).automation
        .enabled
    } catch (error) {
      if (error instanceof Error && error.message.includes(AUTOMATION_NOT_FOUND)) {
        return 'deleted' as const
      }
      throw error
    }
  }

  async function setEnabled(id: string, enabled: boolean) {
    const reply = await request('automation.update', { id, updates: { enabled } })
    if (ShownAutomationSchema.parse(reply).automation.enabled !== enabled) {
      throw new Error('wsl_move_automation_state_mismatch')
    }
  }

  async function restore(ids: readonly string[]) {
    const leftOff: string[] = []
    for (const id of ids) {
      try {
        if ((await readOne(id)) === false) {
          await setEnabled(id, true)
        }
      } catch {
        leftOff.push(id)
      }
    }
    if (leftOff.length) {
      throw Object.assign(new Error('wsl_move_automation_restore_failed'), { leftOff })
    }
  }

  return {
    async read(ids) {
      const states = new Map<string, boolean | 'deleted'>()
      for (const id of ids) {
        states.set(id, await readOne(id))
      }
      return Object.fromEntries(states)
    },
    restore,
    async disable(ids) {
      const attempted: string[] = []
      try {
        for (const id of ids) {
          // A lost reply can still mean the change reached the host.
          attempted.push(id)
          await setEnabled(id, false)
        }
        return attempted
      } catch (error) {
        await restore(attempted)
        throw error
      }
    }
  }
}

export async function wslMoveHostRunsStopped(
  request: HostRequest,
  ids: readonly string[]
): Promise<boolean> {
  const host = remoteAutomations(request)
  const states = await host.read(ids)
  for (const automationId of ids) {
    if (states[automationId] === 'deleted') {
      continue
    }
    const { runs } = runsReply.parse(await request('automation.runs', { automationId }))
    if (states[automationId] || runs.some((run) => !isFinalAutomationRunStatus(run.status))) {
      return false
    }
  }
  return true
}

export async function prepareWslMoveAutomationRelease(
  store: Store,
  userDataPath: string,
  move: Readonly<WslMoveCutover>,
  ids: readonly string[],
  request: HostRequest | null
): Promise<WslMoveHostAutomationStop> {
  const local: Omit<WslMoveHostAutomationPorts, 'read' | 'disable' | 'restore'> = {
    listHere: () => store.listAutomations(),
    setHere(updates) {
      const applied: WslMoveLocalAutomationStateUpdate[] = []
      try {
        for (const { id, enabled } of updates) {
          store.updateAutomation(id, { enabled })
          applied.push({ id, enabled })
        }
        return { applied }
      } catch (error) {
        return { applied, error }
      }
    },
    advanceHere: (ids) => store.advanceAutomationNextRuns(new Set(ids)),
    flushHere: () => store.flushPendingOrThrowAsync()
  }
  if (!request) {
    return {
      outcome: 'stopped',
      restore: async () => {},
      applyHere: () =>
        applyWslMoveAutomationStatesHere(
          local,
          wslMoveAutomationIntentHere(move, move.undoHostAutomationIntent ?? {})
        )
    }
  }
  return stopWslMoveHostAutomations(userDataPath, move.migrationId, ids, {
    ...local,
    ...remoteAutomations(request)
  })
}
