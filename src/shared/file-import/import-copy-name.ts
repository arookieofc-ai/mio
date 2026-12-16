import { insertBoundedFilenameSuffix } from '../file-names/bounded-filename-suffix'

/** The nth copy's name: name copy.ext, then name copy 2.ext. Dotfiles retain their whole stem. */
export function copyNameCandidate(originalName: string, copy: number): string {
  const dotIndex = originalName.lastIndexOf('.')
  const suffix = copy <= 1 ? ' copy' : ` copy ${copy}`
  return insertBoundedFilenameSuffix(
    originalName,
    dotIndex > 0 ? dotIndex : originalName.length,
    suffix
  )
}

function checkedCopyName(originalName: string, counter: number): string {
  if (counter >= 10000) {
    throw new Error(
      `Could not generate a unique name for '${originalName}' after ${counter} attempts`
    )
  }
  return counter === 0 ? originalName : copyNameCandidate(originalName, counter)
}

/** Choose the first free sibling: name.ext, name copy.ext, name copy 2.ext. */
export async function deconflictCopyName(
  originalName: string,
  isTaken: (name: string) => Promise<boolean>
): Promise<string> {
  let counter = 0
  let name = originalName
  while (await isTaken(name)) {
    name = checkedCopyName(originalName, ++counter)
  }
  return name
}

export function createCopyNameReservations(nameKey: (name: string) => string) {
  const taken = new Set<string>()
  const nextCopy = new Map<string, number>()
  return {
    add(name: string) {
      taken.add(nameKey(name))
    },
    reserve(originalName: string): string {
      let counter = nextCopy.get(originalName) ?? 0
      let name = checkedCopyName(originalName, counter)
      let key = nameKey(name)
      while (taken.has(key)) {
        name = checkedCopyName(originalName, ++counter)
        key = nameKey(name)
      }
      taken.add(key)
      nextCopy.set(originalName, counter + 1)
      return name
    }
  }
}
