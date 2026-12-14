import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

const SHARED_SEARCH_KEYWORDS = {
  notifications: () =>
    translateSearchKeyword(
      'auto.components.settings.notifications.search.ca8faa40d7',
      'notifications'
    ),
  agent: () =>
    translateSearchKeyword('auto.components.settings.notifications.search.7fa07e9600', 'agent'),
  sound: () =>
    translateSearchKeyword('auto.components.settings.notifications.search.dc7d7c07cd', 'sound')
}

export const getNotificationsPaneSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate(
      'auto.components.settings.notifications.search.25f58f061f',
      'Enable notifications'
    ),
    description: translate(
      'auto.components.settings.notifications.search.0534c76311',
      'Master switch for Mio desktop notifications.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.51ae2183e1',
        'desktop'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.72539aede4',
        'system'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.adbc3a0fcf',
        'native'
      )
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.db32fed5aa',
      'Agent task complete'
    ),
    description: translate(
      'auto.components.settings.notifications.search.10d83ef8dc',
      'Notify when a coding agent transitions from working to idle.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...SHARED_SEARCH_KEYWORDS.agent(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.5f7472d3fb',
        'complete'
      ),
      ...translateSearchKeyword('auto.components.settings.notifications.search.dd9d3e5f0f', 'idle'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.193e1f107c', 'task')
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.32f70cca40',
      'Agent needs input'
    ),
    description: translate(
      'auto.components.settings.notifications.search.c9b2b656e0',
      'Notify when a coding agent asks for permission or has a question.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...SHARED_SEARCH_KEYWORDS.agent(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.b8bf5471d1',
        'permission'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.5b9dafd570',
        'question'
      ),
      ...translateSearchKeyword('auto.components.settings.notifications.search.009548060d', 'input')
    ]
  },
  {
    title: translate('auto.components.settings.notifications.search.209323590a', 'Terminal bell'),
    description: translate(
      'auto.components.settings.notifications.search.d3f1c48677',
      'Notify when a background terminal emits a bell character.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.c638ae989d',
        'terminal'
      ),
      ...translateSearchKeyword('auto.components.settings.notifications.search.ae0487f8fd', 'bell'),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.a2ab73b325',
        'attention'
      )
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.gitlabTodosTitle',
      'GitLab to-dos'
    ),
    description: translate(
      'auto.components.settings.notifications.search.gitlabTodosDescription',
      'Notify when new pending GitLab to-dos arrive in the background.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...translateSearchKeyword('auto.components.settings.notifications.search.gitlab', 'gitlab'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.todos', 'todos'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.inbox', 'inbox'),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.mentions',
        'mentions'
      )
    ]
  },
  {
    title: translate('auto.components.settings.notifications.search.machines', 'Machines'),
    description: translate(
      'auto.components.settings.notifications.search.machinesDescription',
      'Choose which machines can show notifications on this computer, such as SSH machines or paired servers.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...translateSearchKeyword('auto.components.settings.notifications.search.host', 'host'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.remote', 'remote'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.ssh', 'ssh'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.mute', 'mute')
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.8eeee85a4f',
      'Suppress while focused'
    ),
    description: translate(
      'auto.components.settings.notifications.search.7247b97a31',
      'Avoid notifying when Mio is focused on the active worktree.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.a4c3b29a3c',
        'focused'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.fa60d8e4ab',
        'suppress'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.4ada6bfde9',
        'filtering'
      )
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.8517a2dd51',
      'Notification sound'
    ),
    description: translate(
      'auto.components.settings.notifications.search.c718793e95',
      'Choose the built-in, system, or local audio file Mio plays for desktop notifications.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...SHARED_SEARCH_KEYWORDS.sound(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.6e08f78315',
        'audio'
      ),
      ...translateSearchKeyword('auto.components.settings.notifications.search.5362074f19', 'mp3'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.57e34a31cd', 'wav'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.d16ae23645', 'ogg'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.6ecb8418cb', 'm4a'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.722face52f', 'aac'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.079c29aeb5', 'flac'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.3014ad1b8f', 'ding'),
      ...translateSearchKeyword('auto.components.settings.notifications.search.ef86a782cc', 'bong')
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.fe11c91724',
      'Notification volume'
    ),
    description: translate(
      'auto.components.settings.notifications.search.eeb6f77322',
      'Playback volume for non-system notification sounds.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...SHARED_SEARCH_KEYWORDS.sound(),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.d58b64dddf',
        'volume'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.notifications.search.ecdeff4993',
        'loudness'
      )
    ]
  },
  {
    title: translate('settings.notifications.perfNotices.disk.label', 'Disk almost full'),
    description: translate(
      'settings.notifications.perfNotices.disk.description',
      'Suggest cleaning up workspaces when your disk is almost full.'
    ),
    keywords: [
      ...translateSearchKeyword('settings.notifications.perfNotices.search.disk', 'disk'),
      ...translateSearchKeyword('settings.notifications.perfNotices.search.warning', 'warning')
    ]
  },
  {
    title: translate('settings.notifications.perfNotices.hiddenTabs.label', 'Hidden browser tabs'),
    description: translate(
      'settings.notifications.perfNotices.hiddenTabs.description',
      'Suggest Memory Saver when many hidden browser tabs stay loaded.'
    ),
    keywords: [
      ...translateSearchKeyword('settings.notifications.perfNotices.search.tabs', 'tabs'),
      ...translateSearchKeyword('settings.notifications.perfNotices.search.memory', 'memory')
    ]
  },
  {
    title: translate(
      'auto.components.settings.notifications.search.55ecae5b7e',
      'Send test notification'
    ),
    description: translate(
      'auto.components.settings.notifications.search.4e30b1925e',
      'Trigger a sample desktop notification using the native delivery path.'
    ),
    keywords: [
      ...SHARED_SEARCH_KEYWORDS.notifications(),
      ...translateSearchKeyword('auto.components.settings.notifications.search.aa288005c3', 'test')
    ]
  }
])
