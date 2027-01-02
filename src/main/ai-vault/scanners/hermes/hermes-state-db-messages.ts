import type { AiVaultSessionPreviewMessage } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type SyncDatabase from '../../../sqlite/sync-database'
import { timestampIso } from '../../parsing/session-scanner-accumulator'
import { parseJsonObject } from '../../parsing/session-json-object'
import { asRecord } from '../../parsing/session-record-fields'
import { decodeSessionMessage } from '../../transcripts/session-decoded-message'
import type { HermesConversation } from './hermes-state-db-conversations'
import type { HermesSchema } from './hermes-state-db-schema'

// Hermes marks JSON-encoded (multimodal) content with this prefix (hermes_state.py _CONTENT_JSON_PREFIX).
const CONTENT_JSON_PREFIX = '\u0000json:'
// Previews and titles need only the start of a message; a pasted log can be megabytes.
const PREVIEW_CONTENT_BYTES = 16 * 1024
// Compare bytes: SQLite text functions stop at the prefix's leading NUL, so a text comparison never matches.
const MULTIMODAL = `substr(CAST(m.content AS BLOB), 1, 6) = x'006a736f6e3a'`
const PARTS = 'CAST(substr(CAST(m.content AS BLOB), 7) AS TEXT)'
// Inline images are base64 no reader shows: each becomes a bare image part inside SQLite, so a
// screenshot-heavy conversation never carries them into JS.
const MULTIMODAL_CONTENT = `char(0) || 'json:' || (SELECT json_group_array(CASE WHEN p.type = 'object' AND json_extract(p.value, '$.type') = 'image_url' THEN json_object('type', 'image_url') ELSE p.value END ORDER BY p.key) FROM json_each(${PARTS}) p)`
// Rows whose parts don't parse are read as plain text, so a cut preview of one still shows nothing.
const MULTIMODAL_ARRAY = `CASE WHEN ${MULTIMODAL} AND json_valid(${PARTS}) THEN json_type(${PARTS}) = 'array' ELSE 0 END`

/** What the display projection needs of a row: no bodies, so a long store costs no payload memory. */
export type MessageIdentity = {
  id: number
  role: string
  timestamp: number
  active: number
  compacted: number
  display_order: number | null
  message_uid: string | null
  session_id: string
}

export type MessageRow = {
  id: number
  session_id: string
  role: string
  content: string | null
  content_truncated: number
  tool_calls: string | null
  tool_call_id: string | null
  reasoning: string | null
  timestamp: number
}

function modelOnlyClause(schema: HermesSchema): string {
  return schema.messages.has('display_metadata')
    ? `AND (m.display_metadata IS NULL OR instr(m.display_metadata, 'model_only') = 0 OR COALESCE(json_extract(CASE WHEN json_valid(m.display_metadata) THEN m.display_metadata ELSE '{}' END, '$.model_only'), 0) = 0)`
    : ''
}

/** Every user, assistant and tool row of the segments in order, rewound ones included: a rewound
 *  newest copy hides the message (model-only rows never paint). */
export function readMessageIdentities(
  db: SyncDatabase,
  schema: HermesSchema,
  conversation: HermesConversation
): MessageIdentity[] {
  const has = (column: string) => schema.messages.has(column)
  const statement =
    db.prepare(`SELECT m.id, m.session_id, m.role, m.timestamp, ${has('active') ? 'm.active' : '1 AS active'},
      ${has('compacted') ? 'm.compacted' : '0 AS compacted'},
      ${has('display_order') ? 'm.display_order' : 'NULL AS display_order'},
      ${has('message_uid') ? 'm.message_uid' : 'NULL AS message_uid'}
    FROM messages m
    WHERE m.session_id = ? AND m.role IN ('user', 'assistant', 'tool') ${modelOnlyClause(schema)}
    ORDER BY m.id`)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the query projects every MessageIdentity column.
  return conversation.segments.flatMap((segment) => statement.all(segment.id) as MessageIdentity[])
}

function shownCopy(current: MessageIdentity | null, next: MessageIdentity): MessageIdentity {
  if (!current) {
    return next
  }
  // A shortened copy can leave the full result archived or live in a parent session.
  if (
    current.role === 'tool' &&
    next.role === 'tool' &&
    current.message_uid &&
    current.message_uid === next.message_uid &&
    (current.compacted === 1 || current.timestamp === next.timestamp) &&
    (next.display_order ?? 0) > (current.display_order ?? 0)
  ) {
    return current
  }
  return next.active >= current.active ? next : current
}

/** Hermes' display projection (hermes_state_messages.py `_dedupe_display_generations`): one message
 *  per display slot or message_uid, painted as its live copy, and hidden when its newest copy was
 *  rewound, so a rewind in a compression continuation never brings back the parent's copy. */
