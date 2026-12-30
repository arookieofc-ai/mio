import type { WorkspaceReferenceSearchHandle } from './workspace-reference-search'
import { translate } from '@/i18n/i18n'
import { invokeNative, isTauriNativeHost } from '@/web/tauri-native-host'
import {
  dedupeCodeLocations,
  executeLspPrepareRename,
  executeCodeNavigation,
  isSelfDeclarationTarget,
  type CodeChooserState,
  type CodeNavActionParams,
  type CodeOutlineState,
  type CodeRenameRequest,
  type CodeStatusHint
} from './code-intelligence-actions'
import type { CodeGotoKind, SourcePosition, CodeOutlineResult } from './code-intelligence-types'
import type { CodeNavigationHistory } from './code-navigation-history'
import { configuredLanguageServerId } from './language-server-selection'

type StoreCallbacks = {
  history: CodeNavigationHistory
  jumpToLocation: (target: SourcePosition, origin?: SourcePosition & { column: number }) => void
  showStatusHint: (hint: CodeStatusHint) => void
  setChooser: (chooser: CodeChooserState | null) => void
  beginReferenceSearch: (params: CodeNavActionParams) => WorkspaceReferenceSearchHandle | null
  setOutline: (outline: CodeOutlineState | null) => void
  setRenameRequest: (req: CodeRenameRequest | null) => void
}

export async function runCodeGotoFlow(
  params: CodeNavActionParams & { kind: CodeGotoKind },
  cb: StoreCallbacks
): Promise<void> {
  try {
    const result = await executeCodeNavigation(params, params.kind)
    if (!result) {
      return
    }
    if (result.incomplete) {
      cb.showStatusHint({
        text: translate(
          'ideLibrarySource.partialNavigation',
          'Some navigation results are unavailable.'
        ),
        tone: 'info'
      })
    }
    const locations = dedupeCodeLocations(result.locations)
    if (locations.length === 0) {
      const label = params.word || 'symbol'
      const msg =
        params.kind === 'implementation'
          ? `No implementations found for '${label}'`
          : params.kind === 'typeDefinition'
            ? `No type definition found for '${label}'`
            : `No declaration found for '${label}'`
      cb.showStatusHint({ text: msg, tone: 'warning', language: params.language })
      return
    }
    if (
      params.kind === 'definition' &&
      locations.length === 1 &&
      isSelfDeclarationTarget(locations[0], params.filePath, params.line, params.column)
    ) {
      await runFindReferencesFlow(params, cb)
      return
    }
    if (locations.length === 1) {
      cb.jumpToLocation(locations[0], {
        workspace: params.navigation?.workspace,
        filePath: params.filePath,
        line: params.line,
        column: params.column
      })
      return
    }
    const kindTitle =
      params.kind === 'implementation'
        ? translate('auto.store.codeIntelligence.implementationsTitle', 'Implementations')
        : params.kind === 'typeDefinition'
          ? translate('auto.store.codeIntelligence.typeDefinitionsTitle', 'Type Definitions')
          : translate('auto.store.codeIntelligence.declarationsTitle', 'Declarations')
    cb.history.update(
      {
        filePath: params.filePath,
        line: params.line,
        column: params.column,
        workspace: params.navigation?.workspace
      },
      false
    )
    cb.setChooser({
      viewId: params.navigation?.viewId,
      title: translate(
        'auto.store.codeIntelligence.chooserTitle',
        '{{kind}} of {{symbol}} ({{count}})',
        {
          kind: kindTitle,
          symbol: params.word || 'symbol',
          count: locations.length
        }
      ),
      symbol: params.word,
      items: locations,
      source: result.source,
      anchor: params.anchor
    })
  } catch (err) {
    cb.showStatusHint({
      text: err instanceof Error ? err.message : String(err),
      tone: 'warning'
    })
  }
}

