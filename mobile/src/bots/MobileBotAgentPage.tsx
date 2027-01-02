// Agent and model: the agents this bot's computer can run; switching asks first, as the desktop does,
// because it changes the bot’s default agent for new work.
import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { RotateCcw } from 'lucide-react-native'
import { isBotAgent, type BotAgent } from '../../../src/shared/bot-types'
import {
  botLaunchFromChoices,
  botLaunchWithPicks,
  type BotLaunch
} from '../../../src/shared/bots/bot-launch'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { ConfirmContent } from '../components/sheets/ConfirmModal'
import { ListRow } from '../components/list/ListGroup'
import {
  CheckRow,
  ChoiceRows,
  DrillRow
} from '../host-screen/workspace-options/workspace-option-rows'
import { useBackClaim } from '../navigation/use-back-claim'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsSection } from '../settings/settings-screen-frame'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { SheetBot } from './bot-sheet-operations'
import { botAgentLabel } from './mobile-bot-sheet-copy'
import { useNewBotAgentChoices } from './MobileNewBotPickers'
import { useBotModelChoices } from './use-bot-model-choices'

export function MobileBotAgentPage(props: {
  bot: SheetBot
  client: RpcClient | null
  disabled: boolean
  online: boolean
  banner: ReactNode
  onBack: { label: string; onPress: () => void }
  /** Saves the new agent; its old launch belongs to the old agent, so it goes too. */
  onSwitch: (agent: BotAgent) => Promise<void>
  /** Saves its model and options; null goes back to the chat defaults. */
  onLaunch: (launch: BotLaunch | null) => void
}) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const { bot } = props
  const choices = useNewBotAgentChoices(props.client)?.agents ?? null
  const [switching, setSwitching] = useState<BotAgent | null>(null)
  const [picking, setPicking] = useState<'model' | 'effort' | null>(null)
  const modelChoices = useBotModelChoices(props.client, props.online, bot)
  useBackClaim(
    picking || switching
      ? () => {
          setPicking(null)
          setSwitching(null)
          return true
        }
      : null
  )
  const { model, modelId, effort } = modelChoices ?? {}
  const pick = (optionId: 'model' | 'effort', value: string) => {
    setPicking(null)
    const pickedModel = optionId === 'model' ? value : modelId
    // With no model known, an effort is kept on its own rather than adopting a model.
    const launch = pickedModel
      ? botLaunchWithPicks(bot.agent, bot.launch, [{ modelId: pickedModel, optionId, value }])
      : botLaunchFromChoices({ options: { ...bot.launch?.options, [optionId]: value } })
    if (launch && JSON.stringify(launch) !== JSON.stringify(bot.launch)) {
      props.onLaunch(launch)
    }
  }
  if (picking && modelChoices) {
    return (
      <>
        <SheetHeader
          title={
            picking === 'model'
              ? t('bots.settings.model', 'Model')
              : t('bots.settings.effort', 'Effort')
          }
          onBack={{
            label: t('bots.settings.backToAgent', 'Back to Agent and model'),
            onPress: () => setPicking(null)
          }}
        />
        {props.banner}
        {picking === 'model' ? (
          <ChoiceRows
            choices={modelChoices.models.map((choice) => ({
              id: choice.id,
              label: choice.label,
              ...(choice.description ? { description: choice.description } : {})
            }))}
            selected={model?.id ?? modelId ?? ''}
            disabled={props.disabled}
            onSelect={(id) => pick('model', id)}
          />
        ) : effort ? (
          <ChoiceRows
            choices={effort.option.kind.choices.map((choice) => ({
              id: choice.value,
              label: choice.label
            }))}
            selected={effort.value}
            disabled={props.disabled}
            onSelect={(value) => pick('effort', value)}
          />
        ) : null}
      </>
    )
  }
  if (switching) {
    const agent = botAgentLabel(switching)
    return (
      <ConfirmContent
        title={t('bots.agentSwitch.title', 'Switch {{name}} to {{agent}}?', {
          name: bot.name,
          agent
        })}
        details={<AgentSwitchDetails agent={switching} />}
        confirmLabel={t('bots.agentSwitch.action', 'Switch to {{agent}}', { agent })}
        onCancel={() => setSwitching(null)}
        onConfirm={() => void props.onSwitch(switching)}
      />
    )
  }
  // The current agent stays listed while the computer answers, and if it no longer offers it.
  const current = isBotAgent(bot.agent) ? [bot.agent] : []
  const agents: readonly BotAgent[] =
    choices && current.every((agent) => choices.includes(agent))
      ? choices
      : [...current, ...(choices ?? []).filter((agent) => agent !== bot.agent)]
  return (
    <>
      <SheetHeader
        title={t('bots.settings.agentAndModel', 'Agent and model')}
        onBack={props.onBack}
      />
      {props.banner}
      <SettingsSection title={t('bots.settings.agent', 'Agent')} first radioGroup>
        {agents.map((agent) => (
          <CheckRow
            key={agent}
            label={botAgentLabel(agent)}
            radio
            checked={agent === bot.agent}
            disabled={props.disabled}
            onPress={() => {
              if (agent !== bot.agent) {
                setSwitching(agent)
              }
            }}
          />
        ))}
      </SettingsSection>
      {modelChoices && modelChoices.models.length > 0 ? (
        <SettingsSection
          title={botAgentLabel(bot.agent)}
          footer={
            bot.launch ? undefined : t('bots.settings.usingChatDefault', 'Using your chat default.')
          }
        >
          <DrillRow
            label={t('bots.settings.model', 'Model')}
            value={model?.label ?? modelId ?? t('bots.settings.modelDefault', 'Default')}
            disabled={props.disabled}
            onPress={() => setPicking('model')}
          />
          {effort ? (
            <DrillRow
              label={t('bots.settings.effort', 'Effort')}
              value={
                effort.option.kind.choices.find((choice) => choice.value === effort.value)?.label ??
                effort.value
              }
              disabled={props.disabled}
              onPress={() => setPicking('effort')}
            />
          ) : null}
        </SettingsSection>
      ) : null}
      {bot.launch ? (
        <SettingsSection>
          <ListRow
            leading={<RotateCcw size={18} color={colors.textPrimary} />}
            title={t('bots.settings.useChatDefaults', 'Use chat defaults')}
            disabled={props.disabled}
            onPress={() => props.onLaunch(null)}
          />
        </SettingsSection>
      ) : null}
    </>
  )
}

