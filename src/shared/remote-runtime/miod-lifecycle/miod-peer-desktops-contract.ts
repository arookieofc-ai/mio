import { z } from 'zod'
import { lazyStrictZodObject, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

// Why: a WSL host's server is one per Linux login, so other Mio desktops may share it.
export const MIOD_PEER_DESKTOPS_METHOD = 'host.peerDesktops'
// A desktop names its installation on its long-lived control socket, so peers tell installations apart.
export const MIOD_DECLARE_CLIENT_METHOD = 'host.declareClient'

const ClientInstanceIdSchema = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_-]{8,128}$/))

export const MiodDeclareClientParamsSchema = lazyStrictZodObject(() => ({
  clientInstanceId: ClientInstanceIdSchema
}))

/** The caller's own installation, so none of its sockets count as another desktop. */
export const MiodPeerDesktopsParamsSchema = lazyStrictZodObject(() => ({
  clientInstanceId: ClientInstanceIdSchema.optional()
}))

/** Other desktop installations with a declared control socket open on this server right now. */
export const MiodPeerDesktopsResultSchema = lazyZodObject(() => ({
  peers: z.array(z.object({ name: z.string() }))
}))

export type MiodPeerDesktopsResult = z.infer<typeof MiodPeerDesktopsResultSchema>
