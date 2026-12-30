import { language as editorLanguage, syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import type { EditorState, Text } from '@codemirror/state'
import type { CodeDocumentSymbol } from '@/store/code-intelligence/code-intelligence-types'
import type { EditorOutlineSymbol } from './editor-outline-symbols'
import { posToLineCol } from './openidea-text-position'
import {
  declarationNodes,
  isAutomaticGoSemicolon,
  sourceSyntaxLanguage,
  type SourceSyntaxLanguage,
  type SourceSyntaxNode
} from './source-syntax-inspection'
import { LARGE_FILE_HIGHLIGHT_LIMIT } from './codemirror-languages'

type LocalSourceIndex = {
  language: SourceSyntaxLanguage
  roots: EditorOutlineSymbol[]
  errors: { from: number; to: number }[]
}

const parsed = new WeakMap<ReturnType<typeof syntaxTree>, LocalSourceIndex>()
const identifier =
  /^(VariableDefinition|TypeDefinition|PropertyDefinition|VariableName|Definition|DefName|FieldName|BoundIdentifier|Identifier|FieldIdentifier|TypeIdentifier)$/
const method = /^(MethodDeclaration|MethodDecl|ConstructorDeclaration)$/

function isParserRecovery(state: EditorState, node: SourceSyntaxNode, lang: SourceSyntaxLanguage) {
  if (lang !== 'javascript') {
    return isAutomaticGoSemicolon(state, node, lang)
  }
  const parent = node.parent
  if (parent?.name === 'JSXEscape' && node.prevSibling?.name === 'BlockComment') {
    return node.from === node.to && state.sliceDoc(node.from, node.from + 1) === '}'
  }
  if (state.facet(editorLanguage)?.name !== 'typescript') {
    return false
  }
  if (parent?.name === 'VariableDeclaration' && node.nextSibling?.name === 'TypeAnnotation') {
    return state.sliceDoc(node.from, node.to) === '!'
  }
  if (parent?.name === 'TypeAnnotation' && parent.parent?.name === 'ArrowFunction') {
    return /^:\s*[\w$]+\s+is\s+\S/.test(
      state.sliceDoc(parent.from, Math.min(parent.to, parent.from + 128))
    )
  }
  return false
}

// Lezer treats JSX type arguments as comparisons and marks the rest of the statement invalid.
function jsxTypeArgumentRecoveryEnd(state: EditorState, node: SourceSyntaxNode) {
  if (
    node.parent?.name !== 'JSXSelfClosingTag' ||
    node.prevSibling?.name !== 'JSXIdentifier' ||
    state.facet(editorLanguage)?.name !== 'typescript' ||
    !/^<[^<>\n]{1,128}>/.test(state.sliceDoc(node.from, node.from + 130))
  ) {
    return -1
  }
  let statement = node.parent
  while (statement.parent && statement.parent.name !== 'Script') {
    statement = statement.parent
  }
  return statement.to
}

function declarationName(node: SourceSyntaxNode) {
  if (node.name === 'AssignStatement') {
    return node.firstChild?.name === 'VariableName' &&
      node.firstChild.nextSibling?.name === 'AssignOp'
      ? node.firstChild
      : null
  }
  if (node.name === 'FunctionDefinition' && node.getChild('FunctionDeclarator')) {
    return node.getChild('FunctionDeclarator')?.firstChild
  }
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (/^(TypeSpec|VarSpec|ConstSpec|InitDeclarator)$/.test(child.name)) {
      return child.firstChild
    }
    if (
      identifier.test(child.name) &&
      !(node.name === 'Declaration' && child.name === 'TypeIdentifier')
    ) {
      return child
    }
  }
  return null
}

function symbolKind(node: SourceSyntaxNode): string {
  if (method.test(node.name)) {
    return 'method'
  }
  if (node.name.startsWith('Function') || node.getChild('ArrowFunction')) {
    return 'function'
  }
  if (node.name.startsWith('Class')) {
    return 'class'
  }
  if (node.name.startsWith('Interface')) {
    return 'interface'
  }
  if (node.name.startsWith('Enum')) {
    return 'enum'
  }
  if (/^(Struct|Union|Type|Record)/.test(node.name)) {
    return 'type'
  }
  if (node.name.startsWith('Const') || node.getChild('const')) {
    return 'constant'
  }
  return 'variable'
}

export function localSourceIndex(state: EditorState): LocalSourceIndex | null {
  const language = sourceSyntaxLanguage(state)
  if (!language || state.doc.length > LARGE_FILE_HIGHLIGHT_LIMIT) {
    return null
  }
  const tree = syntaxTree(state)
  const previous = parsed.get(tree)
  if (previous) {
    return previous
  }
  const index: LocalSourceIndex = { language, roots: [], errors: [] }
  const parents: EditorOutlineSymbol[] = []
  const complete = syntaxTreeAvailable(state)
  let count = 0
  let visited = 0
  let recoveryEnd = -1
  tree.iterate({
    enter(ref): boolean | void {
      if (++visited > 40_000 || count >= 512) {
        return false
      }
      if (ref.type.isError) {
        if (ref.from > recoveryEnd && language === 'javascript') {
          recoveryEnd = jsxTypeArgumentRecoveryEnd(state, ref.node)
        }
        if (
          complete &&
          ref.from > recoveryEnd &&
          index.errors.length < 20 &&
          !isParserRecovery(state, ref.node, language)
        ) {
          const from = ref.from === ref.to ? Math.max(0, ref.from - 1) : ref.from
          if (index.errors.at(-1)?.from !== from) {
            index.errors.push({ from, to: ref.to })
          }
        }
        return false
      }
      if (!declarationNodes[language].test(ref.name) && !method.test(ref.name)) {
        return
      }
      const name = declarationName(ref.node)
      if (
        !name ||
        !identifier.test(name.name) ||
        name.to <= name.from ||
        name.to - name.from > 128
      ) {
        return
      }
      while (parents.length && parents.at(-1)!.to <= ref.from) {
        parents.pop()
      }
      if (parents.length >= 32) {
        return false
      }
      const symbol: EditorOutlineSymbol = {
        name: state.sliceDoc(name.from, name.to),
        kind: symbolKind(ref.node),
        from: ref.from,
        to: ref.to,
        declaration: name.from,
        children: []
      }
      const siblings = parents.at(-1)?.children ?? index.roots
      siblings.push(symbol)
      parents.push(symbol)
      count++
    }
  })
  if (complete) {
    parsed.set(tree, index)
  }
  return index
}

export function localOutline(
  doc: Text,
  roots: readonly EditorOutlineSymbol[]
): CodeDocumentSymbol[] {
  return roots.map((symbol) => {
    const start = posToLineCol(doc, symbol.from)
    const end = posToLineCol(doc, symbol.to)
    const selection = posToLineCol(doc, symbol.declaration)
    return {
      ...start,
      endLine: end.line,
      endColumn: end.column,
      selectionLine: selection.line,
      selectionColumn: selection.column,
      name: symbol.name,
      kind: symbol.kind,
      detail: null,
      children: localOutline(doc, symbol.children)
    }
  })
}