// Stands in for the agent so its mark can sit beside its name.
const AGENT_SLOT = '\uFFFC'

function AgentSwitchDetails({ agent }: { agent: BotAgent }) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const label = botAgentLabel(agent)
  const [before, after] = t(
    'bots.agentSwitch.homeChatContinuesOn',
    'Home Chat continues on {{agent}} from the next turn. The current reply can finish.',
    { agent: AGENT_SLOT }
  ).split(AGENT_SLOT)
  const bullet = (content: ReactNode) => (
    <View style={styles.item}>
      <View style={styles.dot} />
      <Text style={styles.itemText}>{content}</Text>
    </View>
  )
  return (
    <View style={styles.groups}>
      <View>
        <Text style={styles.label}>{t('bots.agentSwitch.changesHeading', 'Changes')}</Text>
        {bullet(
          <>
            {after === undefined ? `${before} ` : before}
            <View style={styles.mark}>
              <MobileAgentIcon agentId={agent} size={14} />
            </View>
            {/* Word joiner: the mark never wraps away from the name. */}
            {`\u2060${label}`}
            {after}
          </>
        )}
        {bullet(
          t('bots.agentSwitch.newChatsUse', 'New chats and automations use {{agent}}', {
            agent: label
          })
        )}
      </View>
      <View>
        <Text style={styles.label}>{t('bots.agentSwitch.staysSameHeading', 'Stays the same')}</Text>
        {bullet(t('bots.agentSwitch.keptItems', 'Soul, memory, skills, tools and connectors'))}
        {bullet(
          t('bots.agentSwitch.otherChatsKeep', 'Other chats and Slack threads keep their agent')
        )}
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  // On the title's edge, like the message it replaces.
  groups: { paddingHorizontal: spacing.lg, marginTop: spacing.md, gap: spacing.md },
  label: { fontSize: typography.metaSize, fontWeight: '600', color: colors.textMuted },
  item: { flexDirection: 'row', alignItems: 'flex-start', marginTop: spacing.xs },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
    marginTop: 8,
    marginLeft: spacing.xxs,
    marginRight: spacing.sm
  },
  itemText: { fontSize: typography.bodySize, color: colors.textPrimary, flexShrink: 1 },
  mark: { paddingRight: spacing.xs, transform: [{ translateY: 2 }] }
}))
