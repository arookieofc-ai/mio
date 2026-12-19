import { describe, expect, it } from 'vitest'
import {
  deleteIpynbCell,
  insertIpynbCell,
  updateIpynbCellKind,
  updateIpynbCellSources
} from './ipynb-cell-mutations'

function notebook(minor: number): string {
  return JSON.stringify({
    cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Title'] }],
    metadata: {},
    nbformat: 4,
    nbformat_minor: minor
  })
}

function cellAt(content: string, index: number): Record<string, unknown> {
  const parsed: { cells: Record<string, unknown>[] } = JSON.parse(content)
  return parsed.cells[index]
}

describe('new notebook cells', () => {
  it('carry an id only when the notebook format has one', () => {
    expect(cellAt(insertIpynbCell(notebook(4), 1, 'code', 'python'), 1)).not.toHaveProperty('id')
    expect(cellAt(deleteIpynbCell(notebook(4), 0), 0)).not.toHaveProperty('id')
    expect(cellAt(insertIpynbCell(notebook(5), 1, 'code', 'python'), 1)).toHaveProperty('id')
  })
})

it('preserves every byte outside the edited cell source, including exact numbers', () => {
  const content = String.raw`{"cells": [
      {"cell_type":"code","source":["old"],"metadata":{"scale":2.0},
        "outputs":[{"text":["]}","{\"","\\\\"]}]},
      {"cell_type":"raw","source":[],"metadata":{"id":12345678901234567890}}
    ],
    "metadata":{"tolerance":1e-05}
  }`
  const edited = updateIpynbCellSources(content, [{ index: 0, source: 'changed' }])
  expect(edited).toBe(content.replace('["old"]', '["changed"]'))
})

it('sets the fallback language without reserializing untouched numbers', () => {
  const content = String.raw`{"cells": [
      {"cell_type":"markdown","source":["# Title"],"metadata":{}},
      {"cell_type":"code","source":["x"],"metadata":{"big":12345678901234567890},"execution_count":2,"outputs":[]}
    ],
    "metadata":{"tolerance":1e-05},"nbformat":4,"nbformat_minor":5}`
  const edited = updateIpynbCellKind(content, 0, 'code', 'r')
  expect(edited).toContain('12345678901234567890')
  expect(edited).toContain('1e-05')
  expect(cellAt(edited, 0)).toMatchObject({
    cell_type: 'code',
    metadata: { vscode: { languageId: 'r' } },
    execution_count: null,
    outputs: []
  })
})
