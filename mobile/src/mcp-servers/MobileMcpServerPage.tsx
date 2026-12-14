// One server's page: how it connects (its account, or its command or address), where it's on, a
// switch per installed agent, and Remove. A server from a plugin is the plugin's to change or remove.
import { useRef, useState } from 'react'
import { Pressable, Text, type HostInstance } from 'react-native'
import { LogOut, MoreHorizontal, RefreshCw } from 'lucide-react-native'
import { botToolSignInUnreadable } from '../../../src/shared/bot-tool-sign-in'
import { ListRow, SectionHeader } from '../components/list/ListGroup'
import { MobileSwitch } from '../components/controls/MobileSwitch'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { PullDownMenu } from '../components/nav-bar/PullDownMenu'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { intlLocaleFor } from '../i18n/ui-intl-locale'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { pressedStyle } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { PhoneMcpServer, PhoneMcpServerList } from './mcp-server-operations'
import { MobileMcpServerDetails, useServerDetails } from './MobileMcpServerDetails'
import { McpStatusDot } from './mcp-server-row-parts'
import { McpPageFrame } from './McpPageFrame'
import {
  mcpAgentName,
  mcpServerAddress,
  mcpServerTitle,
  mcpWorkspacesValue
} from './mcp-server-words'
import type { useMcpServerActions } from './use-mcp-server-actions'

type Actions = ReturnType<typeof useMcpServerActions>

