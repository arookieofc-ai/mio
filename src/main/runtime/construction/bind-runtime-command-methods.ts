type BoundMethod = (...args: never[]) => unknown

export function bindCommandMethods<
  Owner extends Record<Keys[number], BoundMethod>,
  const Keys extends readonly (keyof Owner)[]
>(owner: Owner, keys: Keys): Pick<Owner, Keys[number]>
export function bindCommandMethods(
  owner: Record<string, BoundMethod>,
  keys: readonly string[]
): Record<string, BoundMethod> {
  const bound: Record<string, BoundMethod> = {}
  for (const key of keys) {
    bound[key] = owner[key].bind(owner)
  }
  return bound
}
