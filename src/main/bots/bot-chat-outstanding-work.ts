import {
  formatMioSessionAddress,
  type MioSessionId
} from '../../shared/agent-session/identity/mio-session-address'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'

function openQuestion(handle: '?1' | '?2'): string {
  return `SELECT 1 FROM bot_requests r JOIN messages m ON m.id = r.message_id
    LEFT JOIN bot_request_outcomes o ON o.message_id = r.message_id
    WHERE m.from_handle = ${handle} AND o.message_id IS NULL`
}

const CHAT_WORK_SQL = `SELECT 1 WHERE
  EXISTS (SELECT 1 FROM messages WHERE to_handle = ?1 AND read = 0)
  OR EXISTS (${openQuestion('?1')})`

const ACTIVE_RUN_SQL = `SELECT 1 WHERE
  EXISTS (SELECT 1 FROM dispatch_contexts WHERE run_id = ?1 AND status IN ('pending', 'dispatched'))
  OR EXISTS (SELECT 1 FROM remote_dispatches WHERE run_id = ?1 AND status IN ('pending', 'dispatched') AND task_settled_here = 0)
  OR EXISTS (SELECT 1 FROM remote_run_links l JOIN remote_placements rp ON rp.conversation_id = l.conversation_id WHERE l.run_id = ?1 AND l.state = 'open' AND rp.state = 'reserved')
  OR EXISTS (SELECT 1 FROM tasks WHERE run_id = ?1 AND status IN ('pending', 'ready', 'dispatched', 'blocked'))
  OR EXISTS (SELECT 1 FROM decision_gates WHERE run_id = ?1 AND status = 'pending')
  OR EXISTS (SELECT 1 FROM messages WHERE to_handle = ?2 AND read = 0 AND delivery_contract = 'current_delivery')
  OR EXISTS (SELECT 1 FROM question_threads WHERE run_id = ?1 AND status = 'pending')
  OR EXISTS (SELECT 1 FROM remote_owned_questions WHERE run_id = ?1 AND ended IS NULL)
  OR EXISTS (${openQuestion('?2')})`

export function botChatHasOutstandingWork(db: OrchestrationDb, ids: MioSessionId[]): boolean {
  const chatWork = db.db.prepare(CHAT_WORK_SQL)
  const runWork = db.db.prepare(ACTIVE_RUN_SQL)
  for (const mioSessionId of ids) {
    if (chatWork.get(formatMioSessionAddress(mioSessionId))) {
      return true
    }
    const runs = db.runsBoundToCoordinator({ mioSessionId, paneKey: null, terminalHandle: null })
    if (runs.some((run) => runWork.get(run.id, `run:${run.id}`))) {
      return true
    }
  }
  return false
}
