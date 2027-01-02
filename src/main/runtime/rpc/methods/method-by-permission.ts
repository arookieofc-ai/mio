import type { ZodType } from 'zod'
import type { RpcMethodPermission } from '../callers/rpc-method-permission'
import { defineMethod, type RpcContext, type RpcTypedMethod } from '../core'

function methodWithPermission(permission: RpcMethodPermission) {
  return function <Name extends string, Schema extends ZodType | null, Result>(
    name: Name,
    params: Schema,
    handler: RpcTypedMethod<Name, Schema, Result>['handler']
  ): RpcTypedMethod<Name, Schema, Result> {
    return defineMethod({ name, permission, params, handler })
  }
}

export const workspaceMethod = methodWithPermission('workspace')
export const desktopControlMethod = methodWithPermission('desktop-control')
export const accountsAdminMethod = methodWithPermission('accounts-admin')
export const settingsWriteMethod = methodWithPermission('settings-write')
export const skillsAdminMethod = methodWithPermission('skills-admin')
export const pairingAdminMethod = methodWithPermission('pairing-admin')
export const hostAdminMethod = methodWithPermission('host-admin')
export const deviceSelfMethod = methodWithPermission('device-self')

type Runtime = RpcContext['runtime']
type UnaryKey = {
  [Key in keyof Runtime]-?: Runtime[Key] extends (params: never) => Promise<unknown> ? Key : never
}[keyof Runtime]
type RuntimeResult<Key extends UnaryKey> =
  ReturnType<Runtime[Key]> extends Promise<infer Result> ? Result : never
// Keep each service key paired with its own parameter and result when indexing the runtime.
type RuntimeCalls = {
  [Key in UnaryKey]: (params: Parameters<Runtime[Key]>[0]) => Promise<RuntimeResult<Key>>
}

export function workspaceCall<
  Name extends string,
  Key extends UnaryKey,
  Schema extends ZodType<Parameters<Runtime[Key]>[0]>
>(name: Name, schema: Schema, key: Key) {
  return workspaceMethod(name, schema, async (params, { runtime }) => {
    const calls: RuntimeCalls = runtime
    return calls[key](params)
  })
}
