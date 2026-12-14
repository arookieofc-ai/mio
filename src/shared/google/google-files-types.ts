// What the Drive, Docs and Sheets commands return over RPC; the CLI prints them, fencing every
// file name and every text someone else wrote.
import type { GoogleTextPart } from './google-read-types'

type DriveFolderView = { id: string; name: string }

export type DriveFileSummary = {
  id: string
  name: string
  /** Google's type, e.g. application/vnd.google-apps.document or application/pdf. */
  mimeType: string
  modifiedAt?: number
  size?: number
  owner?: string
  link?: string
}

export type DriveListView = {
  account: string
  /** The folder listed, when it was a folder listing or a search inside one. */
  folder?: DriveFolderView
  files: DriveFileSummary[]
  /** Google could not search every drive; the returned files may omit matches. */
  incompleteSearch?: true
  nextPageToken?: string
}

type GoogleFileTextPage = {
  text: string
  /** Set when only part of the text is on this page. */
  part?: GoogleTextPart
  nextOffset?: number
}

export type DriveReadView = GoogleFileTextPage & {
  account: string
  file: DriveFileSummary
  /** How the text was made, e.g. "Doc as Markdown" or "PDF text, 12 pages". */
  source: string
}

export type DriveDownload = { file: DriveFileSummary; name: string; data: string }

/** A file a write made or changed, with where it is now. */
export type DriveWriteView = {
  account: string
  file: DriveFileSummary
  /** Mio's words for what happened, e.g. "Moved"; names come separately, as Google has them. */
  done: string
  folder?: DriveFolderView
}

export type DocsComment = {
  author: string
  text: string
  /** The doc text the comment is on, when it is anchored. */
  quote?: string
  replies: { author: string; text: string }[]
}

type GoogleEditorFileView = {
  account: string
  id: string
  title: string
  link: string
}

type GoogleEditorFileWriteView = GoogleEditorFileView & { done: string }

export type DocsReadView = GoogleEditorFileView &
  GoogleFileTextPage & {
    /** Open suggestions in the text, marked inline as [+inserted+] and [-deleted-]. */
    suggestions: number
    /** Open comments, on the first page only; resolved ones are left out. */
    comments: DocsComment[]
    /** How many open comments the doc has, shown or not. */
    openComments: number
    /** Set when Mio stopped paging the comment list (a long one, or on a later page), so openComments is a lower bound. */
    moreComments?: boolean
  }

export type DocsWriteView = GoogleEditorFileWriteView & {
  folder?: DriveFolderView
}

export type SheetsTab = { title: string; rows: number; columns: number }

export type SheetsReadView = GoogleEditorFileView & {
  tabs: SheetsTab[]
  /** The range read, in A1 form with its tab, as Google names it. */
  range: string
  /** Rows as Google shows them (formatted values); a short row has empty cells after it. */
  values: string[][]
  /** First row and column of `values`, so cells can be named. */
  origin: { row: number; column: number }
  /** Set when rows were held back to keep one answer bounded: the next range to read. */
  nextRange?: string
}

export type SheetsWriteView = GoogleEditorFileWriteView & {
  /** The cells written, in A1 form. */
  ranges: string[]
}
