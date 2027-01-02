// An agent's automation, edited as on the desktop: its name and prompt, the agent it runs as, When,
// its events (changed by chatting with the agent), where it runs and where its results go.
import { Text, View } from 'react-native'
import { Zap } from 'lucide-react-native'
import type { AutomationOwnerPrecondition } from '../../../src/shared/automations/ownership/automation-owner-precondition'
import type { AutomationEventSource } from '../../../src/shared/automation-event-triggers'
import { botEventsHaveThreads } from '../../../src/shared/automations/bot-automation-target-edit'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { FieldTextInput } from '../components/composer-input/FieldTextInput'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { MobileBotAvatar } from '../bots/MobileBotAvatar'
import { mobileBotAvatarSource } from '../bots/host-bot-row-facts'
import type { PhoneBot } from '../bots/host-bots-operations'
import { eventLabel } from '../bots/mobile-bot-sheet-copy'
import type { MobileAutomation } from './automation-reply-schema'
import { automationStylesSheet } from './automation-styles'
import { BotAutomationTargetRows } from './BotAutomationTargetRows'
import { BotAutomationWhenRows } from './BotAutomationWhenRows'
import type { PresentAutomationSheet } from './AutomationSheets'
import type { AutomationLeaveSlot } from './AutomationEditorNavigation'
import { useBotAutomationEditor } from './use-bot-automation-editor'

type Trigger = { id: string; source: AutomationEventSource; event?: string }

function savedTriggers(automation: MobileAutomation): Trigger[] {
  const on: unknown = automation.on
  return Array.isArray(on)
    ? on.filter(
        (trigger): trigger is Trigger =>
          typeof trigger === 'object' &&
          trigger !== null &&
          'source' in trigger &&
          typeof trigger.source === 'string' &&
          'id' in trigger &&
          typeof trigger.id === 'string'
      )
    : []
}

