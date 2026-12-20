import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export function lookupModule(owners: ReadonlyMap<string, string>, path: string) {
  let candidate = path
  while (candidate) {
    const owner = owners.get(candidate)
    if (owner) {
      return owner
    }
    const slash = candidate.lastIndexOf('/')
    if (slash === -1) {
      break
    }
    candidate = candidate.slice(0, slash)
  }
  return undefined
}

export function isArchitecturePath(path: string): boolean {
  return (
    path.length <= 512 &&
    !/[\\:]/.test(path) &&
    !Array.from(path).some((char) => char.charCodeAt(0) < 32) &&
    path
      .split('/')
      .every((part) => part !== '' && !/[. ]$/.test(part) && part.toLowerCase() !== '.git')
  )
}
export const MAX_FILE_REFERENCES = 256

export const projectGraphSchema = lazyZodSchema(() => {
  const relativeFile = z.string().refine(isArchitecturePath)
  const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/)
  const text = z.string().trim().min(1).max(160)
  const source = z.object({ path: relativeFile, line: z.number().int().positive().max(10_000_000) })
  const component = z.object({
    id,
    label: text.max(48),
    description: text,
    paths: z.array(relativeFile).min(1).max(64),
    source,
    checks: z.array(text).max(4).default([])
  })
  const dependency = z.object({ from: id, to: id, label: text.max(72), source })
  const reference = z.object({ source, target: relativeFile })

  return z
    .object({
      version: z.literal(1),
      modules: z.array(component).min(1).max(24),
      dependencies: z.array(dependency).max(72),
      references: z.array(reference).max(MAX_FILE_REFERENCES).optional()
    })
    .superRefine((graph, ctx) => {
      const ids = new Set<string>()
      const owners = new Map<string, string>()
      const edges = new Set<string>()
      const reject = (message: string) => ctx.addIssue({ code: 'custom', message })
      for (const item of graph.modules) {
        if (ids.has(item.id)) {
          reject('Duplicate module ID')
        }
        ids.add(item.id)
        for (const path of item.paths) {
          if (owners.has(path)) {
            reject('Ambiguous module ownership')
          }
          owners.set(path, item.id)
        }
      }
      for (const item of graph.modules) {
        if (lookupModule(owners, item.source.path) !== item.id) {
          reject('Source is outside its module')
        }
      }
      for (const edge of graph.dependencies) {
        const key = `${edge.from}>${edge.to}`
        if (
          !ids.has(edge.from) ||
          !ids.has(edge.to) ||
          edge.from === edge.to ||
          edges.has(key) ||
          lookupModule(owners, edge.source.path) !== edge.from
        ) {
          reject('Invalid dependency')
        }
        edges.add(key)
      }
      const citations = new Set<string>()
      for (const ref of graph.references ?? []) {
        const from = lookupModule(owners, ref.source.path)
        const to = lookupModule(owners, ref.target)
        const key = JSON.stringify([ref.source.path, ref.source.line, ref.target])
        if (
          !from ||
          !to ||
          ref.source.path === ref.target ||
          (from !== to && !edges.has(`${from}>${to}`)) ||
          citations.has(key)
        ) {
          reject('Invalid file reference')
        }
        citations.add(key)
      }
    })
})

export type ProjectGraph = z.infer<typeof projectGraphSchema>
export type ProjectModule = ProjectGraph['modules'][number]
export type ProjectDependency = ProjectGraph['dependencies'][number]
export type ArchitectureSource = ProjectModule['source']
export type FileReference = NonNullable<ProjectGraph['references']>[number]

export function architectureEvidencePaths(graph: ProjectGraph) {
  const paths = new Set([...graph.modules, ...graph.dependencies].map((item) => item.source.path))
  for (const ref of graph.references ?? []) {
    paths.add(ref.source.path)
    paths.add(ref.target)
  }
  return paths
}

export function parseArchitectureJson(output: string): unknown {
  const body = output
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  if (body.length > 128_000) {
    throw new Error('Architecture response is too large')
  }
  return JSON.parse(body)
}

export function parseArchitectureReply(output: string): ProjectGraph {
  return projectGraphSchema.parse(parseArchitectureJson(output))
}
