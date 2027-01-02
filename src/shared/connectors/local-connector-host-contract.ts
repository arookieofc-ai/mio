// Shared failure codes reported by local connector hosts (Feishu/Lark and Telegram).

export const LOCAL_CONNECTOR_CREDENTIALS_UNREADABLE = 'credentials_unreadable' as const
export const LOCAL_CONNECTOR_HOST_START_FAILED = 'host_start_failed' as const

export type LocalConnectorHostFailureReason =
  | typeof LOCAL_CONNECTOR_CREDENTIALS_UNREADABLE
  | typeof LOCAL_CONNECTOR_HOST_START_FAILED
