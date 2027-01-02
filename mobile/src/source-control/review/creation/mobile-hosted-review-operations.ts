import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import {
  rpcResultVariant,
  rpcResultVariants
} from '../../../transport/rpc/rpc-operation-result-reader'
import {
  hostedReviewCreateFailedSchema,
  hostedReviewCreateOkSchema,
  hostedReviewEligibilitySchema,
  type MobileHostedReviewCreateFailed,
  type MobileHostedReviewCreateOk
} from './hosted-review-reply-schema'

export type MobileHostedReviewCreateReply =
  | MobileHostedReviewCreateOk
  | MobileHostedReviewCreateFailed

// Eligibility is advisory; skip refusal and let mobile fail closed.
export const hostedReviewEligibilityRead = deferredRpc.successOrSkip({
  name: 'hostedReview.creation-eligibility-or-skip',
  method: 'hostedReview.getCreationEligibility',
  read: rpcResultVariant('creation-eligibility', hostedReviewEligibilitySchema)
})

// Accepted creation may fail in-band; put success first so a stray error cannot override ok: true.
export const hostedReviewCreateRun = deferredRpc.requireResultOrThrowMessage({
  method: 'hostedReview.create',
  read: rpcResultVariants<'create-succeeded' | 'create-refused', MobileHostedReviewCreateReply>([
    rpcResultVariant('create-succeeded', hostedReviewCreateOkSchema),
    rpcResultVariant('create-refused', hostedReviewCreateFailedSchema)
  ])
})
