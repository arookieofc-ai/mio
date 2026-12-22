export type TargetAccount = {
  readonly accountId: string | null
  readonly current: () => boolean
}

export function validAccountId(id: unknown): id is string | null {
  return (
    id === null ||
    (typeof id === 'string' && id.trim() !== '' && id.length <= 200 && !id.includes('\0'))
  )
}
