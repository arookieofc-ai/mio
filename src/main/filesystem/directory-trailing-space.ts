import { stat } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'

export async function withoutStrayTrailingSpace(directory: string): Promise<string> {
  const trimmed = directory.trimEnd()
  if (trimmed === directory || process.platform === 'win32') {
    return trimmed
  }
  try {
    return (await stat(directory)).isDirectory() ? directory : trimmed
  } catch (error) {
    // An unreadable folder still has that name: never fall back to its sibling.
    return isDefinitiveAbsence(error) ? trimmed : directory
  }
}
