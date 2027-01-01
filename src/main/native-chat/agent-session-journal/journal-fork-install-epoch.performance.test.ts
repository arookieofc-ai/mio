import { expect, it, vi } from 'vitest'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  openTestAgentSessionDatabase,
  openTestAgentSessionRecordStore
} from '../../runtime/agent-session/records/agent-session-record-store-test-harness'
import { createForkRoot, prepareForkSource, textMessage } from './journal-fork-install.test-fixture'

// Guards PR #68957: fork install commits carry the installed physical epoch, so SqlAgentSessionJournal
// must not issue an extra database.sessionEpoch lookup on plain or first-message fork install.
it('skips database.sessionEpoch on fork install and retains it for ordinary epoch-replace', async () => {
  const root = await createForkRoot('mio-fork-epoch-perf-')
  const store = await openTestAgentSessionRecordStore(root)
  const database = await openTestAgentSessionDatabase(root)
  const stageInto = await prepareForkSource(store, database, 'chat-epoch-perf-src')

  const sessionEpochSpy = vi.spyOn(database, 'sessionEpoch')
  const plain = await stageInto('chat-epoch-perf-plain', '4')
  const plainCommit = await plain.target.write({ kind: 'fork-install' }, () => ({
    receipt: plain.receipt,
    forkInstall: plain.installation
  }))
  expect(plain.target.physicalCursor().epoch).toBe(plainCommit.forkInstalled!.epoch)
  expect(sessionEpochSpy).toHaveBeenCalledTimes(0)

  const firstMsg = await stageInto('chat-epoch-perf-send', '5')
  const sendCommit = await firstMsg.target.write(
    {
      kind: 'submission',
      input: {
        clientMessageId: 'first-1',
        fence: firstMsg.targetRecord.lease.runtimeFence,
        origin: 'client',
        body: textMessage('follow-up'),
        payloadFingerprint: agentSessionSendBodyFingerprint(
          'chat-epoch-perf-send',
          textMessage('follow-up')
        )
      }
    },
    () => ({ receipt: firstMsg.receipt, forkInstall: firstMsg.installation })
  )
  expect(firstMsg.target.physicalCursor().epoch).toBe(sendCommit.forkInstalled!.epoch)
  expect(sessionEpochSpy).toHaveBeenCalledTimes(0)

  await plain.target.write({
    kind: 'epoch-replace',
    reason: 'legacy_import',
    fence: plain.targetRecord.lease.runtimeFence,
    items: []
  })
  expect(sessionEpochSpy).toHaveBeenCalledTimes(1)
  expect(sessionEpochSpy).toHaveBeenCalledWith('chat-epoch-perf-plain')
})
