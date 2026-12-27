import { describe, expect, it } from 'vitest'
import { buildAgentRowLineageTree } from './agent-row-lineage-model'

describe('buildAgentRowLineageTree', () => {
  it('nests synthetic subagent rows through their activation parent', () => {
    const tree = buildAgentRowLineageTree([
      {
        paneKey: 'parent',
        entry: { terminalHandle: 'parent-terminal' },
        rowSource: 'live'
      },
      {
        paneKey: 'parent\u0000subagent:child',
        entry: { terminalHandle: 'parent-terminal' },
        rowSource: 'subagent',
        activationPaneKey: 'parent'
      }
    ])

    expect(tree.rootRows.map((row) => row.paneKey)).toEqual(['parent'])
    expect(tree.childrenByParentPaneKey.get('parent')?.map((row) => row.paneKey)).toEqual([
      'parent\u0000subagent:child'
    ])
  })
})