export function displayedMessages(identities: readonly MessageIdentity[]): MessageIdentity[] {
  const groups: { shown: MessageIdentity | null; newestRemoved: boolean }[] = []
  const groupOf = new Map<string, number>()
  for (const row of identities) {
    const removed = row.active === 0 && row.compacted === 0
    const keys = [
      ...(row.display_order !== null ? [`slot:${row.session_id}:${row.display_order}`] : []),
      ...(row.message_uid ? [`uid:${row.message_uid}`] : [])
    ]
    // Stores from before display identities: a carried copy keeps its role and timestamp.
    if (keys.length === 0) {
      keys.push(`copy:${row.role}:${row.timestamp}`)
    }
    let index = keys.map((key) => groupOf.get(key)).find((found) => found !== undefined)
    if (index === undefined) {
      index = groups.length
      groups.push({ shown: null, newestRemoved: false })
    }
    keys.forEach((key) => groupOf.set(key, index))
    const group = groups[index]
    group.newestRemoved = removed
    if (!removed) {
      group.shown = shownCopy(group.shown, row)
    }
  }
  return groups.flatMap((group) => (group.shown && !group.newestRemoved ? [group.shown] : []))
}

function bodyColumns(
  schema: HermesSchema,
  options: { full: boolean; tools: boolean; textChars?: number }
): string {
  const { full, tools, textChars } = options
  const has = (column: string) => schema.messages.has(column)
  const reasoning = ['reasoning_content', 'reasoning'].filter(has).map((column) => `m.${column}`)
  const reasoningColumn =
    reasoning.length > 1 ? `COALESCE(${reasoning.join(', ')})` : (reasoning[0] ?? 'NULL')
  const plainContent = !full
    ? `CAST(substr(CAST(m.content AS BLOB), 1, ${PREVIEW_CONTENT_BYTES}) AS TEXT)`
    : textChars
      ? `substr(m.content, 1, ${textChars})`
      : 'm.content'
  return [
    'm.id',
    'm.session_id',
    'm.role',
    'm.timestamp',
    // Multimodal content is JSON whose text a cut would lose; only plain text is cut.
    `CASE WHEN ${MULTIMODAL_ARRAY} THEN ${MULTIMODAL_CONTENT} ELSE ${plainContent} END AS content`,
    full
      ? '0 AS content_truncated'
      : `NOT (${MULTIMODAL_ARRAY}) AND length(CAST(m.content AS BLOB)) > ${PREVIEW_CONTENT_BYTES} AS content_truncated`,
    tools && has('tool_calls') ? 'm.tool_calls' : 'NULL AS tool_calls',
    tools && has('tool_call_id') ? 'm.tool_call_id' : 'NULL AS tool_call_id',
    `${textChars && reasoning.length > 0 ? `substr(${reasoningColumn}, 1, ${textChars})` : reasoningColumn} AS reasoning`
  ].join(', ')
}

const SKILL_HEADER =
  /^\[IMPORTANT: The user has invoked the "([^"\n]+)" skill, indicating they want you to follow its instructions\. The full skill content is loaded below\.\]\n\n/
const SKILL_FOOTER =
  ']\nResolve any relative paths in this skill (e.g. `scripts/foo.js`, `templates/config.yaml`) against that directory, then run them with the terminal tool using the absolute path.'
// Only the exact blocks Hermes writes after the manual: it can also join a later prompt to this row.
const SKILL_CONFIG_BLOCK =
  /\n\n\[Skill config \(from [^\n]+[/\\]config\.yaml\):\n(?: {2}[^\n=]+ = [^\n]*\n)+\]/
const SKILL_SETUP_NOTE_BLOCK =
  /\n\n\[Skill setup note: (?:Required environment setup was skipped\. Continue loading the skill and explain any reduced functionality if it matters\.|Secure secret entry is not (?:supported over messaging|available)\. Load this skill in the local CLI to be prompted, or add the key to [^\n]+[/\\]\.env manually\.|Setup needed before using this skill: missing [^\n]+)\]/
const SKILL_SUPPORTING_FILES_BLOCK =
  /\n\n\[This skill has supporting files(?: \(paths relative to the skill directory above\))?:\]\n(?:- [^\n]+\n)+\nLoad any of these with skill_view\(name="[^"\n]+", file_path="<path>"\), or run scripts directly by absolute path \(e\.g\. `node [^\n]+[/\\]scripts\/foo\.js`\)\./
const SKILL_INSTRUCTION_BLOCK =
  /\n\nThe user has provided the following instruction alongside the skill invocation: (?<instruction>[^]*?)/
