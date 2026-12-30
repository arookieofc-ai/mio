import { access, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { sharedPromiseSettlementWaiters } from '../../shared/concurrency/promise-settlement-waiters'
import type { SpeechModelState, SpeechModelStatus } from '../../shared/speech/speech-types'
import { SPEECH_MODEL_CATALOG, getCatalogModel } from './model-catalog'
import { downloadSileroVadInBackground, speechModelDownload } from './speech-vad-model'
import { hasCloudSpeechCredentials } from './cloud-transcription-target'
import {
  getSpeechModelCacheDirCandidates,
  speechModelCachePath,
  migrateSpeechModelCacheIfNeeded,
  prepareSpeechModelCacheDir
} from './model-cache-path'
import { SpeechModelDownloadTransport } from './speech-model-download-transport'
import { hasSpeechModelFiles } from './speech-model-files'
import type { OpenSpeechDownloadRequest } from './speech-model-download-response'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { removeModelDownloadStaging } from './speech-model-download-cleanup'
import { swapInSpeechModelDir } from './speech-model-dir-swap'
import { deleteSpeechModelFiles } from './speech-model-files-deletion'
import { readSpeechModelState } from './speech-model-state-read'

async function pathExists(path: string): Promise<boolean> {
  return await access(path).then(
    () => true,
    () => false
  )
}

type DownloadHandle = {
  controller: AbortController
  settled: Promise<void>
}

type ProgressCallback = (modelId: string, progress: number) => void

export class ModelManager extends SpeechModelDownloadTransport {
  private modelsDir: string
  private migrationSourceDir: string | null
  private migrationReady: Promise<void>
  private activeDownloads = new Map<string, DownloadHandle>()
  private deletions = new Map<string, Promise<void>>()
  private modelStates = new Map<string, SpeechModelState>()
  private progressCallbacks = new Set<ProgressCallback>()

  constructor(
    customModelsDir: string | undefined,
    openRequest: OpenSpeechDownloadRequest,
    private readonly hasCloudCredentials = hasCloudSpeechCredentials
  ) {
    super(openRequest)
    const requestedModelsDir =
      customModelsDir || join(getAppEnvironment().getPath('userData'), 'speech-models')
    // Pick the first candidate synchronously; preparation re-checks asynchronously and
    // may fall back to an ASCII shared cache, in which case reads follow it once ready.
    const candidates = getSpeechModelCacheDirCandidates(requestedModelsDir)
    this.modelsDir = candidates[0]!.modelsDir
    this.migrationSourceDir = candidates[0]!.migrationSourceDir
    // Gate reads on asynchronous preparation and migration so copies do not block the UI.
    this.migrationReady = prepareSpeechModelCacheDir(requestedModelsDir).then((prepared) => {
      this.modelsDir = prepared.modelsDir
      this.migrationSourceDir = prepared.migrationSourceDir
      return migrateSpeechModelCacheIfNeeded(prepared.migrationSourceDir, prepared.modelsDir)
    })
  }

  setProgressCallback(cb: ProgressCallback): () => void {
    // Subscriptions let concurrent settings windows receive progress.
    this.progressCallbacks.add(cb)
    return () => {
      this.progressCallbacks.delete(cb)
    }
  }

  getModelsDir(): string {
    return this.modelsDir
  }

  async getModelStates(): Promise<SpeechModelState[]> {
    const states: SpeechModelState[] = []
    for (const manifest of SPEECH_MODEL_CATALOG) {
      const state = await this.getModelState(manifest.id)
      states.push(state)
    }
    return states
  }

  async getModelState(modelId: string): Promise<SpeechModelState> {
    await this.migrationReady
    const cached = this.modelStates.get(modelId)
    if (cached && (cached.status === 'downloading' || cached.status === 'extracting')) {
      return cached
    }
    const state = await readSpeechModelState(
      {
        hasCloudCredentials: (provider) => this.hasCloudCredentials(provider),
        getModelDir: (id) => this.getModelDir(id)
      },
      modelId,
      pathExists
    )
    if (state.status === 'ready') {
      this.modelStates.set(modelId, state)
    }
    return state
  }

  getModelDir(modelId: string): string {
    return speechModelCachePath(this.modelsDir, modelId)
  }

  isModelDownloadBlocked(modelId: string): boolean {
    return (
      this.deletions.has(modelId) ||
      this.activeDownloads.get(modelId)?.controller.signal.aborted === true
    )
  }

  async downloadModel(modelId: string): Promise<void> {
    if (this.isModelDownloadBlocked(modelId)) {
      throw new Error(`Model cleanup in progress: ${modelId}`)
    }
    if (this.activeDownloads.has(modelId)) {
      return
    }

    const manifest = speechModelDownload(modelId)
    if (!manifest) {
      throw new Error(`Unknown model: ${modelId}`)
    }
    if (manifest.provider !== 'local') {
      throw new Error(`Model does not support downloads: ${modelId}`)
    }
    if (!manifest.downloadFiles?.length || !manifest.sizeBytes) {
      throw new Error(`Model download metadata missing: ${modelId}`)
    }

    let staging: { dir: string; archive: string } | undefined
    const abortController = new AbortController()
    const { signal } = abortController
    const settled = Promise.withResolvers<void>()

    const handle: DownloadHandle = { controller: abortController, settled: settled.promise }
    this.activeDownloads.set(modelId, handle)

    try {
      await this.migrationReady
      if (signal.aborted) {
        return
      }
      const modelDir = this.getModelDir(modelId)
      if (
        (await pathExists(modelDir)) &&
        (await hasSpeechModelFiles(manifest.downloadFiles, modelDir))
      ) {
        if (!signal.aborted) {
          this.updateState(modelId, 'ready')
        }
        return
      }
      if (signal.aborted) {
        return
      }

      const stagingDir = `${modelDir}.partial`
      const legacyArchivePath = join(this.modelsDir, `${modelId}.tar.bz2`)
      staging = { dir: stagingDir, archive: legacyArchivePath }
      // Crash leftovers are unverified; resuming could retain corrupt bytes.
      await rm(stagingDir, { recursive: true, force: true })
      try {
        await rm(legacyArchivePath, { force: true })
      } catch {
        // best-effort legacy cleanup
      }
      if (signal.aborted) {
        return
      }
      await mkdir(stagingDir, { recursive: true })
      if (signal.aborted) {
        return
      }

      this.updateState(modelId, 'downloading', 0)
      await this.downloadModelFiles(manifest, stagingDir, modelId, signal)

      if (signal.aborted) {
        return
      }

      await swapInSpeechModelDir(stagingDir, modelDir)
      this.updateState(modelId, 'ready')
      if (getCatalogModel(modelId)?.files?.some((file) => file.endsWith('.gguf'))) {
        downloadSileroVadInBackground(this)
      }
    } catch (err) {
      if (!signal.aborted) {
        console.error('[speech] Model download failed:', modelId, err)
        this.updateState(modelId, 'error', undefined, String(err))
        // Settings awaits real failures; cancellation stays quiet.
        throw err
      }
    } finally {
      if (staging) {
        await removeModelDownloadStaging(staging.dir, staging.archive)
      }
      this.activeDownloads.delete(modelId)
      settled.resolve()
    }
  }

  async cancelDownload(modelId: string, timeoutMs = 5_000): Promise<void> {
    const download = this.activeDownloads.get(modelId)
    if (download) {
      const previous = this.modelStates.get(modelId)
      download.controller.abort()
      // The caller may leave, but the file remains reserved until the writer closes.
      await sharedPromiseSettlementWaiters(download.settled)
        .wait({ timeoutMs })
        .catch(() => {})
      if (previous?.status === 'downloading' && this.modelStates.get(modelId) === previous) {
        this.updateState(modelId, 'not-downloaded')
      }
    }
  }

  deleteModel(modelId: string): Promise<void> {
    const pending = this.deletions.get(modelId)
    if (pending) {
      return pending
    }
    const deletion = deleteSpeechModelFiles(
      {
        migrationReady: this.migrationReady,
        getCacheDirs: () => ({
          modelsDir: this.modelsDir,
          migrationSourceDir: this.migrationSourceDir
        }),
        cancelDownload: (timeoutMs) => this.cancelDownload(modelId, timeoutMs),
        isDownloading: () => this.activeDownloads.has(modelId)
      },
      modelId
    )
      .then(() => {
        this.modelStates.delete(modelId)
      })
      .finally(() => this.deletions.delete(modelId))
    this.deletions.set(modelId, deletion)
    return deletion
  }

  private updateState(
    modelId: string,
    status: SpeechModelStatus,
    progress?: number,
    error?: string
  ): void {
    const previous = this.modelStates.get(modelId)
    // Whole-percent state matches the UI and prevents chunk-level IPC/poll churn.
    const reportedProgress =
      status === 'downloading' && progress !== undefined
        ? Math.round(progress * 100) / 100
        : progress
    if (
      status === 'downloading' &&
      previous?.status === 'downloading' &&
      previous.error === error &&
      previous.progress === reportedProgress
    ) {
      return
    }
    const state: SpeechModelState = { id: modelId, status, progress: reportedProgress, error }
    this.modelStates.set(modelId, state)
    // Repeated non-download states may be a window's only resync signal.
    const progressValue = reportedProgress ?? (status === 'extracting' ? 0.95 : -1)
    for (const callback of this.progressCallbacks) {
      callback(modelId, progressValue)
    }
  }

  protected reportDownloadProgress(modelId: string, progress: number): void {
    this.updateState(modelId, 'downloading', progress)
  }
}
