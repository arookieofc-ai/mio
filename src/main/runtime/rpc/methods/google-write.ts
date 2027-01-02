// google.gmail.draft|send|modify and google.calendar.create|update|delete|respond|suggestTime: changes
// made as a Google account signed in on this host, for its owner or a bot whose Google is on. Text a
// bot writes for someone other than its owner ends with who asked, as on Linear.
import {
  createCalendarEvent,
  deleteCalendarEvent,
  respondToCalendarEvent,
  updateCalendarEvent
} from '../../../google/google-calendar-write'
import { suggestCalendarTime } from '../../../google/google-calendar-free-time'
import { modifyGmail, saveGmailDraft, sendGmailDraft } from '../../../google/google-gmail-write'
import {
  CalendarCreateParams,
  CalendarDeleteParams,
  CalendarRespondParams,
  CalendarSuggestTimeParams,
  CalendarUpdateParams,
  GmailDraftParams,
  GmailModifyParams,
  GmailSendParams
} from '../../../../shared/rpc-contract/google-write-params'
import { workspaceMethod } from './method-by-permission'
import { attributedGoogleText, googleApiFmioller } from '../google-caller-api'

export const GOOGLE_WRITE_METHODS = [
  workspaceMethod('google.gmail.draft', GmailDraftParams, async (params, context) => {
    const api = await googleApiFmioller(params, context, [params.replyTo, params.forward])
    const body = await attributedGoogleText(params.body, params, context)
    return saveGmailDraft(api, { ...params, ...(body === undefined ? {} : { body }) })
  }),
  workspaceMethod('google.gmail.send', GmailSendParams, async (params, context) =>
    sendGmailDraft(await googleApiFmioller(params, context), params.ref)
  ),
  workspaceMethod('google.gmail.modify', GmailModifyParams, async (params, context) =>
    modifyGmail(await googleApiFmioller(params, context, params.refs), params)
  ),
  workspaceMethod('google.calendar.create', CalendarCreateParams, async (params, context) => {
    const api = await googleApiFmioller(params, context)
    const body = await attributedGoogleText(params.body, params, context)
    return createCalendarEvent(api, {
      ...params,
      ...(body === undefined ? {} : { body }),
      now: Date.now()
    })
  }),
  workspaceMethod('google.calendar.update', CalendarUpdateParams, async (params, context) =>
    updateCalendarEvent(await googleApiFmioller(params, context), { ...params, now: Date.now() })
  ),
  workspaceMethod('google.calendar.delete', CalendarDeleteParams, async (params, context) =>
    deleteCalendarEvent(await googleApiFmioller(params, context), { ...params, now: Date.now() })
  ),
  workspaceMethod('google.calendar.respond', CalendarRespondParams, async (params, context) =>
    respondToCalendarEvent(await googleApiFmioller(params, context), {
      ...params,
      now: Date.now()
    })
  ),
  workspaceMethod(
    'google.calendar.suggestTime',
    CalendarSuggestTimeParams,
    async (params, context) =>
      suggestCalendarTime(await googleApiFmioller(params, context), { ...params, now: Date.now() })
  )
] as const