export async function runFindReferencesFlow(
  params: CodeNavActionParams,
  cb: StoreCallbacks
): Promise<void> {
  const search = cb.beginReferenceSearch(params)
  try {
    const result = await executeCodeNavigation(params, 'references')
    if (search) {
      search.complete(result)
      return
    }
    if (!result) {
      cb.showStatusHint({
        text: translate(
          'ideReferences.noLanguageServer',
          'Find References needs a language server for this workspace. Install or configure one, then retry.'
        ),
        tone: 'warning',
        language: params.language
      })
      return
    }
    if (result.incomplete) {
      cb.showStatusHint({ text: 'Showing available results within this workspace', tone: 'info' })
    }
    const items = dedupeCodeLocations(result.locations)
    if (items.length === 0) {
      cb.showStatusHint({
        text: `No usages found for '${params.word || 'symbol'}'`,
        tone: 'info'
      })
      return
    }
    cb.history.update(
      {
        filePath: params.filePath,
        line: params.line,
        column: params.column,
        workspace: params.navigation?.workspace
      },
      false
    )
    cb.setChooser({
      viewId: params.navigation?.viewId,
      title: translate(
        'auto.store.codeIntelligence.usagesTitle',
        'Usages of {{symbol}} ({{count}})',
        {
          symbol: params.word || 'symbol',
          count: items.length
        }
      ),
      symbol: params.word,
      items,
      source: result.source,
      anchor: params.anchor
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (search) {
      search.fail(message)
    } else {
      cb.showStatusHint({ text: message, tone: 'warning' })
    }
  }
}

export async function runOpenOutlineFlow(
  params: Pick<
    CodeNavActionParams,
    'filePath' | 'workspaceRoot' | 'language' | 'text' | 'navigation'
  >,
  cb: StoreCallbacks
): Promise<void> {
  try {
    const hosted = params.navigation ? await params.navigation.outline() : 'legacy'
    if (
      hosted === null ||
      (hosted === 'legacy' && (!isTauriNativeHost() || params.navigation?.local === false))
    ) {
      return
    }
    const result =
      hosted === 'legacy'
        ? await invokeNative<CodeOutlineResult>('mio_lsp_document_symbols', {
            filePath: params.filePath,
            workspaceRoot: params.workspaceRoot,
            language: params.language,
            serverId: configuredLanguageServerId(params.language, params.filePath),
            text: params.text
          })
        : hosted
    cb.setOutline({
      workspace: params.navigation?.workspace,
      viewId: params.navigation?.viewId,
      filePath: params.filePath,
      language: params.language,
      symbols: result.symbols,
      source: result.source
    })
  } catch (err) {
    cb.showStatusHint({
      text: err instanceof Error ? err.message : String(err),
      tone: 'warning'
    })
  }
}

export async function runBeginRenameFlow(
  params: CodeNavActionParams,
  cb: StoreCallbacks
): Promise<void> {
  try {
    const target = params.navigation
      ? await params.navigation.rename(params.line, params.column)
      : 'legacy'
    if (target !== 'legacy') {
      if (!target) {
        cb.showStatusHint({ text: 'Cannot rename symbol at cursor', tone: 'warning' })
        return
      }
      cb.setRenameRequest({
        ...params,
        target,
        viewId: params.navigation?.viewId,
        currentName: target.name,
        lspAvailable: true
      })
      return
    }
    if (!isTauriNativeHost() || params.navigation?.local === false) {
      return
    }
    const prep = await executeLspPrepareRename(params)
    if (!prep || !prep.canRename) {
      cb.showStatusHint({ text: 'Cannot rename symbol at cursor', tone: 'warning' })
      return
    }
    cb.setRenameRequest({
      worktreeId: params.navigation?.workspace?.worktreeId,
      viewId: params.navigation?.viewId,
      filePath: params.filePath,
      workspaceRoot: params.workspaceRoot,
      language: params.language,
      text: params.text,
      line: prep.line,
      column: prep.column,
      currentName: prep.placeholder || params.word,
      lspAvailable: prep.lspAvailable,
      anchor: params.anchor
    })
  } catch (err) {
    cb.showStatusHint({
      text: err instanceof Error ? err.message : String(err),
      tone: 'warning'
    })
  }
}
