import { expect, it } from 'vitest'
import { formatDocsRead, formatDriveList, formatSheetsRead } from './google-files-format'

const view = {
  account: 'ada@acme.dev',
  id: 'document-1234567890',
  title: 'Plan',
  link: 'https://docs.google.com/document/d/document-1234567890/edit',
  text: 'Body',
  suggestions: 0,
  comments: [{ author: 'Reviewer', text: 'Check the total', replies: [] }]
}

it('marks a comment count Mio stopped paging as a lower bound', () => {
  expect(formatDocsRead({ ...view, openComments: 1, moreComments: true })).toContain(
    '[Mio: 1+ open comments]'
  )
  const capped = formatDocsRead({ ...view, openComments: 3, moreComments: true })
  expect(capped).toContain('[Mio: 2+ more not shown; they are in the doc]')
  const empty = formatDocsRead({ ...view, comments: [], openComments: 0, moreComments: true })
  expect(empty).toContain('[Mio: 0+ open comments]')
  expect(empty).not.toContain('more not shown')
})

it('lists a file just under a megabyte in MB, not as 1024 KB', () => {
  const sizeOf = (size: number) =>
    formatDriveList(
      {
        account: 'ada@acme.dev',
        files: [{ id: 'file-1', name: 'export.bin', mimeType: 'application/pdf', size }]
      },
      'orca drive list'
    )
  expect(sizeOf(1023 * 1024)).toContain(' · 1023 KB')
  expect(sizeOf(1024 * 1024 - 1)).toContain(' · 1.0 MB')
  expect(sizeOf(1024 * 1024)).toContain(' · 1.0 MB')
})

const sheetsView = {
  account: 'ada@acme.dev',
  id: 'sheet-1',
  title: 'Plan',
  link: 'https://docs.google.com/spreadsheets/d/sheet-1/edit',
  tabs: [{ title: 'Data', rows: 2, columns: 1 }],
  range: 'Data!A1:A1',
  values: [['x']],
  origin: { row: 1, column: 1 },
  nextRange: 'A2:A2'
}

it('keeps the exact tab name in the sheets continuation command', () => {
  expect(formatSheetsRead({ ...sheetsView, range: "'Q4  Pipeline'!A1:A1" })).toContain(
    'More rows: mio sheets read sheet-1 --tab "Q4  Pipeline" --range A2:A2 --account ada@acme.dev'
  )
  expect(formatSheetsRead({ ...sheetsView, range: "'O''Brien  Notes'!A1:A1" })).toContain(
    '--tab "O\'Brien  Notes" --range A2:A2'
  )
})

it('repeats the server selector in Drive, Docs and Sheets continuation commands', () => {
  const serverFlag = '--environment build-server'
  expect(
    formatDriveList(
      {
        account: 'ada@acme.dev',
        files: [{ id: 'file-1', name: 'plan.txt', mimeType: 'text/plain' }],
        nextPageToken: 'p2'
      },
      'mio drive list "file-1"',
      serverFlag
    )
  ).toContain(
    'Next page: mio drive list "file-1" --page p2 --account ada@acme.dev --environment build-server'
  )
  expect(formatDocsRead({ ...view, openComments: 0, nextOffset: 20_000 }, serverFlag)).toContain(
    'More: mio docs read document-1234567890 --offset 20000 --account ada@acme.dev --environment build-server'
  )
  expect(formatSheetsRead(sheetsView, serverFlag)).toContain(
    'More rows: mio sheets read sheet-1 --tab "Data" --range A2:A2 --account ada@acme.dev --environment build-server'
  )
})
