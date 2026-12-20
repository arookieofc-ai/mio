// Node can leave the outer error message empty when every address fails.
export function withMultiAddressConnectDetail(err: Error): Error {
  if (!(err instanceof AggregateError) || err.message) {
    return err
  }
  const attempts = err.errors.filter(
    (inner): inner is Error => inner instanceof Error && !!inner.message
  )
  if (attempts.length === 0) {
    return err
  }
  const detail = new Error(attempts.map((attempt) => attempt.message).join('; '), { cause: err })
  const code = 'code' in err ? err.code : undefined
  const level = 'level' in err ? err.level : undefined
  return Object.assign(detail, {
    ...(code !== undefined ? { code } : {}),
    ...(level !== undefined ? { level } : {})
  })
}
