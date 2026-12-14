import { zhJa } from './locale-rule-entries.mjs'
export const CROSS_LOCALE_KEY_OVERRIDES = {
  // The live status describes ongoing reasoning; the composer option names the feature.
  'components.native-chat.status.thinking': {
    zh: '思考中',
    ja: '思考中',
    ko: '생각 중',
    fr: 'Réflexion en cours',
    es: 'Pensando'
  },
  'auto.components.feature.wall.WorkbenchAnimatedVisual.633a91e358': { zh: '思考中…' },
  'auto.components.GitLabItemDialog.4168eb2c51': zhJa('解决', '解決'),
  'auto.components.TaskPage.9cd11ba218': zhJa('Jira', 'Jira'),
  // ko/zh put the quoted query before the verb phrase; MT tends to move it after.
  'auto.components.settings.Settings.noSettingsFoundForQuery': {
    ko: '"{{value0}}"에 대한 설정을 찾을 수 없습니다.',
    zh: '找不到“{{value0}}”的设置'
  },
  'auto.components.settings.TasksPane.6b23a34f6d': zhJa('Jira', 'Jira'),
  'auto.components.settings.integrations.search.03a7b275be': zhJa('ADO', 'ADO'),
  'auto.components.settings.integrations.search.129fc59aa8': zhJa('Gitea', 'Gitea'),
  'auto.components.settings.integrations.search.20540996ef': zhJa('凭据', '認証情報'),
  'auto.components.settings.integrations.search.581844769a': zhJa('MR', 'MR'),
  'auto.components.settings.integrations.search.b40cbe5de4': zhJa('glab', 'glab'),
  'auto.components.settings.integrations.search.b79c21bd42': zhJa('GitHub', 'GitHub'),
  'auto.components.settings.integrations.search.c450244ad7': zhJa('集成', '連携'),
  'auto.components.settings.integrations.search.e1263dd748': zhJa('Jira', 'Jira'),
  'auto.components.sidebar.workspace.status.caebe3c10f': zhJa(
    'Conductor 评审',
    'Conductor レビュー'
  ),
  'auto.components.sidebar.worktree.list.groups.6798dc7c94': zhJa('评审中', 'レビュー中'),
  'auto.components.status.bar.WorkspaceSpaceCompactPanel.c361440dc0': zhJa('测试版', 'ベータ'),
  'auto.hooks.useSettingsNavigationMetadata.40d80bad8a': zhJa('测试版', 'ベータ'),
  // Issue/PR state picker; it sits beside 已关闭, so 进行中 is a different state.
  'auto.components.PullRequestPage.7b8f6bf6d8': {
    zh: '开放'
  },
  // This "Open" is the button that opens the config file, not an issue state.
  'auto.components.settings.McpConfigFileRow.e720c139cd': {
    zh: '打开'
  },
  // Terminal cursor-color group: the on-screen cursor, not the Cursor editor.
  'auto.components.settings.TerminalWindowSection.c9e1fdf42f': {
    ko: '커서',
    zh: '光标'
  },
  'auto.components.onboarding.ThemeStep.ab2a583a97': {
    ko: '커서',
    zh: '光标'
  },
  // Tailwind swatch labels: bare 天空 (the sky), 锌 and 空 (the metal, the sky) are not colors.
  'auto.components.sidebar.workspace.status.6437a8c253': zhJa('天蓝', '空色'),
  'auto.components.sidebar.workspace.status.caabd5ca85': {
    zh: '锌灰'
  },
  // "Open source file" is the verb "open" + "source file"; MT reads it as open-source software.
  'auto.components.editor.HtmlDocPreview.openSourceControl': {
    fr: 'Ouvrir le fichier source',
    ja: 'ソースファイルを開く',
    ko: '소스 파일 열기'
  },
  // Exit-code label, not the verb "leave"; matches mobile exitCode and setupExitCode.
  'components.native-chat.tool.exitCode': {
    fr: 'code de sortie {{value0}}'
  }
}
