import type * as Monaco from 'monaco-editor'
import {
  restOfLineWithinEmbedBudget,
  tagCloseWithinEmbedBudget
} from './monarch-embed-entry-budget'

type Rules = Monaco.languages.IMonarchLanguage['tokenizer']

export function createComponentExpressionRules(
  name: string,
  close: RegExp,
  token: string,
  returnState: string
): Rules {
  return {
    [`${name}Enter`]: [
      [close, { token, switchTo: returnState }],
      [
        restOfLineWithinEmbedBudget,
        { token: '@rematch', switchTo: `@${name}`, nextEmbedded: 'typescript' }
      ],
      [/(?=.)/, { token: '@rematch', switchTo: `@${name}Plain` }]
    ],
    [name]: [[close, { token, switchTo: returnState, nextEmbedded: '@pop' }]],
    [`${name}Plain`]: [
      [close, { token, switchTo: returnState }],
      [/[^}]+/, ''],
      [/./, '']
    ]
  }
}

export function createComponentBlockRules(returnState: '@pop' | '@markupReenter'): Rules {
  const exit = returnState === '@pop' ? { next: returnState } : { switchTo: returnState }

  function block(tag: 'script' | 'style', languages: [string, string][]): Rules {
    const openState = `@${tag}Open`
    const closeTag = new RegExp(`<\\/${tag}\\s*>`)
    const languageRules: Monaco.languages.IMonarchLanguageRule[] = languages.flatMap(
      ([pattern, language]) =>
        [`"${pattern}"`, `'${pattern}'`, `${pattern}(?=\\s|\\/|>|$)`].map(
          (source): Monaco.languages.IMonarchLanguageRule => [
            new RegExp(source),
            { token: 'attribute.value', switchTo: `${openState}.${language}` }
          ]
        )
    )
    return {
      [`${tag}Open`]: [
        returnState === '@pop' ? [/\/>/, 'tag', '@pop'] : [/\/>/, { token: 'tag', ...exit }],
        [
          tagCloseWithinEmbedBudget,
          { token: 'tag', switchTo: `@${tag}Body.$S2`, nextEmbedded: '$S2' }
        ],
        [/>/, { token: 'tag', switchTo: `@${tag}BodyPlain.$S2` }],
        [/lang(?=\s*=)/, { token: 'attribute.name', switchTo: `@${tag}LangBeforeEquals.$S2` }],
        { include: '@tagAttributes' }
      ],
      [`${tag}LangBeforeEquals`]: [
        [/=/, { token: 'delimiter', switchTo: `@${tag}LangValue.$S2` }],
        [/\s+/, 'white'],
        [/(?=.)/, { token: '', switchTo: `${openState}.$S2` }]
      ],
      [`${tag}LangValue`]: [
        ...languageRules,
        [/[^\s/>]+/, { token: 'attribute.value', switchTo: `${openState}.$S2` }],
        [/"[^"]*"/, { token: 'attribute.value', switchTo: `${openState}.$S2` }],
        [/'[^']*'/, { token: 'attribute.value', switchTo: `${openState}.$S2` }],
        [/\s+/, 'white']
      ],
      [`${tag}Body`]: [[closeTag, { token: 'tag', ...exit, nextEmbedded: '@pop' }]],
      [`${tag}BodyPlain`]: [
        [closeTag, { token: 'tag', ...exit }],
        [
          restOfLineWithinEmbedBudget,
          { token: '@rematch', switchTo: `@${tag}Body.$S2`, nextEmbedded: '$S2' }
        ],
        [/[^<]+/, ''],
        [/./, '']
      ]
    }
  }

  return {
    ...block('script', [
      ['(?:js|javascript)', 'javascript'],
      ['(?:ts|typescript)', 'typescript']
    ]),
    ...block('style', [
      ['scss', 'scss'],
      ['sass', 'scss'],
      ['less', 'less'],
      ['css', 'css']
    ]),
    tagAttributes: [
      [/[^\s/>=]+/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/"[^"]*"/, 'attribute.value'],
      [/'[^']*'/, 'attribute.value'],
      [/\s+/, 'white']
    ]
  }
}

export function createComponentBrackets(): Monaco.languages.IMonarchLanguageBracket[] {
  return [
    { open: '{', close: '}', token: 'delimiter.curly' },
    { open: '[', close: ']', token: 'delimiter.square' },
    { open: '(', close: ')', token: 'delimiter.parenthesis' },
    { open: '<', close: '>', token: 'delimiter.angle' }
  ]
}

export function createComponentLanguageConfiguration(): Monaco.languages.LanguageConfiguration {
  return {
    comments: { blockComment: ['<!--', '-->'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
      ['<', '>']
    ],
    autoClosingPairs: createComponentDelimiterPairs(),
    surroundingPairs: createComponentDelimiterPairs()
  }
}

function createComponentDelimiterPairs() {
  return [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
    { open: '`', close: '`' },
    { open: '<', close: '>' }
  ]
}
