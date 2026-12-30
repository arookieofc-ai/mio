import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { pairedRuntimeConnectionFromOffer } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import { sendRemoteRuntimeRequestOnSocket } from '../../../../shared/remote-runtime/requests/remote-runtime-request-socket'
import { Store } from '../../../persistence/loading-store/store'
import {
  closeTestStores,
  createSqliteTestStore
} from '../../../persistence/persistence-test-harness'
import { MioRuntimeService } from '../../mio-runtime'
import { CLIENT_UI_METHODS } from '../methods/client-state/client-ui'
import { BOT_METHODS } from '../methods/bots'
import { MioRuntimeRpcServer } from './runtime-rpc'

const serverOptions = (runtime: MioRuntimeService, userDataPath: string) => ({
  runtime,
  userDataPath,
  enableWebSocket: true,
  wsPort: 0,
  methods: [...CLIENT_UI_METHODS, ...BOT_METHODS]
})

function offer(server: MioRuntimeRpcServer, scope: 'runtime' | 'mobile' = 'runtime') {
  const offered = server.createPairingOffer({
    scope,
    reach: 'this-computer',
    name: 'Test'
  })
  if (!offered.available) {
    throw new Error('pairing offer unavailable')
  }
  const code = parsePairingCode(offered.pairingUrl)
  if (!code) {
    throw new Error('invalid pairing offer')
  }
  return { deviceId: offered.deviceId, connection: pairedRuntimeConnectionFromOffer(code) }
}

describe('local desktop bot folder mirror persistence', () => {
  it('persists the local desktop mirror and rejects untrusted writes', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'mio-local-desktop-ui-'))
    onTestFinished(async () => {
      await closeTestStores()
      rmSync(userDataPath, { recursive: true, force: true })
    })
    const store = createSqliteTestStore(Store, { dataFile: join(userDataPath, 'mio-data.json') })
    const runtime = new MioRuntimeService(store)
    const server = new MioRuntimeRpcServer(serverOptions(runtime, userDataPath))
    await server.start()
    try {
      const { deviceId, connection: local } = offer(server)
      server.setLocalDesktopDeviceId(deviceId)
      const trusted = await sendRemoteRuntimeRequestOnSocket(
        local,
        'ui.set',
        {
          botSidebarFolders: {
            folders: [
              {
                id: 'build',
                name: '  Build  ',
                keys: ['local/bot-a'],
                icon: { type: 'emoji', emoji: '🔨' },
                color: '#123456'
              }
            ]
          }
        },
        5_000
      )
      expect(trusted).toMatchObject({ ok: true })
      expect(runtime.getUIState().botSidebarFolders).toEqual({
        folders: [
          {
            id: 'build',
            name: 'Build',
            folded: false,
            keys: ['local/bot-a'],
            icon: { type: 'emoji', emoji: '🔨' },
            color: '#123456'
          }
        ]
      })
      const { connection: untrusted } = offer(server)
      await expect(
        sendRemoteRuntimeRequestOnSocket(
          untrusted,
          'ui.set',
          {
            hideSleepingWorkspaces: true,
            botSidebarFolders: { folders: [{ id: 'stolen', name: 'Stolen', keys: [] }] }
          },
          5_000
        )
      ).resolves.toMatchObject({ ok: true })
      expect(runtime.getUIState().hideSleepingWorkspaces).toBe(true)
      const { connection: phone } = offer(server, 'mobile')
      await expect(
        sendRemoteRuntimeRequestOnSocket(phone, 'bots.list', undefined, 5_000)
      ).resolves.toMatchObject({
        ok: true,
        result: {
          botSidebarFolders: {
            folders: [
              { id: 'build', name: 'Build', icon: { type: 'emoji', emoji: '🔨' }, color: '#123456' }
            ]
          }
        }
      })
    } finally {
      await server.stop()
    }
  })
})
