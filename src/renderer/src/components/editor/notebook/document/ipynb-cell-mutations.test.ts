import { describe, expect, it } from 'vitest'
import {
  deleteIpynbCell,
  insertIpynbCell,
  updateIpynbCellKind,
  updateIpynbCellSources
} from './ipynb-cell-mutations'
import { findIpynbCellAtLine, findIpynbCellAtOffset } from './ipynb-json-scanner'
import { parseIpynb } from './ipynb-parse'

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

describe('notebook line-to-cell lookup', () => {
  it('maps LF, CRLF, BOM, and escaped strings to visible cell indices', () => {
    const lf = [
      '{',
      '  "cells": [',
      '    null,',
      '    {',
      '      "cell_type": "markdown",',
      '      "source": ["{\\"cells\\":[\\"]}\\"]"]',
      '    },',
      '    {"cell_type": "unknown", "source": []},',
      '    {',
      '      "cell_type": "code",',
      '      "source": ["print(1)"],',
      '      "outputs": [{"output_type": "stream", "name": "stdout", "text": ["1\\n"]}]',
      '    }',
      '  ],',
      '  "metadata": {}',
      '}'
    ].join('\n')
    const parsedLf = parseIpynb(lf)
    expect(findIpynbCellAtLine(parsedLf, 1)).toBe(-1)
    expect(findIpynbCellAtLine(parsedLf, 3)).toBe(-1)
    expect(findIpynbCellAtLine(parsedLf, 4)).toBe(0)
    expect(findIpynbCellAtLine(parsedLf, 6, 18)).toBe(0)
    expect(findIpynbCellAtLine(parsedLf, 8)).toBe(-1)
    expect(findIpynbCellAtLine(parsedLf, 11, 18)).toBe(1)
    expect(findIpynbCellAtLine(parsedLf, 12, 60)).toBe(1)
    expect(findIpynbCellAtLine(parsedLf, 15)).toBe(-1)
    expect(findIpynbCellAtLine(parsedLf, 99)).toBe(-1)

    const parsedCrlf = parseIpynb(`\uFEFF${lf.replaceAll('\n', '\r\n')}`)
    expect(findIpynbCellAtLine(parsedCrlf, 6, 18, true)).toBe(0)
    expect(findIpynbCellAtLine(parsedCrlf, 11, 18, true)).toBe(1)
    expect(findIpynbCellAtLine(parsedCrlf, 15, 1, true)).toBe(-1)

    const singleLine =
      '\uFEFF{"cells":[{"cell_type":"code","source":["a"]},{"cell_type":"markdown","source":["b"]}]}'
    const parsedSingle = parseIpynb(singleLine)
    expect(findIpynbCellAtLine(parsedSingle, 1, 41, true)).toBe(0)
    expect(findIpynbCellAtLine(parsedSingle, 1, 47, true)).toBe(1)
    expect(findIpynbCellAtLine(parsedSingle, 1, 88, true)).toBe(-1)
  })

  it('follows JSON.parse duplicate-key rules and lone-CR line modes', () => {
    const nonArrayFirst = parseIpynb(
      '{"cells": "not-an-array", "cells": [{"cell_type": "code", "source": ["ok"]}]}'
    )
    expect(findIpynbCellAtOffset(nonArrayFirst, nonArrayFirst.sourceText.indexOf('"ok"'))).toBe(0)

    const shadowed = parseIpynb(
      '{"cells":[{"cell_type":"code","source":["old"]}],"\\u0063ells":[{"cell_type":"code","source":["live"]}]}'
    )
    expect(findIpynbCellAtOffset(shadowed, shadowed.sourceText.indexOf('"old"'))).toBe(-1)
    expect(findIpynbCellAtOffset(shadowed, shadowed.sourceText.indexOf('"live"'))).toBe(0)

    const loneCr = parseIpynb(
      '{"cells":[\r{"cell_type":"code","source":["first"]},\r{"cell_type":"code","source":["second"]}\r]}'
    )
    expect(findIpynbCellAtLine(loneCr, 3, 1, false)).toBe(1)
    expect(findIpynbCellAtLine(loneCr, 1, loneCr.sourceText.indexOf('"second"') + 1, true)).toBe(1)
  })
})
