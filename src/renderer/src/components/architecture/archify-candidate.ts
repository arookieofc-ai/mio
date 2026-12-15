import type { ProjectGraph } from '../../../../shared/architecture/project-graph'
import { layoutArchitecture } from './architecture-layout'

export function archifyCandidate(graph: ProjectGraph, title: string, locale: string) {
  const { boxes, edges } = layoutArchitecture(graph)
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: {
      title,
      output: 'project-architecture.html',
      locale: locale.startsWith('zh') ? 'zh-CN' : 'en'
    },
    components: graph.modules.map((mod) => {
      const { x, y, width, height } = boxes.get(mod.id)!
      return {
        id: mod.id,
        type: 'backend',
        icon: 'none',
        label: mod.label,
        sublabel: mod.source.path.split('/').pop()?.slice(-30),
        pos: [x, y],
        size: [width, height]
      }
    }),
    connections: edges.map((edge, index) =>
      edge.via ? edge : { ...edge, label: graph.dependencies[index].label }
    )
  }
}
