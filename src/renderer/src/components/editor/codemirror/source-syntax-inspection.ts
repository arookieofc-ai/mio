import { language, type syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

export type SourceSyntaxNode = ReturnType<typeof syntaxTree>['topNode']

const sourceLanguages = ['javascript', 'python', 'go', 'rust', 'java', 'cpp'] as const
export type SourceSyntaxLanguage = (typeof sourceLanguages)[number]

export const declarationNodes = {
  javascript:
    /^(FunctionDeclaration|ClassDeclaration|InterfaceDeclaration|TypeAliasDeclaration|EnumDeclaration|VariableDeclaration)$/,
  python: /^(FunctionDefinition|ClassDefinition|AssignStatement)$/,
  go: /^(FunctionDecl|TypeDecl|VarDecl|ConstDecl)$/,
  rust: /^(FunctionItem|StructItem|EnumItem|UnionItem|TypeItem|ConstItem|StaticItem)$/,
  java: /^(ClassDeclaration|InterfaceDeclaration|EnumDeclaration|RecordDeclaration)$/,
  cpp: /^(FunctionDefinition|Declaration|ClassSpecifier|StructSpecifier|EnumSpecifier)$/
} as const

export function sourceSyntaxLanguage(state: EditorState): SourceSyntaxLanguage | null {
  const name = state.facet(language)?.name
  if (name === 'typescript' || name === 'jsx' || name === 'tsx') {
    return 'javascript'
  }
  return sourceLanguages.find((candidate) => candidate === name) ?? null
}

const whitespaceSensitive = /(?:String|TextBlock|JSXText|TemplateLiteral)/

// The Go grammar can report a zero-width error between valid statements separated by a newline.
export function isAutomaticGoSemicolon(state: EditorState, node: SourceSyntaxNode, lang: string) {
  const previous = node.prevSibling
  return (
    lang === 'go' &&
    node.type.isError &&
    node.from === node.to &&
    previous &&
    state.doc.lineAt(previous.from).number < state.doc.lineAt(node.from).number
  )
}

export function inspectSourceSyntax(
  state: EditorState,
  target: SourceSyntaxNode,
  literalLines?: Set<number>,
  lang?: string
): boolean {
  let valid = true
  target.cursor().iterate((node): boolean | void => {
    if (node.type.isError) {
      valid &&= lang === 'go' && Boolean(isAutomaticGoSemicolon(state, node.node, lang))
      return false
    }
    if (literalLines && whitespaceSensitive.test(node.name)) {
      for (let line = state.doc.lineAt(node.from).number + 1; line <= state.doc.lines; line++) {
        const { from } = state.doc.line(line)
        if (from >= node.to) {
          break
        }
        literalLines.add(from)
      }
    }
    return undefined
  })
  return valid
}
