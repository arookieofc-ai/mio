import path from 'node:path'

const HOSTED_REVIEW_BADGE_LABEL_COPY_PATH = path.join(
  'src',
  'shared',
  'source-control',
  'hosted-review',
  'hosted-review-badge-label-copy.ts'
)

// Copy both surfaces render; each resolves it in its own catalog through an injected translator.
const USAGE_STATUS_COPY_ROOT = path.join('src', 'shared', 'agent-usage', 'status-copy')
const AUTOMATION_SCHEDULE_COPY_PATH = path.join(
  'src',
  'shared',
  'automations',
  'scheduling',
  'automation-schedule-copy.ts'
)
const BROWSER_CERTIFICATE_COPY_PATH = path.join(
  'src',
  'shared',
  'browser',
  'certificate-trust',
  'browser-certificate-failure-match.ts'
)
const AGENT_CHAT_PERMISSION_MODE_PATH = path.join(
  'src',
  'shared',
  'agent-launch',
  'permissions',
  'agent-chat-permission-mode.ts'
)

// Desktop and mobile ship separate catalogs under one contract: same call shape, key rules and gates.
export const LOCALIZATION_SURFACES = {
  desktop: {
    localesDir: path.join('src', 'renderer', 'src', 'i18n', 'locales'),
    sourceRoots: [
      path.join('src', 'renderer', 'src'),
      path.join('src', 'main'),
      // Explore Mio shares one catalog with its English-only consumers.
      path.join('src', 'shared', 'feature-education', 'explore', 'agents-orchestration-steps.ts'),
      path.join('src', 'shared', 'feature-education', 'explore', 'feature-wall-tiles.ts'),
      path.join('src', 'shared', 'feature-education', 'explore', 'feature-wall-workflows.ts'),
      path.join('src', 'shared', 'feature-education', 'explore', 'review-steps.ts'),
      path.join('src', 'shared', 'feature-education', 'explore', 'workbench-steps.ts'),
      // Shared copy the desktop draws (the phone draws it too).
      path.join('src', 'shared', 'bots', 'bot-item-note-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-first-look-words.ts'),
      path.join('src', 'shared', 'bots', 'bot-failure-copy.ts'),
      path.join('src', 'shared', 'bots', 'bot-usage-limit-stop.ts'),
      path.join('src', 'shared', 'bots', 'bot-item-comment-wait.ts'),
      path.join('src', 'shared', 'connectors', 'connector-message-asker-view.ts'),
      path.join('src', 'shared', 'bots', 'bot-item-status-name.ts'),
      path.join('src', 'shared', 'bots', 'bot-look-around-every-label.ts'),
      path.join('src', 'shared', 'bots', 'bot-settings-row-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-share-flag-copy.ts'),
      path.join('src', 'shared', 'bots', 'bot-share-errors.ts'),
      path.join('src', 'shared', 'bots', 'bot-template-text.ts'),
      path.join('src', 'shared', 'bots', 'webhook-copy.ts'),
      path.join('src', 'shared', 'bots', 'bot-app-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-tool-draft.ts'),
      path.join('src', 'shared', 'bot-tools.ts'),
      path.join('src', 'shared', 'bot-tool-paste.ts'),
      path.join('src', 'shared', 'bot-tool-sign-in.ts'),
      AGENT_CHAT_PERMISSION_MODE_PATH,
      path.join('src', 'shared', 'agent-status', 'presentation', 'dashboard-snapshot.ts'),
      path.join('src', 'shared', 'plugins', 'plugin-display-text.ts'),
      path.join('src', 'shared', 'agent-session', 'journal', 'agent-journal-typed-by.ts'),
      path.join(
        'src',
        'shared',
        'agent-session',
        'requests',
        'agent-session-queued-message-wire.ts'
      ),
      path.join('src', 'shared', 'agent-session', 'chat-deletion', 'mio-chat-delete.ts'),
      path.join(
        'src',
        'shared',
        'agent-session',
        'lifecycle',
        'accounts',
        'agent-session-usage-account-label.ts'
      ),
      path.join('src', 'shared', 'text', 'prompt-hidden-characters.ts'),
      HOSTED_REVIEW_BADGE_LABEL_COPY_PATH,
      USAGE_STATUS_COPY_ROOT,
      BROWSER_CERTIFICATE_COPY_PATH,
      AUTOMATION_SCHEDULE_COPY_PATH
    ],
    runtimeRequiredPath: path.join('src', 'renderer', 'src', 'i18n', 'en-runtime-required.json'),
    // Desktop runtimes load built-in catalogs as-is; plural forms CLDR adds beyond `_other` are committed.
    fillsPluralForms: true,
    syncCatalogCommand: 'pnpm run sync:localization-catalog',
    syncRuntimeCatalogCommand: 'pnpm run sync:localization-runtime-catalog'
  },
  mobile: {
    localesDir: path.join('mobile', 'src', 'i18n', 'locales'),
    sourceRoots: [
      path.join('mobile', 'app'),
      path.join('mobile', 'src'),
      path.join('mobile', 'web-entry'),
      // Shared copy helpers the phone draws, so its catalog keeps their plural families.
      path.join('src', 'shared', 'bots', 'bot-chat-tree.ts'),
      path.join('src', 'shared', 'bots', 'bot-memory-updated-note.ts'),
      path.join('src', 'shared', 'bots', 'bot-sidebar-tree.ts'),
      path.join('src', 'shared', 'bots', 'bot-chat-tree-view.ts'),
      path.join('src', 'shared', 'bots', 'bot-row-line.ts'),
      path.join('src', 'shared', 'bots', 'bot-usage-limit-stop.ts'),
      path.join('src', 'shared', 'bots', 'bot-item-comment-wait.ts'),
      path.join('src', 'shared', 'bots', 'bot-item-note-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-first-look-words.ts'),
      path.join('src', 'shared', 'bots', 'bot-failure-copy.ts'),
      path.join('src', 'shared', 'bots', 'bot-item-status-name.ts'),
      path.join('src', 'shared', 'bots', 'bot-look-around-every-label.ts'),
      path.join('src', 'shared', 'bots', 'bot-settings-row-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-share-flag-copy.ts'),
      path.join('src', 'shared', 'bots', 'bot-share-errors.ts'),
      path.join('src', 'shared', 'bots', 'bot-template-text.ts'),
      path.join('src', 'shared', 'bots', 'webhook-copy.ts'),
      path.join('src', 'shared', 'bots', 'bot-group-remote-ask-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-app-lines.ts'),
      path.join('src', 'shared', 'bots', 'bot-tool-draft.ts'),
      path.join('src', 'shared', 'bot-tools.ts'),
      path.join('src', 'shared', 'bot-tool-sign-in.ts'),
      AGENT_CHAT_PERMISSION_MODE_PATH,
      path.join('src', 'shared', 'connectors', 'connector-message-asker-view.ts'),
      path.join('src', 'shared', 'agent-session', 'journal', 'agent-journal-typed-by.ts'),
      path.join(
        'src',
        'shared',
        'agent-session',
        'requests',
        'agent-session-queued-message-wire.ts'
      ),
      path.join('src', 'shared', 'agent-session', 'chat-deletion', 'mio-chat-delete.ts'),
      path.join(
        'src',
        'shared',
        'agent-session',
        'lifecycle',
        'accounts',
        'agent-session-usage-account-label.ts'
      ),
      path.join('src', 'shared', 'text', 'prompt-hidden-characters.ts'),
      HOSTED_REVIEW_BADGE_LABEL_COPY_PATH,
      USAGE_STATUS_COPY_ROOT,
      BROWSER_CERTIFICATE_COPY_PATH,
      AUTOMATION_SCHEDULE_COPY_PATH
    ],
    runtimeRequiredPath: path.join('mobile', 'src', 'i18n', 'en-runtime-required.json'),
    syncCatalogCommand: 'pnpm run sync:mobile-localization',
    syncRuntimeCatalogCommand: 'pnpm run sync:mobile-localization'
  }
}

export function readLocalizationSurface(argv) {
  const index = argv.indexOf('--surface')
  const name = index === -1 ? 'desktop' : argv[index + 1]
  const surface = Object.hasOwn(LOCALIZATION_SURFACES, name) ? LOCALIZATION_SURFACES[name] : null
  if (!surface) {
    throw new Error(`Unknown localization surface: ${String(name)}`)
  }
  return surface
}
