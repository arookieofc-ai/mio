import { expect, it } from 'vitest'
import type { JsonlRpcRecord } from '../../jsonl-rpc/peer'
import { JsonlRpcTimelineLane } from '../../jsonl-rpc/timeline-lane'
import { createLegacyProviderTimelineIdentityScheme } from '../../native-chat/agent-session-timeline/provider-timeline-identity'
import { agentJournalItemKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import { PiRpcDialogCallbacks } from './rpc-dialog-callbacks'

function harness(send?: (frame: JsonlRpcRecord) => Promise<void>) {
  const sent: JsonlRpcRecord[] = []
  const lane = new JsonlRpcTimelineLane({
    sink: { tryAppendTransition: () => ({ accepted: true }) },
    sessionId: 'pi-dialog-test',
    agent: 'pi',
    generation: 'gen-1',
    namespace: 'pi-dialog-test',
    pauseReading: () => {},
    resumeReading: () => {},
    onInputAccepted: () => {},
    onFailed: () => {}
  })
  const dialogs = new PiRpcDialogCallbacks(
    lane,
    async (frame) => {
      sent.push(frame)
      await send?.(frame)
    },
    () => {},
    null,
    () => {}
  )
  return { dialogs, sent }
}

it('keeps a same-id dialog in the pending budget when a turn ends during its answer send', async () => {
  let releaseAnswer = (): void => {}
  const { dialogs } = harness((frame) =>
    frame.cancelled
      ? Promise.resolve()
      : new Promise((resolve) => {
          releaseAnswer = resolve
        })
  )
  dialogs.receive({ type: 'extension_ui_request', id: 'd-1', method: 'confirm', title: 'First' })
  const itemId = agentJournalItemKey(
    createLegacyProviderTimelineIdentityScheme({
      agent: 'pi',
      sessionId: 'pi-dialog-test'
    }).request({ generation: 'gen-1', key: 'd-1', incarnation: 1 })
  )
  const answering = dialogs.respond(itemId, { kind: 'option', optionId: 'yes' }, async () => {})
  await Promise.resolve()
  dialogs.cancelAll()
  dialogs.receive({ type: 'extension_ui_request', id: 'd-1', method: 'confirm', title: 'Second' })
  releaseAnswer()
  await answering

  for (let id = 2; id <= 64; id += 1) {
    dialogs.receive({
      type: 'extension_ui_request',
      id: `d-${id}`,
      method: 'confirm',
      title: 'Open'
    })
  }
  expect(() =>
    dialogs.receive({
      type: 'extension_ui_request',
      id: 'd-65',
      method: 'confirm',
      title: 'Overflow'
    })
  ).toThrow('Pi dialog identity or capacity violation')
})
