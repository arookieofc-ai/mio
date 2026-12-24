// The Mio CLI name a session's launch gave its agent, for the notes its later turns carry.
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { botMioCliCommand } from './bot-mio-cli-command'

export function botSessionCliCommand(sessionId: string): Promise<string> {
  const record = readAgentSessionRecordStore()?.getRecord(sessionId)
  return botMioCliCommand(record?.provider, record?.location)
}
