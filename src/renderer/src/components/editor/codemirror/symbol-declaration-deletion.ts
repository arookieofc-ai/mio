import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { OpenIdeaOutlineItem } from '../../../../../shared/rpc-contract/editor/openidea-document'
import { openIdeaOffset } from './openidea-text-position'
import {
  declarationNodes,
  inspectSourceSyntax,
  sourceSyntaxLanguage,
  type SourceSyntaxNode
} from './source-syntax-inspection'

type Span = { from: number; to: number }

function findDeclaration(state: EditorState, name: Span, outline: Span): SourceSyntaxNode | null {
  const syntax = sourceSyntaxLanguage(state)
  if (!syntax || !syntaxTreeAvailable(state, outline.to)) {
    return null
  }
  let node: SourceSyntaxNode | null = syntaxTree(state).resolveInner(name.from, 1)
  while (node && !node.type.isTop) {
    if (declarationNodes[syntax].test(node.name) && node.to >= name.to) {
      let declaration = node
      if (
        /^(ExportDeclaration|DecoratedStatement|TemplateDeclaration)$/.test(node.parent?.name ?? '')
      ) {
        declaration = node.parent!
      }
      if (
        !declaration.parent?.type.isTop ||
        declaration.from > outline.from ||
        (declaration.to < outline.to &&
          !/^[\s;,]*$/.test(state.sliceDoc(declaration.to, outline.to))) ||
        !inspectSourceSyntax(state, declaration, undefined, syntax) ||
        !declaresOneBinding(node, name)
      ) {
        return null
      }
      return declaration
    }
    node = node.parent
  }
  return null
}

function declaresOneBinding(node: SourceSyntaxNode, name: Span): boolean {
  const containsName = (target: SourceSyntaxNode) =>
    target.from <= name.from && target.to >= name.to
  switch (node.name) {
    case 'VariableDeclaration': {
      const definitions = node.getChildren('VariableDefinition')
      return (
        definitions.length === 1 &&
        containsName(definitions[0]) &&
        !node.getChild('ArrayPattern') &&
        !node.getChild('ObjectPattern')
      )
    }
    case 'AssignStatement': {
      const first = node.firstChild
      return (
        first?.name === 'VariableName' &&
        containsName(first) &&
        first.nextSibling?.name === 'AssignOp' &&
        node.getChildren('AssignOp').length === 1
      )
    }
    case 'VarDecl':
    case 'ConstDecl':
    case 'TypeDecl': {
      const specs = node.getChildren(
        node.name === 'VarDecl' ? 'VarSpec' : node.name === 'ConstDecl' ? 'ConstSpec' : 'TypeSpec'
      )
      const names = specs.length === 1 ? specs[0].getChildren('DefName') : []
      return names.length === 1 && containsName(names[0])
    }
    case 'Declaration': {
      const declarators = node.getChildren('InitDeclarator')
      return declarators.length === 1 && containsName(declarators[0]) && !node.getChild(',')
    }
    default:
      return true
  }
}

function outlineSpan(state: EditorState, range: OpenIdeaOutlineItem['range']): Span | null {
  const from = openIdeaOffset(state.doc, range.start)
  const to = openIdeaOffset(state.doc, range.end)
  return from !== null && to !== null && from < to ? { from, to } : null
}

export function planSymbolDeletion(
  state: EditorState,
  items: readonly OpenIdeaOutlineItem[],
  position: number
) {
  const matches = items.flatMap((item) => {
    const name = outlineSpan(state, item.selection_range)
    const outline = outlineSpan(state, item.range)
    if (
      !name ||
      !outline ||
      position < name.from ||
      position > name.to ||
      name.from < outline.from ||
      name.to > outline.to
    ) {
      return []
    }
    return [{ item, name, outline }]
  })
  if (matches.length !== 1) {
    return null
  }
  const { item, name, outline } = matches[0]
  const declaration = findDeclaration(state, name, outline)
  if (!declaration) {
    return null
  }
  const { doc } = state
  const first = doc.lineAt(declaration.from)
  const last = doc.lineAt(declaration.to)
  if (
    state.sliceDoc(first.from, declaration.from).trim() ||
    !/^[\t ;\r]*$/.test(state.sliceDoc(declaration.to, last.to))
  ) {
    return null
  }
  const next = last.number < doc.lines ? doc.line(last.number + 1) : null
  const to =
    next && !next.text.trim() && next.number < doc.lines
      ? doc.line(next.number + 1).from
      : (next?.from ?? last.to)
  return { item, from: first.from, to, name }
}
