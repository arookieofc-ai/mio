import { describe, expect, it } from 'vitest'
import { analyzeChanges } from './change-impact'
import { parseArchitectureReply, type ProjectGraph } from './project-graph'

const graph: ProjectGraph = {
  version: 1,
  modules: [
    {
      id: 'app',
      label: 'App',
      description: 'Desktop',
      paths: ['src'],
      source: { path: 'src/index.ts', line: 2 },
      checks: []
    },
    {
      id: 'client',
      label: 'Client',
      description: 'Calls API',
      paths: ['src/client'],
      source: { path: 'src/client/request.ts', line: 1 },
      checks: []
    },
    {
      id: 'api',
      label: 'API',
      description: 'Contracts',
      paths: ['api'],
      source: { path: 'api/model.ts', line: 4 },
      checks: []
    },
    {
      id: 'db',
      label: 'Store',
      description: 'Data',
      paths: ['db'],
      source: { path: 'db/query.ts', line: 1 },
      checks: []
    }
  ],
  dependencies: [
    { from: 'app', to: 'client', label: 'request', source: { path: 'src/index.ts', line: 2 } },
    {
      from: 'client',
      to: 'api',
      label: 'model',
      source: { path: 'src/client/request.ts', line: 1 }
    },
    { from: 'api', to: 'client', label: 'hook', source: { path: 'api/model.ts', line: 4 } },
    { from: 'api', to: 'db', label: 'query', source: { path: 'api/model.ts', line: 5 } }
  ]
}

describe('project architecture', () => {
  it('walks callers through a cycle without marking the dependencies of a changed contract', () => {
    const result = analyzeChanges(graph, '/project', [{ path: 'api/model.ts' }])
    expect([...result.byId.keys()]).toEqual(['api', 'client', 'app'])
    expect(result.byId.get('app')?.routes).toEqual([
      {
        changed: 'api',
        via: [
          {
            from: 'app',
            to: 'client',
            label: 'request',
            source: { path: 'src/index.ts', line: 2 }
          },
          {
            from: 'client',
            to: 'api',
            label: 'model',
            source: { path: 'src/client/request.ts', line: 1 }
          }
        ]
      }
    ])
  })
  it('uses both owners of a Windows rename, counts staging duplicates once and never absorbs a sibling checkout', () => {
    const result = analyzeChanges(graph, 'D:/work/mio', [
      { path: 'src/client/request.ts' },
      { path: 'd:\\WORK\\Mio\\src\\Client\\request.ts', oldPath: 'api/old.ts', status: 'renamed' },
      { path: 'src/feature.ts', oldPath: 'db/old.ts', status: 'copied' },
      { path: '../mio2/src/client/request.ts' }
    ])
    expect(result.direct).toBe(3)
    expect(result.byId.get('client')?.files).toHaveLength(1)
    expect(result.byId.has('db')).toBe(false)
    expect(result.unmapped).toEqual([{ path: '../mio2/src/client/request.ts' }])
  })
  it('distinguishes a reference to the edited file from a dependency on its module', () => {
    const model = {
      source: { path: 'src/client/request.ts', line: 8 },
      target: 'api/model.ts'
    }
    const schema = {
      source: { path: 'src/client/schema.ts', line: 3 },
      target: 'api/schema.ts'
    }
    const result = analyzeChanges({ ...graph, references: [schema, model] }, '/project', [
      { path: 'api/model.ts' }
    ])
    expect(result.byId.get('api')?.references).toEqual([model])
    expect(result.byId.get('client')?.references).toEqual([model])
    expect(result.byId.get('app')?.references).toEqual([])
  })
  it('rejects path traversal and source evidence assigned to a more specific owner', () => {
    const response = JSON.stringify(graph)
    expect(() =>
      parseArchitectureReply(response.replaceAll('api/model.ts', 'api/../private.txt'))
    ).toThrow()
    expect(() =>
      parseArchitectureReply(response.replaceAll('src/index.ts', 'src/client/other.ts'))
    ).toThrow()
  })
})
