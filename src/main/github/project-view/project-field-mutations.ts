import { projectGhExecOptions } from './project-host-execution'
import { runGraphql, type GraphqlVars } from './project-graphql'
import type { GitHubProjectFieldMutationValue } from '../../../shared/github/projects/project-types'
import type { GitHubProjectMutationResult } from '../../../shared/github/projects/project-result-types'
import type {
  ClearProjectItemFieldArgs,
  UpdateProjectItemFieldArgs
} from '../../../shared/github/projects/project-request-types'

function fieldMutation(
  value: GitHubProjectFieldMutationValue
): { field: string; type: string; value: string | number } | undefined {
  switch (value.kind) {
    case 'single-select':
      return { field: 'singleSelectOptionId', type: 'String!', value: value.optionId }
    case 'iteration':
      return { field: 'iterationId', type: 'String!', value: value.iterationId }
    case 'text':
      return { field: 'text', type: 'String!', value: value.text }
    case 'number':
      return { field: 'number', type: 'Float!', value: value.number }
    case 'date':
      return { field: 'date', type: 'Date!', value: value.date }
  }
  return undefined
}

export async function updateProjectItemFieldValue(
  args: UpdateProjectItemFieldArgs
): Promise<GitHubProjectMutationResult> {
  if (!args.projectId || !args.itemId || !args.fieldId) {
    return {
      ok: false,
      error: { type: 'validation_error', message: 'Missing ids.', reason: 'missing_ids' }
    }
  }
  const mutation = fieldMutation(args.value)
  if (!mutation) {
    const message = `Unknown project field mutation kind: ${args.value.kind}`
    return { ok: false, error: { type: 'validation_error', message } }
  }
  const query = `
    mutation($projectId:ID!, $itemId:ID!, $fieldId:ID!, $value:${mutation.type}) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $projectId
        itemId: $itemId
        fieldId: $fieldId
        value: { ${mutation.field}: $value }
      }) { projectV2Item { id } }
    }
  `
  const vars: GraphqlVars = {
    projectId: args.projectId,
    itemId: args.itemId,
    fieldId: args.fieldId,
    value: mutation.value
  }
  const result = await runGraphql<unknown>(query, vars, projectGhExecOptions(args.host))
  return result.ok ? { ok: true } : { ok: false, error: result.error }
}

export async function clearProjectItemFieldValue(
  args: ClearProjectItemFieldArgs
): Promise<GitHubProjectMutationResult> {
  if (!args.projectId || !args.itemId || !args.fieldId) {
    return {
      ok: false,
      error: { type: 'validation_error', message: 'Missing ids.', reason: 'missing_ids' }
    }
  }
  const result = await runGraphql<unknown>(
    `mutation($projectId:ID!, $itemId:ID!, $fieldId:ID!) {
       clearProjectV2ItemFieldValue(input: {
         projectId: $projectId itemId: $itemId fieldId: $fieldId
       }) { projectV2Item { id } }
     }`,
    { projectId: args.projectId, itemId: args.itemId, fieldId: args.fieldId },
    projectGhExecOptions(args.host)
  )
  return result.ok ? { ok: true } : { ok: false, error: result.error }
}
