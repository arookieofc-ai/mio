// How `mio drive|docs|sheets` print their answers: Mio's own lines plain, every file name and
// every text someone else wrote fenced as content, and the whole answer capped.
import type {
  DocsComment,
  DocsReadView,
  DocsWriteView,
  DriveFileSummary,
  DriveListView,
  DriveReadView,
  DriveWriteView,
  SheetsReadView,
  SheetsWriteView
} from '../../shared/google/google-files-types'
import { sheetTable, splitA1 } from '../../shared/google/sheets-a1'
import { inlineUntrusted, untrustedContent } from '../../shared/quoted-text-fence'
import { formatFileSize } from '../../shared/text/format-bytes'
import { capToolOutput } from '../../shared/tool-output-limits'
import { accountFlag, formatWhen } from './google-read-format'

const KINDS: Record<string, string> = {
  'application/vnd.google-apps.document': 'Doc',
  'application/vnd.google-apps.spreadsheet': 'Sheet',
  'application/vnd.google-apps.presentation': 'Slides',
  'application/vnd.google-apps.folder': 'folder',
  'application/pdf': 'PDF'
}

const kind = (mimeType: string) => KINDS[mimeType] ?? mimeType.replace(/^application\/(vnd\.)?/, '')

function fileLine(file: DriveFileSummary): string {
  return [
    file.id,
    inlineUntrusted(file.name, 120),
    kind(file.mimeType),
    ...(file.modifiedAt !== undefined ? [`modified ${formatWhen(file.modifiedAt)}`] : []),
    ...(file.size !== undefined ? [formatFileSize(file.size)] : []),
    ...(file.owner ? [`owner ${inlineUntrusted(file.owner, 120)}`] : [])
  ].join(' · ')
}

/** Mio's line for a file: only what Mio made (its id, kind, link), never its name. */
const mioFileLine = (file: DriveFileSummary) =>
  [file.id, kind(file.mimeType), ...(file.link ? [file.link] : [])].join(' · ')

/** Names as Google has them, fenced: a file name or title is anyone's text. */
const names = (lines: string[]) => untrustedContent('names as Google has them', lines.join('\n'))

export function formatDriveList(view: DriveListView, more: string, serverFlag?: string): string {
  const incomplete = view.incompleteSearch
    ? ['[Mio: Google did not search every drive; some files may be missing.]']
    : []
  if (view.files.length === 0) {
    return [
      `No files${view.folder ? ` in folder ${view.folder.id}` : ''} for ${view.account}.`,
      ...incomplete
    ].join('\n')
  }
  return [
    capToolOutput(
      [
        `${view.files.length} file${view.files.length === 1 ? '' : 's'}${view.folder ? ` in folder ${view.folder.id}` : ''} for ${view.account}; \`mio drive read <id>\` opens one.`,
        untrustedContent('files as Drive lists them', view.files.map(fileLine).join('\n'))
      ].join('\n'),
      'Pass --limit for fewer.'
    ),
    ...incomplete,
    ...(view.nextPageToken
      ? [`Next page: ${more} --page ${view.nextPageToken}${accountFlag(view.account, serverFlag)}`]
      : [])
  ].join('\n')
}

const partLine = (part: { from: number; to: number; of: number } | undefined) =>
  part ? [`[Mio: characters ${part.from}–${part.to} of ${part.of}]`] : []

export function formatDriveRead(view: DriveReadView, serverFlag?: string): string {
  const about = [
    `Name: ${view.file.name}`,
    ...(view.file.owner ? [`Owner: ${view.file.owner}`] : []),
    ...(view.file.modifiedAt !== undefined ? [`Modified: ${formatWhen(view.file.modifiedAt)}`] : [])
  ]
  return [
    capToolOutput(
      [
        `${mioFileLine(view.file)} (${view.source})`,
        untrustedContent('the file', [...about, '', view.text || '(no text)'].join('\n'))
      ].join('\n'),
      'Read on with --offset.'
    ),
    ...partLine(view.part),
    ...(view.nextOffset !== undefined
      ? [
          `More: mio drive read ${view.file.id} --offset ${view.nextOffset}${accountFlag(view.account, serverFlag)}`
        ]
      : [])
  ].join('\n')
}

