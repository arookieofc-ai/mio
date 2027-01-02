import { getIntlLocale, translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export const CHAT_DEMO_FILE = 'auth.ts'
export const CHAT_DEMO_MODEL = 'Opus'
const FILE_SLOT = '\u0001'

export type ChatDemoToken = { text: string; link?: true }

export type ChatDemoCopy = {
  tabTitle: string
  prompt: string
  reply: ChatDemoToken[]
  flow: { name: string; arrow: string | null }[]
}

function chatDemoRevealTokens(text: string, intlLocale: string = getIntlLocale()): ChatDemoToken[] {
  const tokens: ChatDemoToken[] = []
  for (const { segment } of new Intl.Segmenter(intlLocale, { granularity: 'word' }).segment(text)) {
    const last = tokens.at(-1)
    if (last && !last.link && segment.trim() === '') {
      last.text += segment
    } else {
      tokens.push({ text: segment })
    }
  }
  return tokens
}

export function getChatDemoCopy(t: Translate = translate, intlLocale?: string): ChatDemoCopy {
  const [before, ...after] = t(
    'featureTips.chatUiHere.demoReply',
    'Login starts in {{file}}: the browser posts to /login, the server checks the password and creates a session, then redirects you to the app. Here’s the flow:',
    { file: FILE_SLOT }
  ).split(FILE_SLOT)
  return {
    tabTitle: t('featureTips.chatUiHere.demoTabTitle', 'Explain login'),
    prompt: t('featureTips.chatUiHere.demoPrompt', 'Map out how login works'),
    reply: [
      ...chatDemoRevealTokens(before, intlLocale),
      ...(after.length > 0
        ? [
            { text: CHAT_DEMO_FILE, link: true as const },
            ...chatDemoRevealTokens(after.join(''), intlLocale)
          ]
        : [])
    ],
    flow: [
      {
        name: t('featureTips.chatUiHere.demoBrowser', 'Browser'),
        arrow: t('featureTips.chatUiHere.demoPassword', 'password')
      },
      { name: '/login', arrow: '' },
      {
        name: t('featureTips.chatUiHere.demoSession', 'Session'),
        arrow: t('featureTips.chatUiHere.demoCookie', 'cookie')
      },
      { name: t('featureTips.chatUiHere.demoApp', 'App'), arrow: null }
    ]
  }
}
