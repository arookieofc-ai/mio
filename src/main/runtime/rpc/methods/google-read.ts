// google.gmail.*, google.calendar.*, google.contacts.*: reads as a Google account signed in on this
// host, for its owner or a bot whose Google is on. Tokens never leave the host.
import {
  getCalendarEvent,
  listCalendarEvents,
  listCalendars
} from '../../../google/google-calendar-read'
import { findContacts } from '../../../google/google-contacts-read'
import { downloadGmailAttachment, readGmail, searchGmail } from '../../../google/google-gmail-read'
import {
  CalendarCalendarsParams,
  CalendarGetParams,
  CalendarListParams,
  ContactsFindParams,
  GmailAttachmentParams,
  GmailReadParams,
  GmailSearchParams
} from '../../../../shared/rpc-contract/google-read-params'
import { workspaceMethod } from './method-by-permission'
import { googleApiFmioller } from '../google-caller-api'

export const GOOGLE_READ_METHODS = [
  workspaceMethod('google.gmail.search', GmailSearchParams, async (params, context) =>
    searchGmail(await googleApiFmioller(params, context), params)
  ),
  workspaceMethod('google.gmail.read', GmailReadParams, async (params, context) =>
    readGmail(await googleApiFmioller(params, context, [params.ref]), params)
  ),
  workspaceMethod('google.gmail.attachment', GmailAttachmentParams, async (params, context) =>
    downloadGmailAttachment(await googleApiFmioller(params, context), params.ref)
  ),
  workspaceMethod('google.calendar.list', CalendarListParams, async (params, context) =>
    listCalendarEvents(await googleApiFmioller(params, context), { ...params, now: Date.now() })
  ),
  workspaceMethod('google.calendar.calendars', CalendarCalendarsParams, async (params, context) =>
    listCalendars(await googleApiFmioller(params, context), Date.now())
  ),
  workspaceMethod('google.calendar.get', CalendarGetParams, async (params, context) =>
    getCalendarEvent(await googleApiFmioller(params, context), { ...params, now: Date.now() })
  ),
  workspaceMethod('google.contacts.find', ContactsFindParams, async (params, context) =>
    findContacts(await googleApiFmioller(params, context), params.query)
  )
] as const
