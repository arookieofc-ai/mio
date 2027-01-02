import type * as Monaco from 'monaco-editor'
import type {
  createTextMateTokensProvider as createTextMateTokensProviderType,
  TextMateGrammarLoader
} from './textmate-token-provider'

type MonacoModule = Pick<typeof Monaco, 'languages'>
type TextMateTokensProvider = Monaco.languages.TokensProvider
type TextMateTokenProviderModule = {
  createTextMateTokensProvider: typeof createTextMateTokensProviderType
}

export type TextMateLanguageRegistration = {
  language: Monaco.languages.ILanguageExtensionPoint
  configuration?: Monaco.languages.LanguageConfiguration
  loadGrammar: TextMateGrammarLoader
  mapTokenScopes?: (scopes: readonly string[]) => string
  loadProviderModule?: () => Promise<TextMateTokenProviderModule>
}

export function languagePairs(
  quotes: string[],
  mode: 'surround' | 'codeOnly'
): Monaco.languages.LanguageConfiguration {
  const brackets: Monaco.languages.CharacterPair[] = [
    ['{', '}'],
    ['[', ']'],
    ['(', ')']
  ]
  const pairs = brackets.map(([open, close]) => ({ open, close }))
  const quotePairs = quotes.map((quote) => ({ open: quote, close: quote }))
  if (mode === 'codeOnly') {
    return {
      brackets,
      autoClosingPairs: [
        ...pairs,
        ...quotePairs.map((pair) => ({ ...pair, notIn: ['string', 'comment'] }))
      ]
    }
  }
  const autoClosingPairs = [...pairs, ...quotePairs]
  return {
    brackets,
    autoClosingPairs,
    surroundingPairs: autoClosingPairs.map((pair) => ({ ...pair }))
  }
}

function loadDefaultProviderModule(): Promise<TextMateTokenProviderModule> {
  return import('./textmate-token-provider')
}

export function registerTextMateLanguage(
  monaco: MonacoModule,
  registration: TextMateLanguageRegistration
): void {
  const languageAlreadyRegistered = monaco.languages
    .getLanguages()
    .some((language) => language.id === registration.language.id)
  if (languageAlreadyRegistered) {
    return
  }

  monaco.languages.register(registration.language)
  if (registration.configuration) {
    monaco.languages.setLanguageConfiguration(registration.language.id, registration.configuration)
  }

  let tokensProviderPromise: Promise<TextMateTokensProvider> | undefined
  monaco.languages.registerTokensProviderFactory(registration.language.id, {
    create: () => {
      // Basic tokenization never fires rich-feature onLanguage; load read-only Nim through basic language features.
      tokensProviderPromise ??= (
        registration.loadProviderModule ?? loadDefaultProviderModule
      )().then(({ createTextMateTokensProvider }) =>
        createTextMateTokensProvider({
          loadGrammar: registration.loadGrammar,
          ...(registration.mapTokenScopes ? { mapTokenScopes: registration.mapTokenScopes } : {})
        })
      )
      return tokensProviderPromise
    }
  })
}