export function BotAutomationEditor(props: {
  client: RpcClient | null
  /** Its host's `hostBotsKey`. */
  hostKey: string
  automationId: string
  expectedOwner?: AutomationOwnerPrecondition
  /** The agents it can run as, its own first once found; its own is null when it was deleted. */
  bots: readonly PhoneBot[]
  /** The agent's computer's Mio Cloud answers events in their own thread. */
  threadReplies: boolean
  online: boolean
  onBack: () => void
  onSaved: (automation: MobileAutomation) => void
  /** Drafts a message in the chat of the agent that owns it; null where that chat isn't open. */
  onAskInChat: ((draft: string) => void) | null
  present: PresentAutomationSheet
  /** Filled while open, so the page's tab and host switches ask before dropping its edits. */
  leaveGuard?: AutomationLeaveSlot
  /** In a sheet of its own: Cancel instead of Back, and told while edits or a save are pending. */
  sheet?: { onChanged: (changed: boolean) => void }
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const automationStyles = useThemedStyles(automationStylesSheet)
  const t = useMobileTranslation()
  const editor = useBotAutomationEditor(props)
  const { saved, draft, error, busy, agents, changed, change, leave, back, save, refresh } = editor
  const target = draft?.target ?? null
  const bot = target ? (props.bots.find((entry) => entry.id === target.botId) ?? null) : null
  const events = saved ? savedTriggers(saved) : []
  const disabled = busy || !props.online || !draft
  const askInChat = props.onAskInChat

  const header = (
    <SheetHeader
      title={t('automations.mobile.editAutomation', 'Edit automation')}
      subtitle={bot?.name}
      {...(props.sheet
        ? {
            leading: {
              label: t('automations.mobile.cancel', 'Cancel'),
              onPress: back,
              disabled: busy
            }
          }
        : {
            onBack: {
              label: t('automations.mobile.back', 'Back'),
              onPress: back,
              disabled: busy
            }
          })}
      trailing={{
        label: t('common.save', 'Save'),
        onPress: () => void save(),
        disabled: disabled || !changed || !draft?.name.trim(),
        busy
      }}
    />
  )

  if (!draft || !saved) {
    return (
      <View>
        {header}
        <View style={styles.content}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={automationStyles.error}>
                {error}
              </Text>
              <ListGroup>
                <ListRow title={t('automations.mobile.refresh', 'Refresh')} onPress={refresh} />
              </ListGroup>
            </>
          ) : (
            <Text style={automationStyles.meta}>{t('automations.mobile.loading', 'Loading…')}</Text>
          )}
        </View>
      </View>
    )
  }

  const botLabel = (name: string) => t('automations.botTarget.option', 'Bot · {{name}}', { name })
  const pickBot = () =>
    props.present({
      kind: 'picker',
      title: t('automations.botTarget.fieldLabel', 'Bot or project'),
      options: props.bots.map((entry) => ({
        value: entry.id,
        label: botLabel(entry.name),
        renderIcon: () => <MobileBotAvatar avatar={mobileBotAvatarSource(entry)} size={24} />
      })),
      selected: target?.botId ?? '',
      onSelect: (botId) => {
        if (target && botId !== target.botId) {
          // Another agent brings its own agent and chats, so only where results go carries over.
          change({
            target: {
              botId,
              runsIn: target.runsIn,
              resultsTo: target.resultsTo,
              ...(target.letBotReact ? { letBotReact: true } : {})
            }
          })
        }
      }
    })
  const botRow = (
    <ListRow
      title={t('automations.botTarget.fieldLabel', 'Bot or project')}
      subtitle={bot ? bot.name : t('automations.botTarget.deletedBot', 'Deleted bot')}
      subtitleLines={1}
      accessibilityLabel={`${t('automations.botTarget.fieldLabel', 'Bot or project')}, ${
        bot ? bot.name : t('automations.botTarget.deletedBot', 'Deleted bot')
      }`}
      subtitleIcon={
        bot ? <MobileBotAvatar avatar={mobileBotAvatarSource(bot)} size={16} /> : undefined
      }
      // A saved automation moves only to another agent, never to a project.
      navigates={bot !== null && props.bots.length > 1}
      onPress={bot !== null && props.bots.length > 1 && !disabled ? pickBot : undefined}
    />
  )
  return (
    <View>
      {header}
      <View style={styles.content}>
        {error ? (
          <Text accessibilityRole="alert" style={automationStyles.error}>
            {error}
          </Text>
        ) : null}
        <SectionHeader title={t('automations.mobile.name', 'Name')} first />
        <FieldTextInput
          style={automationStyles.input}
          value={draft.name}
          onChangeText={(name) => change({ name })}
          editable={!disabled}
          accessibilityLabel={t('automations.mobile.name', 'Name')}
        />
        <SectionHeader title={t('automations.botTarget.prompt', 'What should it do?')} />
        <FieldTextInput
          style={[automationStyles.input, automationStyles.multiline]}
          value={draft.prompt}
          onChangeText={(prompt) => change({ prompt })}
          multiline
          editable={!disabled}
          accessibilityLabel={t('automations.botTarget.prompt', 'What should it do?')}
        />
        <SectionHeader title={t('automations.botTarget.when', 'When')} />
        <BotAutomationWhenRows
          draft={draft}
          hasEvents={events.length > 0}
          change={change}
          present={props.present}
          disabled={disabled}
          onSetUpEvents={
            askInChat
              ? () =>
                  leave(() =>
                    askInChat(
                      t(
                        'automations.botEvents.addDraft',
                        'Change the automation “{{name}}” so it also runs when ',
                        { name: saved.name }
                      )
                    )
                  )
              : null
          }
        />
        {events.length > 0 ? (
          <>
            <SectionHeader title={t('automations.botEvents.label', 'Events')} />
            <ListGroup>
              {[
                ...events.map((trigger) => (
                  <ListRow
                    key={trigger.id}
                    title={eventLabel(trigger, t)}
                    wrapTitle
                    leading={<Zap size={17} color={colors.statusAmber} strokeWidth={1.8} />}
                  />
                )),
                ...(askInChat
                  ? [
                      <ListRow
                        key="edit-in-chat"
                        title={t('automations.botEvents.editInChat', 'Edit in chat')}
                        accent
                        disabled={busy}
                        onPress={() =>
                          leave(() =>
                            askInChat(
                              t(
                                'automations.botEvents.editDraft',
                                'Change the automation “{{name}}”: ',
                                { name: saved.name }
                              )
                            )
                          )
                        }
                      />
                    ]
                  : [])
              ]}
            </ListGroup>
          </>
        ) : null}
        {target && bot ? (
          <BotAutomationTargetRows
            target={target}
            bot={bot}
            botRow={botRow}
            agents={agents}
            threadReplies={props.threadReplies}
            hasEventThread={botEventsHaveThreads(draft.eventsOnly, events)}
            present={props.present}
            disabled={disabled}
            onChange={(next) => change({ target: next })}
          />
        ) : (
          <>
            <SectionHeader title={t('automations.botTarget.runs', 'Runs')} />
            <ListGroup>{botRow}</ListGroup>
          </>
        )}
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  content: { gap: spacing.sm, paddingBottom: spacing.xl }
}))
