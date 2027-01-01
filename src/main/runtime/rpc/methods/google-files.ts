// google.drive.*, google.docs.*, google.sheets.*: files as a Google account signed in on this host,
// for its owner or a bot whose Google is on. Tokens never leave the host.
import {
  makeFolder,
  moveDrive,
  searchDrive,
  shareDrive,
  uploadDrive
} from '../../../google/google-drive'
import { downloadDrive, readDrive } from '../../../google/google-drive-read'
import {
  appendDoc,
  commentOnDoc,
  createDoc,
  readDoc,
  replaceInDoc
} from '../../../google/google-docs'
import {
  appendSheet,
  createSheet,
  readSheet,
  upsertSheet,
  writeSheet
} from '../../../google/google-sheets'
import {
  DocsAppendParams,
  DocsCommentParams,
  DocsCreateParams,
  DocsReadParams,
  DocsReplaceParams,
  DriveDownloadParams,
  DriveListParams,
  DriveMkdirParams,
  DriveMoveParams,
  DriveReadParams,
  DriveSearchParams,
  DriveShareParams,
  DriveUploadParams,
  SheetsAppendParams,
  SheetsCreateParams,
  SheetsReadParams,
  SheetsUpsertParams,
  SheetsWriteParams
} from '../../../../shared/rpc-contract/google-files-params'
import { workspaceMethod } from './method-by-permission'
import { attributedGoogleText, googleApiFmioller, googleWriteAskedBy } from '../google-caller-api'

export const GOOGLE_FILES_METHODS = [
  workspaceMethod('google.drive.search', DriveSearchParams, async (params, context) =>
    searchDrive(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.drive.list', DriveListParams, async (params, context) =>
    searchDrive(await googleApiFmioller(params, context), { ...params, in: params.folder })
  ),
  workspaceMethod('google.drive.read', DriveReadParams, async (params, context) =>
    readDrive(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.drive.download', DriveDownloadParams, async (params, context) =>
    downloadDrive(await googleApiFmioller(params, context), params.ref)
  ),
  workspaceMethod('google.drive.upload', DriveUploadParams, async (params, context) =>
    uploadDrive(await googleApiFmioller(params, context), {
      ...params,
      askedBy: await googleWriteAskedBy(params, context)
    })
  ),
  workspaceMethod('google.drive.mkdir', DriveMkdirParams, async (params, context) =>
    makeFolder(await googleApiFmioller(params, context), {
      ...params,
      askedBy: await googleWriteAskedBy(params, context)
    })
  ),
  workspaceMethod('google.drive.move', DriveMoveParams, async (params, context) =>
    moveDrive(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.drive.share', DriveShareParams, async (params, context) =>
    shareDrive(await googleApiFmioller(params, context), {
      ...params,
      askedBy: await googleWriteAskedBy(params, context)
    })
  ),
  workspaceMethod('google.docs.read', DocsReadParams, async (params, context) =>
    readDoc(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.docs.create', DocsCreateParams, async (params, context) =>
    createDoc(await googleApiFmioller(params, context), {
      ...params,
      askedBy: await googleWriteAskedBy(params, context)
    })
  ),
  workspaceMethod('google.docs.append', DocsAppendParams, async (params, context) =>
    appendDoc(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.docs.replace', DocsReplaceParams, async (params, context) =>
    replaceInDoc(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.docs.comment', DocsCommentParams, async (params, context) =>
    commentOnDoc(await googleApiFmioller(params, context), {
      ...params,
      text: (await attributedGoogleText(params.text, params, context)) ?? params.text
    })
  ),
  workspaceMethod('google.sheets.create', SheetsCreateParams, async (params, context) =>
    createSheet(await googleApiFmioller(params, context), params.title)
  ),
  workspaceMethod('google.sheets.read', SheetsReadParams, async (params, context) =>
    readSheet(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.sheets.write', SheetsWriteParams, async (params, context) =>
    writeSheet(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.sheets.append', SheetsAppendParams, async (params, context) =>
    appendSheet(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.sheets.upsert', SheetsUpsertParams, async (params, context) =>
    upsertSheet(await googleApiFmioller(params, context), params)
  )
] as const
