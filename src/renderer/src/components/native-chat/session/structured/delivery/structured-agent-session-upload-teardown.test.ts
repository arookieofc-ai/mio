// @vitest-environment happy-dom
// An upload-backed send clears the composer before its files reach the host; a renderer teardown
// must return that input to the durable draft without letting the late upload send it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  call: vi.fn((_target: unknown, _method: string) => new Promise<never>(() => {}))
}))

vi.mock('../../../../../runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: mocks.call
}))
vi.mock(
  '../../../../../runtime/native-chat/host-capabilities/structured-agent-session-host-support',
  () => ({
    structuredAgentSessionHostSupports: vi.fn(async () => true)
  })
)

const SESSION = 'upload-teardown'
const SCOPE = `agent-session:${SESSION}`
const WORDS = 'Check the attached photo'
const PHOTO = '/local/photo.png'

type Prepared = { text: string }

async function modules() {
  const [draftStorage, draftLoad, draftStore, draftReset, pending, sender] = await Promise.all([
    import('@/components/native-chat/drafts/native-chat-composer-draft-storage'),
    import('@/components/native-chat/drafts/native-chat-composer-draft-load'),
    import('@/components/native-chat/drafts/native-chat-composer-draft-store'),
    import('@/components/native-chat/drafts/native-chat-draft-reset'),
    import('./structured-agent-session-pending-sends'),
    import('./structured-agent-session-message-sender')
  ])
  return { draftStorage, draftLoad, draftStore, draftReset, pending, sender }
}

async function flush(): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve()
  }
}

describe('an upload-backed send during renderer teardown', () => {
  beforeEach(() => {
    localStorage.clear()
    mocks.call.mockClear()
  })

  afterEach(async () => {
    const fresh = await modules()
    fresh.sender.resetStructuredAgentSessionSendsForTests()
    fresh.draftReset.clearNativeChatComposerDraftsForTests()
    vi.resetModules()
  })

  it('restores the draft on pagehide and never sends the late upload', async () => {
    const { draftStorage, draftLoad, draftStore, pending, sender } = await modules()
    const storage = draftStorage.createMemoryNativeChatComposerDraftStorage()
    draftStorage.setNativeChatComposerDraftStorageForTests(storage)
    await draftLoad.hydrateNativeChatComposerDrafts()
    draftStore.updateNativeChatComposerDraft(
      SCOPE,
      { text: WORDS, images: [{ id: 'img-1', path: PHOTO }] },
      'immediate'
    )
    // The composer clears itself once the send is accepted.
    draftStore.updateNativeChatComposerDraft(SCOPE, { text: '', images: [] }, 'immediate')

    // Closing may not leave time for IndexedDB, so only the synchronous journal can recover it.
    storage.write = () => new Promise(() => {})
    storage.update = () => new Promise(() => {})

    let resolveAttachments!: (prepared: Prepared) => void
    const upload = new Promise<Prepared>((resolve) => {
      resolveAttachments = resolve
    })
    const sent = sender.sendStructuredAgentSessionMessage({
      sessionId: SESSION,
      target: { kind: 'local' },
      text: WORDS,
      attachments: [{ path: PHOTO, previewUri: '' }],
      prepareAttachments: () => upload
    })
    expect(sent).not.toBeNull()
    expect(pending.getStructuredAgentSessionPendingSends(SESSION)).toMatchObject([
      { uploadState: 'uploading', issued: false }
    ])
    expect(draftStore.readNativeChatComposerDraft(SCOPE).text).toBe('')

    window.dispatchEvent(new Event('pagehide'))

    expect(draftStore.readNativeChatComposerDraft(SCOPE)).toMatchObject({
      text: WORDS,
      images: [{ path: PHOTO }]
    })
    expect(pending.getStructuredAgentSessionPendingSends(SESSION)).toEqual([])
    expect(await sent!.outcome).toBe('returned')

    resolveAttachments({ text: WORDS })
    await flush()
    expect(mocks.call.mock.calls.some((call) => call[1] === 'agentSession.send')).toBe(false)

    // A fresh renderer hydrates from storage plus the journal written during teardown.
    sender.resetStructuredAgentSessionSendsForTests()
    draftStorage.setNativeChatComposerDraftStorageForTests(null)
    vi.resetModules()
    const reloaded = await modules()
    const reloadedStorage = reloaded.draftStorage.createMemoryNativeChatComposerDraftStorage()
    reloaded.draftStorage.setNativeChatComposerDraftStorageForTests(reloadedStorage)
    await reloaded.draftLoad.hydrateNativeChatComposerDrafts()
    expect(reloaded.draftStore.readNativeChatComposerDraft(SCOPE)).toMatchObject({
      text: WORDS,
      images: [{ path: PHOTO }]
    })
  })
})
