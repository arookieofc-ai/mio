import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { bestEffortFsyncDirectorySync } from '../../shared/secure-storage/secure-file'
import { getMioProfileDirectory } from '../mio-profiles/profile-storage-paths'

function intentDirectory(profileId: string, userDataPath: string): string {
  return join(getMioProfileDirectory(profileId, userDataPath), 'artifact-create-intents')
}

export function clearArtifactCreateIntents(profileId: string, userDataPath: string): void {
  const directory = intentDirectory(profileId, userDataPath)
  let names: string[]
  try {
    names = readdirSync(directory)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return
    }
    throw error
  }
  for (const name of names) {
    if (name.endsWith('.json') || name.endsWith('.tmp')) {
      rmSync(join(directory, name), { force: true })
    }
  }
  bestEffortFsyncDirectorySync(directory)
}
