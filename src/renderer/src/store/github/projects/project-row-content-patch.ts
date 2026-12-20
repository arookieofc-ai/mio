import type { GitHubProjectRow } from '../../../../../shared/github/projects/project-types'
import { getGitHubLabelColor } from '../../../../../shared/github/work-items/label-colors'
import type { ProjectRowContentPatch } from './project-row-content'

export function patchGitHubProjectRowContent(
  previousRow: GitHubProjectRow,
  patch: ProjectRowContentPatch
): GitHubProjectRow {
  const nextContent = { ...previousRow.content }
  if (patch.title !== undefined) {
    nextContent.title = patch.title
  }
  if (patch.body !== undefined) {
    nextContent.body = patch.body
  }
  if (patch.state !== undefined) {
    nextContent.state = patch.state.toUpperCase()
  }
  if (patch.labels !== undefined) {
    const existingByName = new Map(previousRow.content.labels.map((l) => [l.name, l]))
    nextContent.labels = patch.labels.map((name) => {
      const color = getGitHubLabelColor(patch.labelColors, name)
      const existing = existingByName.get(name)
      if (!existing) {
        return { name, color: color ?? '808080' }
      }
      return color && existing.color !== color ? { ...existing, color } : existing
    })
  }
  if (patch.assignees !== undefined) {
    const existingByLogin = new Map(previousRow.content.assignees.map((u) => [u.login, u]))
    nextContent.assignees = patch.assignees.map(
      (login) => existingByLogin.get(login) ?? { login, name: null, avatarUrl: null }
    )
  }
  return { ...previousRow, content: nextContent }
}
