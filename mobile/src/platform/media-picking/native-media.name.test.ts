import { expect, it } from 'vitest'
import {
  mediaNameResultSchema,
  mediaPickResultSchema
} from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'
import { MediaHandleRegistry } from '../../mobile-web-shell/native-capabilities/media-handle-registry'
import { createNativeMediaVerbServer, type NativeMediaFile } from './native-media'

function fakeFile(size: number): NativeMediaFile {
  return {
    size,
    open: () => ({
      offset: null,
      readBytesSync: () => new Uint8Array(),
      close: () => {}
    })
  }
}

it('caps a long picked name without splitting an emoji, keeping its extension', async () => {
  const registry = new MediaHandleRegistry({ now: () => 1_000, discard: () => {} })
  const server = createNativeMediaVerbServer({
    registry,
    launchLibrary: async () => ({
      canceled: false,
      assets: [
        {
          uri: 'file:///long.jpg',
          mimeType: 'image/jpeg',
          fileName: `${'n'.repeat(250)}\u{1F600}${'m'.repeat(10)}.jpg`
        }
      ]
    }),
    launchFiles: async () => ({ canceled: true, assets: [] }),
    readClipboardImage: async () => null,
    stageBase64: () => 'file:///clip.png',
    openFile: () => fakeFile(512),
    ownsStagedUri: (uri) => uri.startsWith('file:'),
    copyIntoCache: (uri) => uri,
    discard: () => {}
  })

  const picked = mediaPickResultSchema.parse(
    await server('native.media.pick', { source: 'library', multiple: false })
  )
  expect(picked.items).toHaveLength(1)
  const { name } = mediaNameResultSchema.parse(
    await server('native.media.name', { handle: picked.items[0]!.handle })
  )
  expect(name).toBe(`${'n'.repeat(250)}.jpg`)
})
