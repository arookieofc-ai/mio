// Per-bot chat app tool lines rendered outside the shared bot-preamble rules cache.
import { CHAT_APPS, type ChatAppSource } from '../../shared/connectors/chat-app-registry'

// Agents know Slack's tags already; these read like them, and the ids come beside each name.
const TAG_LINES: Partial<Record<ChatAppSource, string>> = {
  discord:
    '- On Discord, writing `<@id>` notifies that person: use it only when they need to see it.',
  lark: '- On Feishu / Lark, writing `<@ou_…>` notifies that person or bot in the chat: use it only when they need to see it.'
}

/** Short lines for connected non-Slack chat apps with an available entry point, built per bot outside the shared cache. */
export function buildNonSlackChatAppLines(
  cli: string,
  chatApps: readonly ChatAppSource[] | undefined
): string[] {
  if (!chatApps?.length) {
    return []
  }
  const seen = new Set<ChatAppSource>()
  const lines: string[] = []
  let availableCount = chatApps.includes('slack') ? 1 : 0
  for (const source of chatApps) {
    if (source === 'slack' || seen.has(source)) {
      continue
    }
    seen.add(source)
    const app = CHAT_APPS[source]
    if (app.command !== null) {
      availableCount += 1
      const verbList = (app.verbs ?? ['find', 'read', 'post', 'react'])
        .map((verb, i) => `\`${i === 0 ? `${cli} ${app.command} ${verb}` : verb}\``)
        .join(', ')
      lines.push(
        `- ${app.label}, as yourself: ${verbList} (\`${cli} ${app.command} --help\`; never use it in the waking thread — use \`${cli} bot reply\`).`
      )
    } else if (app.ownerOnly) {
      availableCount += 1
      lines.push(
        `- ${app.label}: paired owner only via \`${cli} bot post --to owner\` when routed there.`
      )
    }
    const tagLine = TAG_LINES[source]
    if (tagLine) {
      lines.push(tagLine)
    }
  }
  if (availableCount >= 2) {
    lines.push(
      '- Multiple chat apps are connected: if a request does not name which app, ask your owner which one before posting; never guess.'
    )
  }
  return lines
}
