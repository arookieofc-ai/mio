type AsyncCommand = (...args: never[]) => Promise<unknown>

export function lazyCommandSurface<
  Owner extends Record<Keys[number], AsyncCommand>,
  const Keys extends readonly (keyof Owner)[]
>(
  factory: () => Promise<Owner>,
  keys: Keys,
  options?: { namedFields: boolean }
): Pick<Owner, Keys[number]>
export function lazyCommandSurface(
  factory: () => Promise<Record<string, AsyncCommand>>,
  keys: readonly string[],
  options?: { namedFields: boolean }
): Record<string, AsyncCommand> {
  let promise: Promise<Record<string, AsyncCommand>> | null = null
  const load = (): Promise<Record<string, AsyncCommand>> =>
    (promise ??= factory().catch((error: unknown) => {
      promise = null
      throw error
    }))
  const surface: Record<string, AsyncCommand> = {}
  for (const key of keys) {
    const fn: AsyncCommand = async (...args) => (await load())[key](...args)
    surface[key] = options?.namedFields ? Object.defineProperty(fn, 'name', { value: key }) : fn
  }
  return surface
}
