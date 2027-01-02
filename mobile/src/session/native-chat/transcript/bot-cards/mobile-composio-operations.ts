// The Composio RPCs the chat's setup cards call, all on the phone's bot allowlist.
import * as z from 'zod'
import { deferredRpc } from '../../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../../transport/rpc/rpc-operation-result-reader'

export const composioStatusRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.status',
  read: rpcResultVariant(
    'composio-status',
    // `key` is ok, none, rejected or unreadable; a newer state reads as not ok.
    z.looseObject({ key: z.string(), added: z.boolean() })
  )
})

export const composioConnectionsRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.connections',
  read: rpcResultVariant(
    'composio-connections',
    z.looseObject({
      connections: z.array(
        z.looseObject({
          app: z.string(),
          // Composio's name for the app; absent from an older host.
          name: z.string().optional(),
          status: z.string(),
          label: z.string().nullable(),
          // The sign-in's account, which Disconnect names; absent from an older host.
          id: z.string().optional()
        })
      ),
      pending: z.array(z.looseObject({ app: z.string(), url: z.string() }))
    })
  )
})

/** A page of Composio's app catalog, read with the host's key. */
export const composioAppsRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.apps',
  read: rpcResultVariant(
    'composio-apps',
    z.looseObject({
      apps: z.array(z.looseObject({ slug: z.string(), name: z.string() })),
      nextCursor: z.string().nullable()
    })
  )
})

/** How one app signs in at Composio now. */
export const composioAppRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.app',
  read: rpcResultVariant('composio-app', z.looseObject({ signIn: z.string() }))
})

/** Checks the key with Composio and saves it on the host; bots never see it. */
export const composioSetKey = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.setKey',
  read: rpcResultVariant('composio-key-set', z.unknown())
})

export const composioDeclineKey = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.declineKey',
  read: rpcResultVariant('composio-key-declined', z.unknown())
})

/** Starts the app's sign-in; the host waits for it and the phone opens the page. */
export const composioConnect = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.connect',
  read: rpcResultVariant('composio-connect', z.looseObject({ url: z.string() }))
})

/** Gives the bot its Composio tool, for an app with nothing to sign in to. */
export const composioAdd = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.add',
  read: rpcResultVariant('composio-added', z.unknown())
})

export const composioDisconnect = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.disconnect',
  read: rpcResultVariant('composio-disconnected', z.unknown())
})

export const composioCancelConnect = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.cancelConnect',
  read: rpcResultVariant('composio-connect-cancelled', z.unknown())
})

const EventsStatusSchema = z.looseObject({
  target: z.enum(['none', 'ours', 'other']),
  on: z.boolean(),
  ingress: z.looseObject({ hookId: z.string(), signed: z.boolean() }).optional()
})
export type MobileComposioEventsStatus = z.infer<typeof EventsStatusSchema>

export const composioEventsStatusRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.eventsStatus',
  read: rpcResultVariant('composio-events-status', EventsStatusSchema)
})

export const composioSetUpEvents = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.setUpEvents',
  read: rpcResultVariant('composio-events-set-up', z.unknown())
})

/** Makes the project's events hook, which the by-hand steps copy. */
export const composioEventsByHand = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.composio.eventsByHand',
  read: rpcResultVariant('composio-events-by-hand', z.unknown())
})
