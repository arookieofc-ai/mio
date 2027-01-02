import {
  KEYBINDING_REASON_COPY,
  keybindingFileDiagnostic
} from '../../../../../shared/keybindings/keybinding-diagnostic-copy'
import type {
  KeybindingActionId,
  KeybindingFileDiagnostic,
  KeybindingFileSnapshot
} from '../../../../../shared/keybindings/types'
import { invokeNative } from '../../tauri-native-host'
import { isJsonObject, type WebKeybindingDocument } from './web-keybinding-normalization'

type TauriKeybindingsFileRead = {
  path: string
  text: string | null
}

type BuildSnapshotFromRaw = (options: {
  path: string
  exists: boolean
  rawKeybindings: unknown
  rawPlatforms: unknown
  initialDiagnostics?: KeybindingFileDiagnostic[]
}) => KeybindingFileSnapshot

type BuildUpdatedDocument = (
  currentSnapshot: KeybindingFileSnapshot,
  actionId: KeybindingActionId,
  bindings: string[] | null
) => WebKeybindingDocument

function parseTauriKeybindingsFileText(text: string | null): {
  rawKeybindings: unknown
  rawPlatforms: unknown
  diagnostics: KeybindingFileDiagnostic[]
} {
  if (text === null || text.trim() === '') {
    return { rawKeybindings: {}, rawPlatforms: {}, diagnostics: [] }
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (!isJsonObject(parsed)) {
      return {
        rawKeybindings: {},
        rawPlatforms: {},
        diagnostics: [
          keybindingFileDiagnostic(
            { severity: 'error' },
            'readFailed',
            { reason: KEYBINDING_REASON_COPY.fileNotObject },
            'fileNotObject'
          )
        ]
      }
    }
    return {
      rawKeybindings: parsed.keybindings,
      rawPlatforms: parsed.platforms,
      diagnostics: []
    }
  } catch (error) {
    return {
      rawKeybindings: {},
      rawPlatforms: {},
      diagnostics: [
        keybindingFileDiagnostic({ severity: 'error' }, 'readFailed', {
          reason: error instanceof Error ? error.message : String(error)
        })
      ]
    }
  }
}

function formatKeybindingDocumentJson(document: WebKeybindingDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`
}

export async function readTauriKeybindingSnapshot(
  buildSnapshot: BuildSnapshotFromRaw
): Promise<KeybindingFileSnapshot> {
  const result = await invokeNative<TauriKeybindingsFileRead>('mio_read_keybindings_file')
  const { rawKeybindings, rawPlatforms, diagnostics } = parseTauriKeybindingsFileText(result.text)
  return buildSnapshot({
    path: result.path,
    exists: result.text !== null,
    rawKeybindings,
    rawPlatforms,
    initialDiagnostics: diagnostics
  })
}

export async function ensureTauriKeybindingFile(
  buildSnapshot: BuildSnapshotFromRaw,
  createEmptyDocument: () => WebKeybindingDocument
): Promise<KeybindingFileSnapshot> {
  const result = await invokeNative<TauriKeybindingsFileRead>('mio_read_keybindings_file')
  if (result.text !== null) {
    const { rawKeybindings, rawPlatforms, diagnostics } = parseTauriKeybindingsFileText(result.text)
    return buildSnapshot({
      path: result.path,
      exists: true,
      rawKeybindings,
      rawPlatforms,
      initialDiagnostics: diagnostics
    })
  }
  const emptyDoc = createEmptyDocument()
  const written = await invokeNative<TauriKeybindingsFileRead>('mio_write_keybindings_file', {
    text: formatKeybindingDocumentJson(emptyDoc)
  })
  return buildSnapshot({
    path: written.path,
    exists: true,
    rawKeybindings: emptyDoc.keybindings,
    rawPlatforms: emptyDoc.platforms
  })
}

export async function writeTauriKeybindingAction(
  actionId: KeybindingActionId,
  bindings: string[] | null,
  deps: {
    buildSnapshot: BuildSnapshotFromRaw
    buildUpdatedDocument: BuildUpdatedDocument
    notifyListeners: (snapshot: KeybindingFileSnapshot) => void
  }
): Promise<KeybindingFileSnapshot> {
  const currentSnapshot = await readTauriKeybindingSnapshot(deps.buildSnapshot)
  const nextDocument = deps.buildUpdatedDocument(currentSnapshot, actionId, bindings)
  const written = await invokeNative<TauriKeybindingsFileRead>('mio_write_keybindings_file', {
    text: formatKeybindingDocumentJson(nextDocument)
  })
  const snapshot = deps.buildSnapshot({
    path: written.path,
    exists: true,
    rawKeybindings: nextDocument.keybindings,
    rawPlatforms: nextDocument.platforms
  })
  deps.notifyListeners(snapshot)
  return snapshot
}
