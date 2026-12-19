import type { KnowledgeGraph, GraphNode } from './understand-anything-graph'
import { graphEndpoints } from './understand-anything-graph'
import { MAX_CANVAS_NODES } from './knowledge-graph-canvas'

const GUIDE_PAGE_SIZE = 50
type GuideNode = Pick<GraphNode, 'id' | 'name'>
export type GraphGuide = {
  index: number
  count: number
  choices: { index: number; title: string }[]
  description?: string | null
  languageLesson?: string | null
  nodes: GuideNode[]
  truncated: boolean
  flow?: GuideNode
}

function choices(items: { title: string }[], selected: number) {
  const index = Math.max(0, Math.min(items.length - 1, selected))
  const start = index - (index % GUIDE_PAGE_SIZE)
  return {
    index,
    count: items.length,
    choices: items
      .slice(start, start + GUIDE_PAGE_SIZE)
      .map(({ title }, i) => ({ index: start + i, title }))
  }
}

function guideNodes(graph: KnowledgeGraph, ids: Iterable<string>) {
  const nodes: GuideNode[] = []
  for (const id of new Set(ids)) {
    const node = graph.nodes.get(id)
    if (node) {
      if (nodes.length === MAX_CANVAS_NODES) {
        return { nodes, truncated: true }
      }
      nodes.push({ id, name: node.name })
    }
  }
  return { nodes, truncated: false }
}

export function graphTour(graph: KnowledgeGraph, selected: number): GraphGuide {
  const page = choices(graph.tour, selected)
  const step = graph.tour[page.index]
  return {
    ...page,
    description: step?.description,
    languageLesson: step?.languageLesson,
    ...guideNodes(graph, step?.nodeIds ?? [])
  }
}

export function graphDomains(graph: KnowledgeGraph, selected: number, nodeId?: string): GraphGuide {
  const domains = Array.from(graph.nodes.values())
    .filter((node) => node.type === 'domain')
    .map(({ id, name }) => ({ id, title: name }))
  const parent = new Map<string, string>()
  const steps: { from: string; to: string; weight: number }[] = []
  for (const edge of graph.edges) {
    if (edge.type === 'contains_flow' || edge.type === 'flow_step') {
      const { from, to } = graphEndpoints(edge)
      parent.set(to, from)
      if (edge.type === 'flow_step') {
        steps.push({ from, to, weight: edge.weight })
      }
    }
  }
  const node = nodeId && graph.nodes.get(nodeId)
  const flowId =
    node && node.type === 'step'
      ? parent.get(node.id)
      : node && node.type === 'flow'
        ? node.id
        : undefined
  const domainId = flowId ? parent.get(flowId) : nodeId
  const current = domains.findIndex((domain) => domain.id === domainId)
  const page = choices(domains, current === -1 ? selected : current)
  const domain = domains[page.index]
  const flow = flowId && graph.nodes.get(flowId)
  const ids = domain ? [domain.id] : []
  if (flow) {
    ids.push(flow.id)
    // Equal weights retain the order in the published domain graph.
    for (const step of steps
      .filter((step) => step.from === flow.id)
      .sort((a, b) => a.weight - b.weight)) {
      ids.push(step.to)
    }
  } else if (domain) {
    for (const [id, owner] of parent) {
      if (owner === domain.id) {
        ids.push(id)
      }
    }
  }
  return {
    ...page,
    flow: flow ? { id: flow.id, name: flow.name } : undefined,
    ...guideNodes(graph, ids)
  }
}
