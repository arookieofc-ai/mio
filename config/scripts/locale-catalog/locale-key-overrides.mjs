import { cjk } from './locale-rule-entries.mjs'
import { mergeLocaleKeyOverrides } from './locale-key-override-merge.mjs'

// Key-specific overrides from high-visibility UI audit (P0/P1/P2).
// Why: some fixes depend on full key context, not English value alone.
const BASE_LOCALE_KEY_OVERRIDES = {
  // "Open in" is a submenu header for "open in <app>"; bare で開く reads as broken JP.
  'auto.components.sidebar.WorktreeOpenInMenu.8009ab69a6': { ja: 'アプリで開く' },
  // "Assigned to me" filter; the MT past-passive 割り当てられました reads as a sentence, not a filter label.
  'auto.components.TaskPage.94f0339621': { ja: '私に割り当てられた Issue' },
  // aria-label describing the assignee picker state; the past-passive sentence reads oddly for a static label.
  'auto.components.TaskPage.bb63046423': { ja: '{{value0}} に割り当て済み' },
  // Bare "Cursor" terminal/theme settings = on-screen カーソル, not the Cursor product.
  'auto.components.settings.TerminalWindowSection.c9e1fdf42f': { ja: 'カーソル' },
  'auto.components.onboarding.ThemeStep.ab2a583a97': { ja: 'カーソル' },
  // File-row "Duplicate" is the action, and it sits beside "Copy" (复制) in the same menu; keyed
  // because the skills-dialog chip shares the English string but reads as a noun. The French
  // noun "Doublon" has the same problem.
  'auto.components.right.sidebar.FileExplorerRow.0fec99bfd7': { zh: '创建副本', fr: 'Dupliquer' },
  'menu.reportCrash': cjk('크래시 신고...', '报告崩溃...', 'クラッシュを報告...'),
  'menu.showMobileButton': cjk(
    'Mio 모바일 버튼 표시',
    '显示 Mio Mobile 按钮',
    'Mio Mobile ボタンを表示'
  ),
  'menu.toggleLeftSidebar': cjk(
    '왼쪽 사이드바 표시/숨기기',
    '显示/隐藏左侧边栏',
    '左サイドバーの表示/非表示'
  ),
  'menu.toggleRightSidebar': cjk(
    '오른쪽 사이드바 표시/숨기기',
    '显示/隐藏右侧边栏',
    '右サイドバーの表示/非表示'
  ),
  'menu.openWorktreePalette': cjk(
    '워크트리 팔레트 열기',
    '打开工作树面板',
    'ワークツリーパレットを開く'
  ),
  'menu.exploreMio': cjk('Mio 둘러보기', '探索 Mio', 'Mio を探索'),
  'worktreeJumpPalette.matchLabel.issue': cjk('이슈', '议题', 'Issue'),
  'worktreeJumpPalette.matchLabel.comment': cjk('댓글', '评论', 'コメント'),
  'auto.hooks.useSettingsNavigationMetadata.13241992bd': cjk('일반', '通用', '一般'),
  'auto.hooks.useSettingsNavigationMetadata.93d88d20bf': cjk('외관', '外观', '外観'),
  'auto.hooks.useSettingsNavigationMetadata.1cd25673df': cjk('모바일', '移动端', 'モバイル'),
  'auto.hooks.useSettingsNavigationMetadata.6a50cdcd7c': cjk('음성', '语音', '音声'),
  'auto.hooks.useSettingsNavigationMetadata.580a04cd81': cjk('고급', '高级', '詳細設定'),
  'auto.hooks.useSettingsNavigationMetadata.225071c560': cjk('실험적', '实验性', '実験的機能'),
  'auto.hooks.useSettingsNavigationMetadata.b35e92364b': cjk(
    '컴퓨터 사용',
    '计算机控制',
    'コンピュータ操作'
  ),
  'auto.hooks.useSettingsNavigationMetadata.94295ebfb3': cjk('단축키', '快捷键', 'ショートカット'),
  'auto.hooks.useSettingsNavigationMetadata.ded9e9032f': cjk(
    '온보딩 체크리스트',
    '入门清单',
    'オンボーディングチェックリスト'
  ),
  'auto.hooks.useSettingsNavigationMetadata.3618579df6': cjk(
    '개인정보 및 텔레메트리',
    '隐私与遥测',
    'プライバシーとテレメトリ'
  ),
  'auto.hooks.useSettingsNavigationMetadata.65b19f5bde': cjk(
    '플로팅 워크스페이스',
    '浮动工作区',
    'フローティングワークスペース'
  ),
  'auto.hooks.useSettingsNavigationMetadata.2b043783ef': cjk('연동', '集成', '連携'),
  'auto.components.settings.Settings.9abb9be3bc': cjk('설정 시작', '初始设置', 'セットアップ'),
  'auto.components.settings.SettingsSidebar.dbceaa8840': cjk('설정 검색', '搜索设置', '設定を検索'),
  'auto.components.settings.SettingsSidebar.60f8a673a7': cjk(
    '앱으로 돌아가기',
    '返回应用',
    'アプリに戻る'
  ),
  'auto.components.settings.SettingsSidebar.82db1b7de4': cjk(
    '온보딩 체크리스트, {{value0}}/{{value1}} 완료. 설정 가이드 보기.',
    '入门清单，已完成 {{value0}}/{{value1}}。显示设置指南',
    'オンボーディングチェックリスト、{{value0}}/{{value1}} 完了。セットアップガイドを表示。'
  ),
  'auto.components.settings.ShortcutFilterRail.02dc7d4251': cjk(
    '단축키 검색',
    '搜索快捷键',
    'ショートカットを検索'
  ),
  'auto.components.settings.ShortcutBindingRow.6a7848fdac': cjk(
    '단축키 입력 대기 중',
    '正在录制快捷键',
    'ショートカットを記録中'
  ),
  'auto.components.FirstLaunchBanner.fc5cc29955': cjk('거부', '退出', 'オプトアウト'),
  'auto.components.FirstLaunchBanner.94cc673726': cjk('확인', '知道了', '了解'),
  'auto.components.GitHubItemDialog.726db41722': cjk(
    '워크스페이스 열기',
    '打开工作区',
    'ワークスペースを開く'
  ),
  'auto.components.GitHubItemDialog.a459866967': cjk(
    'PR에 연결된 워크스페이스 재개',
    '恢复关联 PR 的工作区',
    'PR に紐づくワークスペースを再開'
  ),
  'auto.components.PullRequestItemDialog.67d881244c': cjk(
    'PR에 연결된 워크스페이스 재개',
    '恢复关联 PR 的工作区',
    'PR に紐づくワークスペースを再開'
  ),
  'auto.components.GitHubItemDialog.ab050dffec': cjk('닫힘', '已关闭', 'クローズ'),
  'auto.components.GitHubItemDialog.dc1ca081a8': cjk('열림', '开放', 'オープン'),
  'auto.components.tab.bar.TabBarCreateEntry.b27864279e': cjk(
    '에이전트 실행',
    '启动智能体',
    'Agent を起動'
  ),
  'auto.components.sidebar.SidebarNav.c39ab10000': cjk(
    'Linear 작업 열기',
    '打开 Linear 任务',
    'Linear タスクを開く'
  ),
  // Onboarding pill beside Mio Mobile: "New" marks a new feature, not a create action.
  'auto.components.sidebar.SidebarNav.c86d83b5c3': cjk('신규', '新功能', '新機能'),
  // The worktree cards notice badge marks a new feature too.
  'sidebar.worktreeCardsUpdateNotice.newLabel': { zh: '新功能' },
  // Automation status: "Active" means enabled, not the generic "current" (当前).
  'auto.components.automations.listGroups.active': { zh: '已启用' },
  'auto.components.automations.AutomationDetail.active': { zh: '已启用' },
  'auto.components.automations.ExternalAutomationManagers.b3feba84c7': { zh: '已启用' },
  'bots.settingsPage.active': { zh: '已启用' },
  'settings.bots.active': { zh: '已启用' },
  'settings.bots.tools.sourcePlaceholder': { zh: 'https://… 或 npx …' },
  // Bots: "Next" labels the next run time; "New" badges an unseen chat or a just-added install.
  'bots.automations.next': { zh: '下次运行', ja: '次回', ko: '다음 실행' },
  'bots.chats.newTag': { zh: '新' },
  'bots.github.setup.new': { zh: '新增' },
  // Bots: "Review" opens items, an access request, a finished setup or a tidy-up, not a code review (评审).
  'bots.hover.review': { zh: '查看' },
  'bots.accessRequest.review': { zh: '审核' },
  'bots.github.pill.review': { zh: '查看' },
  'settings.bots.tidyUp.review': { zh: '查看' },
  'auto.components.sidebar.SidebarSettingsHelpMenu.eb9884e55b': cjk(
    'Discord',
    'Discord',
    'Discord'
  ),
  'auto.components.sidebar.SidebarSettingsHelpMenu.ad3d3ed7f1': cjk(
    'Mio 다시 시작',
    '重启 Mio',
    'Mio を再起動'
  ),
  'auto.components.sidebar.workspace.status.5f9ca31a84': cjk('대기 중', '等待中', '待機中'),
  'auto.components.sidebar.SidebarWorkspaceFilterSection.ed1611b65b': cjk(
    '절전 중인 항목 숨기기',
    '隐藏休眠项',
    'スリープ中を非表示'
  ),
  'auto.components.status.bar.ResourceUsageStatusSegment.41ae4fa725': cjk(
    '종료 중…',
    '正在结束…',
    '終了中…'
  ),
  'auto.components.status.bar.ResourceUsageStatusSegment.53dd5560ae': cjk(
    'Mio 축소',
    '折叠 Mio',
    'Mio を折りたたむ'
  ),
  'auto.components.settings.ManageSessionKillDialog.d3dba51b15': cjk(
    '종료 중…',
    '正在结束…',
    '終了中…'
  ),
  'auto.components.settings.terminal.search.920573d65b': cjk('모두 종료', '全部结束', 'すべて終了'),
  'auto.components.settings.AgentsPane.2e45ca29b6': cjk('명령', '命令', 'コマンド'),
  'auto.components.settings.AgentsPane.1c9a9679ec': cjk(
    '{{value0}} 사용 가능 여부',
    '{{value0}} 可用性',
    '{{value0}} の利用可否'
  ),
  'auto.components.settings.AgentsPane.ed3e110e61': cjk('감지됨', '已检测', '検出済み'),
  'auto.components.settings.AgentsPane.e8da2af684': cjk('설치 가능', '可安装', 'インストール可能'),
  'auto.components.settings.AppearancePane.7d26ccabe8': cjk('다크', '深色', 'ダーク'),
  'auto.components.settings.PrivacyDiagnosticBundleControls.2801d4ce22': cjk(
    '참조 ID 복사',
    '复制参考 ID',
    '参照 ID をコピー'
  ),
  'auto.components.settings.ComputerUsePane.bf51e4a542': cjk(
    'USB 장치',
    'USB 设备',
    'USB デバイス'
  ),
  'auto.components.settings.OrchestrationSkillAgentCoverage.ffe13e36fb': cjk(
    '누락',
    '缺失',
    '不足'
  ),
  'auto.components.settings.GitPane.eec3995dc6': cjk(
    'Git AI Author',
    'Git AI Author',
    'Git AI Author'
  ),
  'auto.components.settings.AutoRenameBranchFromWorkSetting.1626524572': cjk(
    'Nautilus',
    'Nautilus',
    'Nautilus'
  ),
  'auto.components.settings.Settings.8bd117d669': cjk('인터페이스', '界面', 'インターフェース'),
  'auto.components.settings.SettingsThemePicker.9119fb2268': cjk('현재', '当前', '現在'),
  'auto.components.settings.SettingsThemePicker.4e11f87ca6': cjk('표시 중', '显示中', '表示中'),
  'auto.components.editor.RichMarkdownSlashMenu.550189b06c': cjk(
    '블록 검색',
    '搜索块',
    'ブロックを検索'
  ),
  'auto.components.TaskPage.eec0c5c079': cjk('검색...', '搜索...', '検索…'),
  'auto.web.WebConnect.e3bcd082ac': cjk('Mio에 연결', '连接到 Mio', 'Mio に接続'),
  'auto.App.caea5b51b9': cjk('지금 다시 시작', '立即重启', '今すぐ再起動'),
  'settings.appearance.statusBar.kimiToggleDescription': cjk(
    '활성 워크스페이스의 Kimi 구독 사용량을 표시합니다.',
    '显示当前工作区的 Kimi 订阅使用情况',
    'アクティブなワークスペースの Kimi サブスクリプション使用状況を表示します。'
  ),
  'auto.components.mobile.MobileHero.cd4e5e816f': cjk(
    '주머니 속의 워크스페이스.',
    '你的工作区就在你的口袋里',
    'ワークスペースをポケットに。'
  ),
  'auto.components.GitHubItemDialog.dbe5e2448e': cjk(
    'PR이 병합되었습니다',
    '拉取请求已合并',
    'PR がマージされました'
  ),
  'auto.components.PullRequestPage.c57873d721': cjk(
    'PR이 병합되었습니다',
    '拉取请求已合并',
    'PR がマージされました'
  ),
  'auto.components.TaskPage.a161925adc': cjk(
    'PR이 병합되었습니다',
    '拉取请求已合并',
    'PR がマージされました'
  ),
  'auto.components.JiraIssueWorkspace.857bd2f88f': cjk(
    '선택한 이슈를 미리보기하고, 편집하고, 작업을 시작하세요.',
    '预览、编辑并从选定的议题开始工作',
    '選択したイシューをプレビュー・編集し、そこから作業を開始します。'
  ),
  'auto.components.LinearIssueWorkspace.ad5dec37b7': cjk(
    '선택한 이슈를 미리보기하고, 편집하고, 작업을 시작하세요.',
    '预览、编辑并从选定的议题开始工作',
    '選択したイシューをプレビュー・編集し、そこから作業を開始します。'
  ),
  'auto.components.TaskPage.67662ade50': cjk('프로젝트 이슈', '项目议题', 'プロジェクトのイシュー'),
  'auto.components.TaskPage.618107fab3': cjk(
    '선택한 팀과 일치하는 가져온 이슈가 없습니다',
    '没有获取到与所选团队匹配的议题',
    '選択したチームと一致する取得済みイシューはありません'
  ),
  'auto.components.TaskPage.1e1b2ad8f2': cjk(
    '이 이슈를 등록하기 전에 프로젝트 워크스페이스에서 팀을 선택하세요.',
    '在提交此议题之前，请从项目工作区选择一个团队',
    'このイシューを登録する前に、プロジェクトワークスペースからチームを選択してください。'
  ),
  'auto.components.TaskPage.94d900518d': cjk(
    '선택한 사전 설정과 일치하는 이슈가 없습니다.',
    '没有与所选预设匹配的议题',
    '選択したプリセットに一致するイシューはありません。'
  ),
  'auto.components.linear.project.view.surfaces.3ad562bdf4': cjk(
    '범위가 지정된 이슈',
    '范围议题',
    'スコープされたイシュー'
  ),
  'auto.components.linear.project.view.surfaces.7616c986c6': cjk(
    '{{value0}} 이슈 열기',
    '打开 {{value0}} 议题',
    '{{value0}} イシューを開く'
  ),
  'auto.components.sidebar.SidebarFeedbackDialog.d245c4ef6c': cjk(
    'GitHub 이슈',
    'GitHub 议题',
    'GitHub イシュー'
  ),
  'auto.components.settings.CommitMessageAiPane.4f722a5f53': cjk(
    '사용자 지정 명령을 선택하는 커밋 메시지, PR 및 브랜치 이름 레시피에서 사용됩니다. 명령 입력을 인수로 넘기려면 명령에',
    '由选择自定义命令的提交消息、拉取请求和分支名称配方使用。使用',
    'カスタムコマンドを選択するコミットメッセージ、PR、ブランチ名のレシピで使用されます。使用'
  ),
  'auto.components.settings.AgentsPane.9bccf48906': cjk(
    '에이전트 위치',
    '智能体位置',
    'Agent の場所'
  ),
  'auto.components.sidebar.SidebarNav.e518f544b1': cjk(
    '감지된 에이전트 없음',
    '未检测到智能体',
    'Agent が検出されません'
  ),
  'auto.components.onboarding.OnboardingFlow.04ae28d8ca': cjk(
    '몇 시간 내내 보고 싶은 테마를 선택하세요.',
    '选择你想盯着看几个小时的主题',
    '何時間も眺めていたくなるテーマを選んでください。'
  ),
  'auto.components.GitLabItemDialog.e089f62594': cjk(
    'MR !{{value0}}을(를) 병합했습니다.',
    '合并 MR !{{value0}}',
    'MR をマージしました !{{value0}}'
  ),
  'auto.components.right.sidebar.source.control.primary.action.3d5dccef0b': cjk(
    '커밋할 것이 없습니다. PR은 이미 병합되었습니다.',
    '没有可提交的内容。PR 已合并',
    'コミットするものはありません。PR はすでにマージされています。'
  ),
  'auto.components.settings.integrations.search.16a486a49d': cjk(
    'Linear에 연결해 이슈를 탐색하고 연결합니다.',
    '连接 Linear 以浏览和链接议题',
    'Linear に接続してイシューを参照し、リンクします。'
  ),
  'menu.showTitlebarAppName': cjk(
    '제목 표시줄 앱 이름 표시',
    '显示标题栏应用名称',
    'タイトルバーのアプリ名を表示'
  ),
  'auto.App.e81217c1b7': cjk('앱 이름 숨기기', '隐藏应用名称', 'アプリ名を非表示'),
  'auto.lib.fix.checks.agent.launch.9f00d7df0c': cjk(
    '체크 수정 프롬프트가 비어 있습니다. 소스 제어 AI 설정을 업데이트하세요.',
    '检查提示为空。请更新源代码管理 AI 设置',
    'チェック プロンプトが空です。ソース管理 AI 設定を更新してください。'
  ),
  'auto.components.TaskPage.2af3ab5c58': cjk(
    'Linear에서 열 팀을 하나 선택하세요',
    '选择一个团队在 Linear 中打开',
    'Linear で開くチームを 1 つ選択'
  ),
  'auto.components.TaskPage.8964184a8b': cjk('Linear 새로고침', '刷新 Linear', 'Linear を更新'),
  'auto.components.TaskPage.6775c05483': cjk(
    'Linear 상태를 업데이트할 수 없습니다',
    '无法更新 Linear 状态',
    'Linear の状態を更新できません'
  ),
  'auto.components.TaskPage.25ff84769a': cjk(
    '이 Linear 컨텍스트와 일치하는 이슈가 없습니다.',
    '没有议题与此 Linear 上下文匹配',
    'この Linear コンテキストに一致するイシューはありません。'
  ),
  'auto.components.GitHubItemDialog.8c45901789': cjk(
    '리뷰어 요청 {{value0}}',
    '请求评审人 {{value0}}',
    'レビュアーをリクエスト {{value0}}'
  ),
  'auto.components.GitHubItemDialog.fedc09eeb9': cjk(
    '리뷰 요청 취소 {{value0}}',
    '取消请求评审人 {{value0}}',
    'レビュアーのリクエストを取り消す {{value0}}'
  ),
  'auto.components.TaskPage.be8cf68d9f': cjk('이슈 보기', '查看议题', 'イシューを表示'),
  'auto.components.mobile.MobilePage.e17393c6a3': cjk(
    '전화 미리보기',
    '手机预览',
    'スマートフォンプレビュー'
  ),
  'auto.components.editor.EditorContent.e4b074749d': cjk('머리말', '前言', 'フロントマター'),
  'auto.components.editor.MarkdownPreview.2b2b31382c': cjk('머리말', '前言', 'フロントマター'),
  'auto.components.github.pr.merge.state.bf5e4c6c92': cjk('차단됨', '已阻塞', 'ブロック中'),
  'auto.components.sidebar.workspace.status.93ac840dcb': cjk('차단됨', '已阻塞', 'ブロック中'),
  'auto.components.sidebar.workspace.status.6c1efa2cf8': cjk('검토 중', '评审中', 'レビュー中'),
  'auto.components.sidebar.workspace.status.409528031f': cjk('검토', '评审', 'レビュー'),
  'auto.components.UpdateCard.actionBadge': cjk('작업', '操作', '操作'),
  'auto.components.settings.GitPane.b559bf9899': cjk('예: feature', '例如 feature', '例: feature'),
  'auto.components.mobile.slides.TerminalSlide.985373052e': cjk(
    '휴대폰 모드로 전환',
    '切换到手机模式',
    'スマートフォンモードに切り替え'
  ),
  // Port forwarding "Forward" is 転送, not the browser-navigation 進む.
  'auto.components.right.sidebar.PortsPanel.c9d106547a': { ja: '転送' },
  // Browser Back uses Retour, not anatomy Dos; ssh search token stays Latin, not Chut.
  'browser.navigation.back': { fr: 'Retour' },
  'auto.components.settings.browser.search.sshWorkspaceRouting.ssh': { fr: 'ssh' },
  // Worktree badge: stand-alone 主要な leaves the adnominal な dangling — align with the Tooltip's プライマリ.
  'auto.components.sidebar.WorktreeCard.7d517f82e2': { ja: 'プライマリ' },
  'auto.components.WorktreeJumpPalette.739bda980c': { ja: 'プライマリ' },
  // "Dismiss" on a bot's create offer is sent to the bot as the owner's reply, so it reads 忽略, not 关闭.
  'components.native-chat.offerCard.dismiss': { zh: '忽略' },
  // Bot statuses read as states (已完成), not the imperative button word 完成.
  'bots.items.status.done': { zh: '已完成' },
  'bots.webhooks.calls.completed': { zh: '已完成' },
  'bots.googleSetup.progress.done': { zh: '已完成' },
  'featureTips.botsTeammate.agentDone': { zh: '已完成' },
  // Dismissing an Up next suggestion ignores it; the webhook's Checks are its signature checks.
  'bots.upNext.dismiss': { zh: '忽略' },
  'bots.webhooks.checksLabel': { zh: '验证' }
}

export const LOCALE_KEY_OVERRIDES = mergeLocaleKeyOverrides(BASE_LOCALE_KEY_OVERRIDES)
