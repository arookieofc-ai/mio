import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { sharedPromiseSettlementWaiters } from '../../shared/concurrency/promise-settlement-waiters'
import { speechModelCachePath, type SpeechModelCacheDir } from './model-cache-path'
import { getCatalogModel, isLocalSpeechModel } from './model-catalog'
import { previousSpeechModelDir } from './speech-model-dir-swap'

type SpeechModelFilesDeletionHost = {
  migrationReady: Promise<void>
  getCacheDirs(): SpeechModelCacheDir
  cancelDownload(timeoutMs: number): Promise<void>
  isDownloading(): boolean
}

export async function deleteSpeechModelFiles(
  host: SpeechModelFilesDeletionHost,
  modelId: string
): Promise<void> {
  const manifest = getCatalogModel(modelId)
  if (!manifest) {
    throw new Error(`Unknown model: ${modelId}`)
  }
  if (!isLocalSpeechModel(manifest)) {
    throw new Error(`Model does not support deletion: ${modelId}`)
  }
  // Reserve half the mobile request budget for file removal after the transfer closes.
  const timeoutMs = 15_000
  const deadline = performance.now() + timeoutMs
  await sharedPromiseSettlementWaiters(host.migrationReady).wait({
    timeoutMs,
    createTimeoutError: () => new Error('voice_model_in_use')
  })
  await host.cancelDownload(Math.max(1, deadline - performance.now()))
  if (host.isDownloading() || performance.now() >= deadline) {
    throw new Error('voice_model_in_use')
  }
  const { modelsDir, migrationSourceDir } = host.getCacheDirs()
  // Clear the migration source so the next launch cannot restore a deleted model.
  for (const root of [modelsDir, migrationSourceDir]) {
    if (!root) {
      continue
    }
    const modelDir = speechModelCachePath(root, modelId)
    for (const path of [modelDir, `${modelDir}.partial`, previousSpeechModelDir(modelDir)]) {
      await rm(path, { recursive: true, force: true, maxRetries: 2 })
    }
  }
  await rm(join(modelsDir, `${modelId}.tar.bz2`), { force: true })
}