const SKILL_RUNTIME_NOTE_BLOCK =
  /\n\n\[Runtime note: Save the markdown plan with write_file to this exact relative path inside the active workspace\/backend cwd: \.hermes[/\\]plans[/\\][^\n]+\.md\]/
const SKILL_TAIL = new RegExp(
  `^(?:${SKILL_CONFIG_BLOCK.source})?(?:${SKILL_SETUP_NOTE_BLOCK.source})?(?:${SKILL_SUPPORTING_FILES_BLOCK.source})?(?:${SKILL_INSTRUCTION_BLOCK.source})?(?:${SKILL_RUNTIME_NOTE_BLOCK.source})?$`
)

// Hermes sends `/skill ask` as the whole manual with the ask last, past where a long row is cut.
function readSkillCommand(db: SyncDatabase, row: MessageRow, name: string): string | null {
  const tail = db
    .prepare(
      `WITH turn AS MATERIALIZED (
         SELECT m.content AS value FROM messages m WHERE m.id = ?
       ) SELECT substr(value, nullif(instr(value, ?), 0) + ?, ?) AS tail FROM turn`
    )
    .get(row.id, SKILL_FOOTER, SKILL_FOOTER.length, row.content?.length ?? 0)?.tail
  const match = typeof tail === 'string' && SKILL_TAIL.exec(tail)
  return match ? `/${name} ${match.groups?.instruction ?? ''}`.trimEnd() : row.content
}

const BODY_BATCH = 200

/** Bodies of the chosen rows, in their order, a batch at a time so a capture never holds them all.
 *  `full: false` reads only each message's opening bytes; `textChars` cuts plain text and reasoning. */
export function* readMessageBodies(
  db: SyncDatabase,
  schema: HermesSchema,
  rows: readonly MessageIdentity[],
  options: { full: boolean; tools: boolean; textChars?: number }
): Generator<MessageRow> {
  for (let start = 0; start < rows.length; start += BODY_BATCH) {
    const batch = rows.slice(start, start + BODY_BATCH)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: bodyColumns projects every MessageRow column.
    const found = db
      .prepare(
        `SELECT ${bodyColumns(schema, options)} FROM messages m
         WHERE m.id IN (${batch.map(() => '?').join(',')})`
      )
      .all(...batch.map((row) => row.id)) as MessageRow[]
    const byId = new Map(found.map((row) => [row.id, row]))
    for (const row of batch) {
      const body = byId.get(row.id)
      if (body) {
        const skill = body.role === 'user' && SKILL_HEADER.exec(body.content ?? '')
        if (skill?.[1]) {
          body.content = readSkillCommand(db, body, skill[1])
        }
        yield body
      }
    }
  }
}

export function decodedContent(row: MessageRow): unknown {
  const { content } = row
  if (!content?.startsWith(CONTENT_JSON_PREFIX)) {
    return content
  }
  try {
    const parts: unknown = JSON.parse(content.slice(CONTENT_JSON_PREFIX.length))
    return parts
  } catch {
    // A cut multimodal preview is not JSON any more; it has no text to show.
    return row.content_truncated ? null : content
  }
}

function toolCallBlocks(toolCalls: string | null): unknown[] {
  if (!toolCalls) {
    return []
  }
  let calls: unknown
  try {
    calls = JSON.parse(toolCalls)
  } catch {
    return []
  }
  if (!Array.isArray(calls)) {
    return []
  }
  return calls.flatMap((call) => {
    const fn = asRecord(asRecord(call)?.function)
    if (!fn) {
      return []
    }
    const input = typeof fn.arguments === 'string' ? parseJsonObject(fn.arguments) : null
    return [{ type: 'tool_use', name: fn.name, input: input ?? fn.arguments }]
  })
}

function messageRole(role: string): AiVaultSessionPreviewMessage['role'] {
  return role === 'user' || role === 'assistant' || role === 'tool' || role === 'system'
    ? role
    : 'unknown'
}

export function decodeHermesMessage(row: MessageRow, includeTools: boolean) {
  const content = decodedContent(row)
  const role = messageRole(row.role)
  if (role === 'tool') {
    return decodeSessionMessage(
      'tool',
      [{ type: 'tool_result', content }],
      timestampIso(row.timestamp),
      { includeTools }
    )
  }
  const blocks: unknown[] = []
  if (row.reasoning && role === 'assistant') {
    blocks.push({ type: 'reasoning', text: row.reasoning })
  }
  blocks.push(...(Array.isArray(content) ? content : content ? [content] : []))
  blocks.push(...toolCallBlocks(row.tool_calls))
  return decodeSessionMessage(role, blocks, timestampIso(row.timestamp), { includeTools })
}
