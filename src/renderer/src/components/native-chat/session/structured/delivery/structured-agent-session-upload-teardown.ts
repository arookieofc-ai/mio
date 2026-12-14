import { journalNativeChatComposerDraftTeardown } from '../../../drafts/native-chat-composer-draft-persistence'
import {
  getStructuredAgentSessionPendingSends,
  structuredAgentSessionsWithPendingSends
} from './structured-agent-session-pending-sends'
import { stopStructuredAgentSessionPendingSend } from './structured-agent-session-send-runtime'

let teardownInstalled = false

/** Return upload-backed sends that never reached the host before the renderer unloads. */
function returnUnissuedStructuredAgentSessionUploads(): void {
  let returned = false
  for (const sessionId of structuredAgentSessionsWithPendingSends()) {
    for (const entry of getStructuredAgentSessionPendingSends(sessionId)) {
      if (entry.uploadState === undefined || entry.issued) {
        continue
      }
      try {
        returned =
          stopStructuredAgentSessionPendingSend(sessionId, entry.clientMessageId) || returned
      } catch (error) {
        console.error('[native-chat-send] an unissued upload could not be returned', error)
      }
    }
  }
  if (returned) {
    // IndexedDB may not commit before the window exits, so keep the returned draft in the sync journal.
    journalNativeChatComposerDraftTeardown()
  }
}

/** Register once on the first upload-backed send; a canceled beforeunload must keep uploads live. */
export function installStructuredAgentSessionUploadTeardown(): void {
  if (
    teardownInstalled ||
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function'
  ) {
    return
  }
  teardownInstalled = true
  window.addEventListener('pagehide', returnUnissuedStructuredAgentSessionUploads)
}

export function resetStructuredAgentSessionUploadTeardownForTests(): void {
  if (
    teardownInstalled &&
    typeof window !== 'undefined' &&
    typeof window.removeEventListener === 'function'
  ) {
    window.removeEventListener('pagehide', returnUnissuedStructuredAgentSessionUploads)
  }
  teardownInstalled = false
}
