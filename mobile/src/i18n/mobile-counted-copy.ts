import type { CountedCopy } from '../../../src/shared/i18n/counted-copy-english'
import type { Translate } from './mobile-i18n'

export type MobileCountedCopyId<Copy> = {
  [Id in keyof Copy]: Copy[Id] extends CountedCopy ? Id : never
}[keyof Copy]

export function hasMobileCountedKey<Id extends string>(
  keys: Record<Id, string>,
  id: string
): id is Id {
  return Object.hasOwn(keys, id)
}

/** Keep the caller's existing interpolation values; some labels have no count to send. */
export function translateMobileCountedCopy(
  t: Translate,
  key: string,
  copy: CountedCopy,
  count: number | undefined,
  values: Parameters<Translate>[2]
): string {
  const form = count === 1 ? 'one' : 'other'
  return t(`${key}_${form}`, copy[form], values)
}