export function formatDriveWrite(view: DriveWriteView): string {
  return [
    `${view.done}${view.folder ? ` into folder ${view.folder.id}` : ''}: ${mioFileLine(view.file)}`,
    names([`Name: ${view.file.name}`, ...(view.folder ? [`Folder: ${view.folder.name}`] : [])])
  ].join('\n')
}

function commentBlock(comment: DocsComment, index: number): string {
  return untrustedContent(
    `comment ${index + 1}`,
    [
      `By: ${comment.author}`,
      ...(comment.quote ? [`On: "${comment.quote}"`] : []),
      '',
      comment.text,
      ...comment.replies.map((reply) => `\nReply by ${reply.author}:\n${reply.text}`)
    ].join('\n')
  )
}

export function formatDocsRead(view: DocsReadView, serverFlag?: string): string {
  const hidden = view.part && view.part.from > 0 ? 0 : view.openComments - view.comments.length
  const atLeast = view.moreComments ? '+' : ''
  const commentLines =
    view.part && view.part.from > 0
      ? []
      : view.openComments === 0 && !view.moreComments
        ? ['[Mio: no open comments]']
        : [
            `[Mio: ${view.openComments}${atLeast} open comment${view.openComments === 1 && !atLeast ? '' : 's'}]`,
            ...view.comments.map(commentBlock),
            ...(hidden > 0
              ? [`[Mio: ${hidden}${atLeast} more not shown; they are in the doc]`]
              : [])
          ]
  return [
    capToolOutput(
      [
        `${view.id} · ${view.link}`,
        untrustedContent(
          'the doc',
          [`Title: ${view.title}`, '', view.text || '(empty)'].join('\n')
        ),
        view.suggestions
          ? `[Mio: ${view.suggestions} pending suggestion${view.suggestions === 1 ? '' : 's'}, shown as [+added+] and [-removed-]]`
          : '[Mio: no pending suggestions]',
        ...commentLines
      ].join('\n'),
      'Read on with --offset.'
    ),
    ...partLine(view.part),
    ...(view.nextOffset !== undefined
      ? [
          `More: mio docs read ${view.id} --offset ${view.nextOffset}${accountFlag(view.account, serverFlag)}`
        ]
      : [])
  ].join('\n')
}

export function formatDocsWrite(view: DocsWriteView): string {
  return [
    `${view.done}${view.folder ? ` in folder ${view.folder.id}` : ''}: ${view.id} · ${view.link}`,
    names([`Title: ${view.title}`, ...(view.folder ? [`Folder: ${view.folder.name}`] : [])])
  ].join('\n')
}

export function formatSheetsRead(view: SheetsReadView, serverFlag?: string): string {
  const tab = splitA1(view.range).tab
  const about = [
    `Title: ${view.title}`,
    `Tabs: ${view.tabs.map((entry) => `${entry.title} (${entry.rows}×${entry.columns})`).join(', ')}`,
    `Cells: ${view.range}`,
    ''
  ]
  return [
    capToolOutput(
      [
        `${view.id} · ${view.link}`,
        untrustedContent(
          'the spreadsheet',
          [
            ...about,
            view.values.length ? sheetTable(view.values, view.origin) : '(no values)'
          ].join('\n')
        )
      ].join('\n'),
      'Read a smaller --range.'
    ),
    ...(view.nextRange
      ? [
          `More rows: mio sheets read ${view.id}${tab ? ` --tab ${JSON.stringify(tab)}` : ''} --range ${view.nextRange}${accountFlag(view.account, serverFlag)}`
        ]
      : [])
  ].join('\n')
}

export function formatSheetsWrite(view: SheetsWriteView): string {
  return [
    `${view.done}: ${view.id} · ${view.link}`,
    names([
      `Title: ${view.title}`,
      ...(view.ranges.length ? [`Cells: ${view.ranges.join(', ')}`] : [])
    ])
  ].join('\n')
}
