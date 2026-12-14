import { useEffect, useRef, useState } from 'react'
import { KeyRound } from 'lucide-react-native'
import type { BotToolDetails, BotToolInput } from '../../../src/shared/bot-tools'
import { botToolSignInUnreadable } from '../../../src/shared/bot-tool-sign-in'
import { ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsSection } from '../settings/settings-screen-frame'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { mcpServerDetailsRead, type PhoneMcpServer } from './mcp-server-operations'
import { McpDetailRow } from './mcp-server-row-parts'
import { MobileMcpSecretSheet } from './MobileMcpSecretSheet'
import type { useMcpServerActions } from './use-mcp-server-actions'

export function useServerDetails(
  client: RpcClient | null,
  server: PhoneMcpServer,
  online: boolean
) {
  const [revision, setRevision] = useState(0)
  const [loaded, setLoaded] = useState<{
    client: RpcClient
    key: string
    details: BotToolDetails
  } | null>(null)
  const readsDetails = !server.signIn || server.keyMissing || botToolSignInUnreadable(server.signIn)
  const key = JSON.stringify([
    server.id,
    server.detail,
    server.keyMissing,
    server.signIn?.state,
    revision
  ])
  useEffect(() => {
    if (!client || !online || !readsDetails) {
      return
    }
    let live = true
    void mcpServerDetailsRead
      .request(client, { id: server.id })
      .then((reply) => {
        if (live) {
          setLoaded({ client, key, details: mcpServerDetailsRead.interpret(reply) })
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [client, key, online, readsDetails, server.id])
  return {
    details:
      readsDetails && loaded?.client === client && loaded.key === key ? loaded.details : null,
    refresh: () => setRevision((value) => value + 1)
  }
}

export function MobileMcpServerDetails(props: {
  server: PhoneMcpServer
  details: BotToolDetails
  online: boolean
  update: ReturnType<typeof useMcpServerActions>['update']
  onSaved: () => void
}) {
  const { server, details } = props
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const recoverable =
    !server.plugin && (server.keyMissing || botToolSignInUnreadable(server.signIn))
  const initialKey = 'url' in details.server ? '' : (details.server.env[0]?.key ?? '')

  const save = async (config: BotToolInput) => {
    if (!props.online || savingRef.current) {
      return
    }
    savingRef.current = true
    setSaving(true)
    try {
      if (await props.update(server, details.version, config)) {
        setEditing(false)
        props.onSaved()
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <>
      <SettingsSection first={!server.signIn && !server.keyMissing}>
        {detailRows(details, t)}
        {recoverable ? (
          <ListRow
            key="reenter-secret"
            title={
              'url' in details.server
                ? t('mcpServers.reenterHeader', 'Re-enter headers')
                : t('mcpServers.reenterEnv', 'Re-enter environment value')
            }
            leading={<KeyRound size={17} color={colors.textMuted} />}
            disabled={!props.online}
            onPress={() => setEditing(true)}
          />
        ) : null}
      </SettingsSection>
      {recoverable && editing ? (
        <MobileMcpSecretSheet
          server={server}
          details={details}
          initialKey={initialKey}
          online={props.online}
          saving={saving}
          onClose={() => setEditing(false)}
          onSave={(config) => void save(config)}
        />
      ) : null}
    </>
  )
}

/** How a server Mio doesn't sign in to runs: its command or address, with secrets as names only. */
function detailRows(details: BotToolDetails, t: ReturnType<typeof useMobileTranslation>) {
  const { server } = details
  if ('url' in server) {
    return [
      <McpDetailRow key="url" label={t('mcpServers.url', 'URL')} value={server.url} />,
      ...server.headers.map((header) => (
        <McpDetailRow key={`h:${header.key}`} label={header.key} value="" secret />
      ))
    ]
  }
  return [
    <McpDetailRow
      key="command"
      label={t('mcpServers.command', 'Command')}
      value={server.command}
    />,
    ...(server.args.length > 0
      ? [
          <McpDetailRow
            key="args"
            label={t('mcpServers.arguments', 'Arguments')}
            value={server.args.join(' ')}
          />
        ]
      : []),
    ...server.env.map((env) => (
      <McpDetailRow key={`e:${env.key}`} label={env.key} value="" secret />
    ))
  ]
}
