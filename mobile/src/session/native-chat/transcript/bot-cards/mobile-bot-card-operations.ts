// The RPCs the chat's bot cards call, all on the phone's bot allowlist.
import * as z from 'zod'
import { WEBHOOK_ADAPTERS } from '../../../../../../src/shared/connector-webhook-contract'
import { GoogleSetupRunSchema } from '../../../../../../src/shared/google/google-setup-run'
import { deferredRpc } from '../../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../../transport/rpc/rpc-operation-result-reader'

const BotRequestReadingSchema = z.looseObject({
  outcome: z.enum(['answered', 'posted', 'unanswered', 'dropped']).nullable(),
  answer: z.string().nullable(),
  mailIds: z.array(z.string()).optional(),
  chatId: z.string().nullable().optional()
})

export const botRequestOutcomeRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.request.outcome',
  read: rpcResultVariant('bot-request-outcome', BotRequestReadingSchema)
})

export const webhookCardRead = deferredRpc.requireResultOrThrowMessage({
  method: 'webhooks.card',
  read: rpcResultVariant(
    'webhook-card',
    z.looseObject({
      hookId: z.string(),
      botId: z.string(),
      state: z.enum(['pending', 'live', 'paused', 'orphaned']),
      url: z.string(),
      automationName: z.string(),
      adapter: z.enum(WEBHOOK_ADAPTERS).nullable().optional(),
      lastCall: z.looseObject({ at: z.number(), signatureValid: z.boolean() }).nullable().optional()
    })
  )
})

/** The hook's key-bearing URL and its key, fetched on the owner's tap and never shown. */
export const webhookKeyReveal = deferredRpc.requireResultOrThrowMessage({
  method: 'webhooks.reveal',
  read: rpcResultVariant(
    'webhook-key',
    z.looseObject({ url: z.string(), key: z.string().optional() })
  )
})

const GoogleSetupReadingSchema = z.looseObject({
  run: GoogleSetupRunSchema.nullable(),
  // Kept as sent; the card reads only the kinds and buttons it knows (mobile-google-setup-store).
  blocker: z.unknown()
})

export const googleSetupRead = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.googleSetup.read',
  read: rpcResultVariant('google-setup', GoogleSetupReadingSchema)
})

/** Tells a bot an offer card's answer as a hidden card answer, queued behind its running turn. */
export const botOfferAnswerSend = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.offer.answer',
  read: rpcResultVariant('bot-offer-answered', z.looseObject({ sent: z.boolean() }))
})

/** Records the owner's card answer; the host replies with the run and where it's stuck now. */
export const googleSetupAnswer = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.googleSetup.answer',
  read: rpcResultVariant('google-setup-answered', GoogleSetupReadingSchema)
})

/** The host's Google app and accounts, for its client id and what each account can use; `check` asks
 *  Google again first. */
export const googleStatusRead = deferredRpc.requireResultOrThrowMessage({
  method: 'google.status',
  read: rpcResultVariant(
    'google-status',
    z.looseObject({
      client: z
        .looseObject({ clientId: z.string(), projectId: z.string().optional() })
        .nullable()
        .optional(),
      // Absent from a host too old to keep a default.
      defaultAccount: z.string().nullable().optional(),
      accounts: z
        .array(
          z.looseObject({
            email: z.string(),
            // `reconnect`: Google ended this sign-in.
            status: z.string().optional(),
            // Google's own words for why it ended the sign-in.
            googleError: z.string().optional(),
            services: z.array(
              z.looseObject({
                service: z.string(),
                state: z.string(),
                detail: z.string().optional(),
                enableUrl: z.string().optional()
              })
            )
          })
        )
        .optional()
    })
  )
})
