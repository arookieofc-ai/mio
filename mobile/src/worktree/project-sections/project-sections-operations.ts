import * as z from 'zod'
import { MOBILE_PROJECT_SECTIONS_METHOD } from '../../../../src/shared/sidebar-list/catalog/mobile-project-sections-contract'
import {
  ProjectGroupSchema,
  ProjectSectionCatalogSchema,
  type ServedProjectSections
} from '../../../../src/shared/sidebar-list/catalog/project-section-catalog-schema'
import { salvagingArray } from '../../../../src/shared/validation/zod-salvage'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import type { RpcResponse } from '../../transport/rpc/rpc-wire-types'

export type { ServedProjectSections }

export const projectSectionsRead = deferredRpc.successOrSkip({
  name: 'mobileRelay.projectSections-or-skip',
  method: MOBILE_PROJECT_SECTIONS_METHOD,
  read: rpcResultVariant(
    'project-sections',
    z
      .object({ catalog: ProjectSectionCatalogSchema.nullable() })
      .transform(({ catalog }) => catalog)
  )
})

export const hostProjectGroupsRead = deferredRpc.successOrSkip({
  name: 'projectGroup.host-groups-or-skip',
  method: 'projectGroup.list',
  read: rpcResultVariant(
    'project-groups',
    z.object({ groups: salvagingArray(ProjectGroupSchema) }).transform(({ groups }) => groups)
  )
})

// Older hosts return null; transient failure retains grouping so a lost reply cannot regroup the list.
export function readServedProjectSections(
  reply: RpcResponse | null
): { kind: 'answered'; value: ServedProjectSections | null } | { kind: 'kept' } {
  if (!reply) {
    return { kind: 'kept' }
  }
  if (!reply.ok) {
    return isMobileMethodUnavailableError(reply.error.code, reply.error.message)
      ? { kind: 'answered', value: null }
      : { kind: 'kept' }
  }
  try {
    const verdict = projectSectionsRead.interpret(reply)
    return verdict.accepted ? { kind: 'answered', value: verdict.value } : { kind: 'kept' }
  } catch {
    return { kind: 'kept' }
  }
}
