import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue
} from '@/runtime/magpie/magpie-query-cache'
import type {
  MagpieGroupRuleAddInput,
  MagpieGroupsResponse,
  MagpieRoutingGroup,
  MagpieRoutingGroupDetail,
  MagpieSyncResponse
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

function toErrorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

async function runCatalogSync(
  target: RuntimeClientTarget,
  onSynced: () => void,
  onBusyChange: (busy: boolean) => void,
  successMessage: string
): Promise<void> {
  onBusyChange(true)
  try {
    await callRuntimeRpc<MagpieSyncResponse>(target, 'magpie.sync', {})
    toast.success(successMessage)
    onSynced()
  } catch (cause) {
    toast.error(toErrorMessage(cause))
  } finally {
    onBusyChange(false)
  }
}

async function runBusyAction<T>(args: {
  busyKey: string
  successMessage: string
  fallback: T
  onBusyChange: (key: string | null) => void
  run: () => Promise<T>
}): Promise<T> {
  args.onBusyChange(args.busyKey)
  try {
    const result = await args.run()
    toast.success(args.successMessage)
    return result
  } catch (cause) {
    toast.error(toErrorMessage(cause))
    return args.fallback
  } finally {
    args.onBusyChange(null)
  }
}

export function useMagpieGroupsData(
  target: RuntimeClientTarget,
  refreshNonce: number,
  gatewayReachable: boolean,
  onSynced: () => void
) {
  const t = useTranslate()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const initialGroups = getMagpieCachedValue<MagpieGroupsResponse>(
    buildTarget(environmentId),
    'groups'
  )
  const [groups, setGroups] = useState<MagpieRoutingGroup[] | null>(() =>
    initialGroups ? initialGroups.groups : null
  )
  const [hiddenGroupIds, setHiddenGroupIds] = useState<string[]>(
    () => initialGroups?.hiddenGroupIds ?? []
  )
  const [groupsLoading, setGroupsLoading] = useState(false)
  const [groupsError, setGroupsError] = useState<string | null>(null)
  const [syncBusy, setSyncBusy] = useState(false)
  const [groupActionBusy, setGroupActionBusy] = useState<string | null>(null)

  const applyGroupsResponse = useCallback(
    (res: MagpieGroupsResponse) => {
      setMagpieCachedValue(buildTarget(environmentId), 'groups', res)
      setGroups(res.groups)
      setHiddenGroupIds(res.hiddenGroupIds ?? [])
    },
    [environmentId]
  )

  useEffect(() => {
    if (!gatewayReachable) {
      setGroups(null)
      setHiddenGroupIds([])
      return
    }
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    const cached = getMagpieCachedValue<MagpieGroupsResponse>(requestTarget, 'groups')
    if (cached) {
      setGroups(cached.groups)
      setHiddenGroupIds(cached.hiddenGroupIds ?? [])
    }
    const force = refreshNonce > 0
    setGroupsLoading(force || cached === null)
    setGroupsError(null)
    void loadMagpieCached({
      target: requestTarget,
      sliceKey: 'groups',
      force,
      loader: () => callRuntimeRpc<MagpieGroupsResponse>(requestTarget, 'magpie.groups', {})
    })
      .then((res) => {
        if (!cancelled) {
          setGroups(res.groups)
          setHiddenGroupIds(res.hiddenGroupIds ?? [])
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setGroupsError(toErrorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setGroupsLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [environmentId, gatewayReachable, refreshNonce])

  const syncCatalog = useCallback(() => {
    return runCatalogSync(
      buildTarget(environmentId),
      onSynced,
      setSyncBusy,
      t('settings.magpie.models.syncSuccess', 'Model catalog synced.')
    )
  }, [environmentId, onSynced, t])

  const fetchGroupDetail = useCallback(
    (id: string) =>
      callRuntimeRpc<MagpieRoutingGroupDetail>(buildTarget(environmentId), 'magpie.groupDetail', {
        id
      }),
    [environmentId]
  )

  const mutateGroup = useCallback(
    (method: string, params: unknown, busyKey: string, successMessage: string) =>
      runBusyAction({
        busyKey,
        successMessage,
        fallback: false,
        onBusyChange: setGroupActionBusy,
        run: async () => {
          const res = await callRuntimeRpc<MagpieGroupsResponse>(
            buildTarget(environmentId),
            method,
            params
          )
          applyGroupsResponse(res)
          return true
        }
      }),
    [applyGroupsResponse, environmentId]
  )

  const mutateRule = useCallback(
    (method: string, params: unknown, busyKey: string, successMessage: string) =>
      runBusyAction({
        busyKey,
        successMessage,
        fallback: null,
        onBusyChange: setGroupActionBusy,
        run: async () => {
          const reqTarget = buildTarget(environmentId)
          const detail = await callRuntimeRpc<MagpieRoutingGroupDetail>(reqTarget, method, params)
          void callRuntimeRpc<MagpieGroupsResponse>(
            reqTarget,
            'magpie.groups',
            {},
            { background: true }
          )
            .then(applyGroupsResponse)
            .catch(() => {})
          return detail
        }
      }),
    [applyGroupsResponse, environmentId]
  )

  const addGroup = useCallback(
    (args: { name: string; models: string[]; routing?: string; stays?: string }) =>
      mutateGroup(
        'magpie.addGroup',
        args,
        'add',
        t('settings.magpie.groups.created', 'Routing group created.')
      ),
    [mutateGroup, t]
  )

  const updateGroup = useCallback(
    (args: {
      id: string
      name?: string
      models?: string[]
      routing?: string
      stays?: string
      note?: string
      pick?: string
    }) =>
      mutateGroup(
        'magpie.updateGroup',
        args,
        `update:${args.id}`,
        t('settings.magpie.groups.updated', 'Routing group saved.')
      ),
    [mutateGroup, t]
  )

  const deleteGroup = useCallback(
    (id: string) =>
      mutateGroup(
        'magpie.deleteGroup',
        { id },
        `delete:${id}`,
        t('settings.magpie.groups.deleted', 'Routing group removed.')
      ),
    [mutateGroup, t]
  )

  const restoreGroup = useCallback(
    (id: string) =>
      mutateGroup(
        'magpie.restoreGroup',
        { id },
        `restore:${id}`,
        t('settings.magpie.groups.restored', 'Routing group restored.')
      ),
    [mutateGroup, t]
  )

  const addGroupRule = useCallback(
    (input: MagpieGroupRuleAddInput) =>
      mutateRule(
        'magpie.addGroupRule',
        input,
        `rule:add:${input.groupId}`,
        t('settings.magpie.groups.ruleAdded', 'Rule added.')
      ),
    [mutateRule, t]
  )

  const deleteGroupRule = useCallback(
    (groupId: string, index: number) =>
      mutateRule(
        'magpie.deleteGroupRule',
        { groupId, index },
        `rule:delete:${groupId}:${index}`,
        t('settings.magpie.groups.ruleDeleted', 'Rule deleted.')
      ),
    [mutateRule, t]
  )

  const moveGroupRule = useCallback(
    (groupId: string, from: number, to: number) =>
      mutateRule(
        'magpie.moveGroupRule',
        { groupId, from, to },
        `rule:move:${groupId}:${from}`,
        t('settings.magpie.groups.ruleMoved', 'Rule order updated.')
      ),
    [mutateRule, t]
  )

  return {
    groups,
    hiddenGroupIds,
    groupsLoading,
    groupsError,
    syncBusy,
    groupActionBusy,
    syncCatalog,
    fetchGroupDetail,
    addGroup,
    updateGroup,
    deleteGroup,
    restoreGroup,
    addGroupRule,
    deleteGroupRule,
    moveGroupRule
  }
}
