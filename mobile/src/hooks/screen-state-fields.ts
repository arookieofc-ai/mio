import type { Dispatch, SetStateAction } from 'react'

type StatePairs<Values> = {
  [Key in keyof Values]: readonly [Values[Key], Dispatch<SetStateAction<Values[Key]>>]
}

type StateSetters<Values> = {
  [Key in keyof Values as `set${Capitalize<Key & string>}`]: Dispatch<SetStateAction<Values[Key]>>
}

/** Expose each hook's value and original setter on the flat screen model. */
export function screenStateFields<Values extends Record<string, unknown>>(
  pairs: StatePairs<Values>
): Values & StateSetters<Values>
export function screenStateFields(pairs: Record<string, readonly [unknown, unknown]>) {
  const fields: Record<string, unknown> = {}
  for (const [key, [value, setValue]] of Object.entries(pairs)) {
    fields[key] = value
    fields[`set${key.charAt(0).toUpperCase()}${key.slice(1)}`] = setValue
  }
  return fields
}
