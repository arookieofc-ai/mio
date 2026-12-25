export type OpenIdeaProjectOwner = {
  root: string
  caller: string
  worktreeId: string
  inheritTrust: boolean
}

export function openIdeaProjectKey(owner: OpenIdeaProjectOwner): string {
  return JSON.stringify([owner.root, owner.caller, owner.worktreeId, owner.inheritTrust])
}

export function sameOpenIdeaProjectOwner(
  a: OpenIdeaProjectOwner,
  b: OpenIdeaProjectOwner
): boolean {
  return openIdeaProjectKey(a) === openIdeaProjectKey(b)
}
