import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { ANTIGRAVITY_ACP_HOME } from '../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'
import { getProfileUserDataPath } from '../mio-profiles/profile-storage-paths'
import { admitTranscriptPath } from '../native-chat/transcript-discovery/transcript-path-admission'
import { ANTIGRAVITY_MANAGED_CHAT_HOMES } from './antigravity-chat-home'
import {
  ANTIGRAVITY_FULL_TRANSCRIPT_FILE as FULL_TRANSCRIPT,
  ANTIGRAVITY_TRANSCRIPT_FILE as COMPACT_TRANSCRIPT,
  antigravityConversationIdFromTranscriptPath
} from '../ai-vault/scanners/antigravity/session-scanner-antigravity-paths'
import {
  directoryTranscriptImport,
  type StructuredAgentTranscriptImport
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { agentSessionRefusalError } from '../../shared/agent-session/failures/agent-session-wire-refusals'
import { agentSessionAccountHomePath } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { isTranscriptFile } from '../native-chat/transcript-discovery/transcript-file-presence'
import { agyUsesApiKey, isAntigravityHostAccountHome } from './antigravity-host-acp'

/** agy keeps terminal conversations here; the host's `agy acp` reads and writes the same store. */
const AGY_CONVERSATION_FOLDER = 'antigravity-cli'
const CONVERSATION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/

function isAgyHome(path: string): boolean {
  return isAntigravityHostAccountHome({ variable: 'GEMINI_HOME', path })
}

function isManagedHome(path: string): boolean {
  return ANTIGRAVITY_MANAGED_CHAT_HOMES.includes(basename(path))
}

function managedHomes(selected: string): string[] {
  const stateDirectory = isManagedHome(selected)
    ? dirname(selected)
    : hasAppEnvironment()
      ? getProfileUserDataPath()
      : undefined
  return stateDirectory
    ? ANTIGRAVITY_MANAGED_CHAT_HOMES.map((folder) => join(stateDirectory, folder))
    : []
}

const directories = directoryTranscriptImport({
  conversationStore: ({ accountHomePath }) => {
    if (isAgyHome(accountHomePath)) {
      return join(accountHomePath, AGY_CONVERSATION_FOLDER)
    }
    return isManagedHome(accountHomePath) ? join(accountHomePath, ANTIGRAVITY_ACP_HOME) : null
  },
  // HOME (Git Bash, MSYS) can differ from the USERPROFILE home agy itself uses on Windows.
  accountHomeCandidates: ({ selectedAccountHomePath }) => [
    ...new Set([
      ...(isAgyHome(selectedAccountHomePath) || isManagedHome(selectedAccountHomePath)
        ? [selectedAccountHomePath]
        : []),
      join(homedir(), '.gemini'),
      ...managedHomes(selectedAccountHomePath)
    ])
  ],
  findTranscript: ({ providerSessionId, store }) => findInStore(store, providerSessionId)
})

async function findInStore(store: string, providerSessionId: string): Promise<string | null> {
  if (!CONVERSATION_ID.test(providerSessionId)) {
    return null
  }
  const logs = join(store, 'brain', providerSessionId, '.system_generated', 'logs')
  for (const name of [FULL_TRANSCRIPT, COMPACT_TRANSCRIPT]) {
    if (await isTranscriptFile(join(logs, name))) {
      return join(logs, name)
    }
  }
  return null
}

async function admitManagedTranscript(
  store: string,
  path: string,
  sessionId?: string
): Promise<string | null> {
  const admitted = await admitTranscriptPath(store, path)
  if (!admitted) {
    return null
  }
  const id = antigravityConversationIdFromTranscriptPath(admitted.relativePath)
  const expectedId = sessionId ?? antigravityConversationIdFromTranscriptPath(path)
  if (!id || !CONVERSATION_ID.test(id) || id !== expectedId) {
    return null
  }
  const file = basename(admitted.path)
  const expected = join('brain', id, '.system_generated', 'logs', file)
  return (file === FULL_TRANSCRIPT || file === COMPACT_TRANSCRIPT) &&
    admitted.relativePath === expected
    ? admitted.path
    : null
}

export const ANTIGRAVITY_TRANSCRIPT_IMPORT: StructuredAgentTranscriptImport = {
  ...directories,
  // A host chat drops inherited API keys, so an agy set up for one would fail every prompt.
  accountHomeCandidates: async (input) => {
    const homes = await directories.accountHomeCandidates(input)
    const usable = await Promise.all(
      homes.map(async (home) => {
        const path = agentSessionAccountHomePath(home) ?? ''
        if (!isManagedHome(path)) {
          return !(await agyUsesApiKey(dirname(path)))
        }
        const store = join(path, ANTIGRAVITY_ACP_HOME)
        if (input.transcriptPath) {
          return Boolean(
            await admitManagedTranscript(store, input.transcriptPath, input.providerSessionId)
          )
        }
        return input.providerSessionId
          ? Boolean(await findInStore(store, input.providerSessionId))
          : false
      })
    )
    const candidates = homes.filter((_, index) => usable[index])
    if (homes.length > 0 && candidates.length === 0) {
      throw agentSessionRefusalError(
        'structured_agent_session_unsupported',
        { reason: 'hostUnsupported' },
        'agy is set up with an API key, which Antigravity Chat cannot use. Continue this conversation in the terminal.'
      )
    }
    return candidates
  },
  // A hook may name the compact transcript; import the full one beside it when it exists.
  admitTranscriptPath: async (input) => {
    const admit = (path: string) =>
      basename(input.store) === ANTIGRAVITY_ACP_HOME
        ? admitManagedTranscript(input.store, path)
        : directories.admitTranscriptPath({ store: input.store, transcriptPath: path })
    const admitted = await admit(input.transcriptPath)
    if (!admitted || basename(admitted) !== COMPACT_TRANSCRIPT) {
      return admitted
    }
    const full = join(dirname(admitted), FULL_TRANSCRIPT)
    // An unreadable full transcript leaves the admitted compact one.
    return (await isTranscriptFile(full).catch(() => false))
      ? ((await admit(full)) ?? admitted)
      : admitted
  }
}
