import { useAppStore } from '@/store/index'
import { selectedLanguageServerId } from '../../../../shared/editor/language-server-selection'

export function configuredLanguageServerId(
  language: string,
  filePath?: string
): string | undefined {
  return selectedLanguageServerId(
    useAppStore.getState().settings?.editorLanguageServerSelections,
    language,
    filePath
  )
}
