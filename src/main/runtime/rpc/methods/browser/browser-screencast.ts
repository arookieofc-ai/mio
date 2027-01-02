import { workspaceMethod } from '../method-by-permission'
import { defineStreamingMethod } from '../../core'
import { BrowserError } from '../../../../browser/browser-error'

import { BROWSER_UNAVAILABLE_ERROR_CODE } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { runtimeBrowserCommandsFactoryIsAvailable } from '../../../browser/installation/runtime-browser-commands-factory'
import {
  Screencast,
  ScreencastAck,
  ScreencastUnsubscribe
} from '../../../../../shared/rpc-contract/browser/browser-screencast-params'

export const BROWSER_SCREENCAST_METHODS = [
  defineStreamingMethod({
    name: 'browser.screencast',
    permission: 'workspace',
    params: Screencast,
    handler: async (
      params,
      { runtime, connectionId, pairedDeviceId, clientKind, sendBinary, signal },
      emit
    ) =>
      runtime.browserScreencast(params, {
        connectionId,
        pairedDeviceId,
        // Pairing scope distinguishes phone drivers from desktop/web viewers of the same stream.
        clientKind,
        sendBinary,
        signal,
        emit
      })
  }),
  workspaceMethod(
    'browser.screencast.unsubscribe',
    ScreencastUnsubscribe,
    async (params, { runtime }) => {
      if (!runtimeBrowserCommandsFactoryIsAvailable()) {
        throw new BrowserError(
          BROWSER_UNAVAILABLE_ERROR_CODE,
          'Browser automation is unavailable on this host.'
        )
      }
      runtime.cleanupSubscription(params.subscriptionId)
      return { unsubscribed: true }
    }
  ),
  // The retired local producer has no frames in flight. Older viewers may still acknowledge them.
  workspaceMethod('browser.screencast.ack', ScreencastAck, async () => ({ credited: false }))
]