export function MobileMcpServerPage(props: {
  client: RpcClient | null
  server: PhoneMcpServer
  list: PhoneMcpServerList
  agents: readonly string[] | null
  agentsFailed: boolean
  workspaceNames: ReadonlyMap<string, string>
  online: boolean
  actions: Actions
  onBack: () => void
  onWorkspaces: () => void
  onSignIn: () => void
}) {
  const t = useMobileTranslation()
  const intlLocale = intlLocaleFor(useMobileUiLocale())
  const styles = useThemedStyles(stylesSheet)
  const { server, actions, list } = props
  const title = mcpServerTitle(server)
  const { details, refresh } = useServerDetails(props.client, server, props.online)
  const moreRef = useRef<HostInstance>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const signIn = server.signIn
  const keyMissing = server.keyMissing === true
  const needsSignIn = !keyMissing && signIn !== undefined && signIn.state !== 'signed-in'
  const locked = !props.online
  const agents = props.agents ?? []
  const off = agents.filter((agent) => server.agentsOff.includes(agent))
  const unreadable = botToolSignInUnreadable(signIn)
  // An entry that doesn't open has no sign-in to sign out of; the footer signs in over it.
  const menu =
    signIn && !keyMissing && signIn.state !== 'signed-out' && !unreadable
      ? [
          {
            id: 'again',
            label: t('mcpServers.signInAgain', 'Sign in again'),
            icon: RefreshCw,
            closeBeforePress: true,
            onPress: props.onSignIn
          },
          {
            id: 'out',
            label: t('mcpServers.signOut', 'Sign out'),
            icon: LogOut,
            closeBeforePress: true,
            onPress: () => actions.signOut(server)
          }
        ]
      : []
  const workspacesRow = (
    <ListRow
      key="workspaces"
      title={t('mcpServers.workspaces', 'Workspaces')}
      value={mcpWorkspacesValue(server.workspaces, props.workspaceNames, t, intlLocale)}
      navigates
      disabled={locked}
      onPress={props.onWorkspaces}
    />
  )
  return (
    <McpPageFrame
      title={title}
      subtitle={mcpServerAddress(server, true)}
      onBack={props.onBack}
      trailing={
        menu.length > 0 ? (
          <NavBarButton
            ref={moreRef}
            icon={MoreHorizontal}
            accessibilityLabel={t('mcpServers.moreFor', 'More for {{name}}', { name: title })}
            onPress={() => setMenuOpen(true)}
            active={menuOpen}
            disabled={locked}
          />
        ) : undefined
      }
      footer={
        needsSignIn && server.transport === 'http' ? (
          <SheetPrimaryButton
            label={t('mcpServers.signIn', 'Sign in')}
            disabled={locked}
            onPress={props.onSignIn}
          />
        ) : undefined
      }
    >
      {signIn || keyMissing ? (
        <SettingsSection first>
          <ListRow
            key="account"
            title={
              unreadable || keyMissing
                ? t('mcpServers.credentials', 'Credentials')
                : t('mcpServers.account', 'Account')
            }
            subtitle={
              keyMissing
                ? t('bots.tools.keyMissing', 'Saved key is missing')
                : unreadable
                  ? t(
                      'mcpServers.unreadable',
                      'Saved sign-in or key can’t be opened. Sign in again.'
                    )
                  : signIn?.state === 'lost'
                    ? t('mcpServers.signInAgain', 'Sign in again')
                    : needsSignIn
                      ? t('mcpServers.needsSignIn', 'Needs sign-in')
                      : undefined
            }
            subtitleIcon={needsSignIn || keyMissing ? <McpStatusDot tone="amber" /> : undefined}
            value={needsSignIn || keyMissing ? undefined : t('mcpServers.signedIn', 'Signed in')}
          />
          {unreadable || keyMissing ? null : workspacesRow}
        </SettingsSection>
      ) : null}
      {details ? (
        <MobileMcpServerDetails
          key={JSON.stringify([server.id, server.detail, details.version])}
          server={server}
          details={details}
          online={props.online}
          update={actions.update}
          onSaved={refresh}
        />
      ) : null}
      {!signIn || unreadable || keyMissing ? (
        <SettingsSection first={!signIn && !keyMissing && !details}>
          {workspacesRow}
        </SettingsSection>
      ) : null}
      <SectionHeader
        title={t('mcpServers.agents', 'Agents')}
        trailing={
          off.length > 0 ? (
            <Pressable
              onPress={() => actions.setAgents(server, off, true)}
              disabled={locked}
              hitSlop={8}
              accessibilityRole="button"
              style={({ pressed }) => pressed && pressedStyle}
            >
              <Text style={styles.turnAllOn}>{t('mcpServers.turnAllOn', 'Turn all on')}</Text>
            </Pressable>
          ) : undefined
        }
      />
      {props.agentsFailed ? (
        <SettingsNote error>
          {t('mcpServers.agentsUnread', 'Couldn’t read the agents on this computer.')}
        </SettingsNote>
      ) : (
        <SettingsSection first>
          {agents.map((agent) => {
            const problem = list.agentProblems?.[agent]
            const on = !server.agentsOff.includes(agent)
            const name = mcpAgentName(agent)
            return (
              <ListRow
                key={agent}
                title={name}
                subtitle={
                  problem?.kind === 'blocked' && agent === 'claude'
                    ? t('mcpServers.agentBlocked', 'Blocked by your organization’s Claude settings')
                    : problem?.detail
                }
                subtitleIcon={
                  problem && problem.kind !== 'terminal-off' ? (
                    <McpStatusDot tone="amber" />
                  ) : undefined
                }
                // Two lines at most, as the org-policy one takes.
                subtitleLines={2}
                leading={<MobileAgentIcon agentId={agent} size={18} />}
                accessory={
                  <MobileSwitch
                    value={on}
                    disabled={locked}
                    accessibilityLabel={name}
                    onValueChange={(next) => actions.setAgents(server, [agent], next)}
                  />
                }
              />
            )
          })}
        </SettingsSection>
      )}
      {server.transport === 'command' ? (
        <SettingsSection title={t('mcpServers.advanced', 'Advanced')}>
          <ListRow
            title={t('mcpServers.sharedProcess', 'Share one process across agents')}
            wrapTitle
            subtitle={t(
              'mcpServers.sharedProcessNote',
              'Uses less memory. Runs outside the workspace folder.'
            )}
            accessory={
              <MobileSwitch
                value={server.sharedProcess}
                disabled={locked}
                accessibilityLabel={t(
                  'mcpServers.sharedProcess',
                  'Share one process across agents'
                )}
                onValueChange={(next) => actions.setShared(server, next)}
              />
            }
          />
        </SettingsSection>
      ) : null}
      {server.plugin ? null : (
        <SettingsSection>
          <ListRow
            title={t('mcpServers.removeServer', 'Remove server')}
            destructive
            disabled={locked}
            onPress={() => actions.remove(server, props.onBack)}
          />
        </SettingsSection>
      )}
      <PullDownMenu
        visible={menuOpen}
        anchorRef={moreRef}
        onClose={() => setMenuOpen(false)}
        groups={[menu]}
      />
    </McpPageFrame>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  turnAllOn: { fontSize: 13, fontWeight: '600', color: colors.textPrimary }
}))
