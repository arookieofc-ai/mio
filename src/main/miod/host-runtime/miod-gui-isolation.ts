import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

export const MIO_GUI_ISOLATION_MODE = 'MIO_GUI_ISOLATION_MODE'
export const MIO_GUI_ISOLATION_ROOT = 'MIO_GUI_ISOLATION_ROOT'
export const MIO_GUI_ISOLATION_IDENTIFIER = 'MIO_GUI_ISOLATION_IDENTIFIER'
export const MIO_GUI_CREDENTIAL_ROOT = 'MIO_GUI_CREDENTIAL_ROOT'
export const MIO_GUI_ISOLATION_PREFLIGHT = 'MIO_GUI_ISOLATION_PREFLIGHT'
export const MIO_GUI_PROTECTED_ROOTS = 'MIO_GUI_PROTECTED_ROOTS'

export const GUI_ISOLATION_IDENTIFIER = 'com.arookieofc.mio.gui-test'

export type GuiIsolationRoots = {
  root: string
  userData: string
  runtimeProfile: string
  credentialRoot: string
  appDataRoot: string
  localAppDataRoot: string
  home: string
}

type PathProbe = {
  exists(path: string): boolean
  realpath(path: string): string
  isLink(path: string): boolean
  isEmpty(path: string): boolean
}

const nativePathProbe: PathProbe = {
  exists: existsSync,
  realpath: (path) => realpathSync.native(path),
  isLink: (path) => lstatSync(path).isSymbolicLink(),
  isEmpty: (path) => readdirSync(path).length === 0
}

function envValue(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name]?.trim()
  return value ? value : null
}

function requireAbsolute(env: NodeJS.ProcessEnv, name: string): string {
  const value = envValue(env, name)
  if (!value || !isAbsolute(value)) {
    throw new Error(`gui_isolation_missing_absolute_path:${name}`)
  }
  return resolve(value)
}

function pathKey(path: string): string {
  const normalized = resolve(path)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function isSameOrInside(path: string, root: string): boolean {
  const childRelative = relative(resolve(root), resolve(path))
  return (
    childRelative === '' ||
    (childRelative !== '..' &&
      !childRelative.startsWith(`..${'/'}`) &&
      !childRelative.startsWith(`..${'\\'}`))
  )
}

function assertNoLinkComponents(path: string, probe: PathProbe): void {
  let current = resolve(path)
  const components: string[] = []
  while (true) {
    components.push(current)
    const parent = resolve(current, '..')
    if (parent === current) {
      break
    }
    current = parent
  }
  for (const component of components.toReversed()) {
    if (probe.exists(component) && probe.isLink(component)) {
      throw new Error(`gui_isolation_linked_path:${component}`)
    }
  }
}

function assertDedicatedPath(path: string, root: string, name: string, probe: PathProbe): void {
  assertNoLinkComponents(path, probe)
  const canonicalPath = probe.realpath(path)
  const canonicalRoot = probe.realpath(root)
  if (!isSameOrInside(canonicalPath, canonicalRoot)) {
    throw new Error(`gui_isolation_path_outside_root:${name}`)
  }
  if (pathKey(path) !== pathKey(join(root, name))) {
    throw new Error(`gui_isolation_path_mismatch:${name}`)
  }
  if (!probe.isEmpty(path)) {
    throw new Error(`gui_isolation_root_not_fresh:${name}`)
  }
}

function defaultProtectedRoots(env: NodeJS.ProcessEnv): string[] {
  const configured = envValue(env, MIO_GUI_PROTECTED_ROOTS)
  if (!configured) {
    throw new Error('gui_isolation_protected_root_missing')
  }
  return configured.split(';').map((path) => {
    if (!isAbsolute(path)) {
      throw new Error('gui_isolation_protected_root_not_absolute')
    }
    return resolve(path)
  })
}

function assertDoesNotOverlapProtectedRoot(
  root: string,
  protectedRoots: readonly string[],
  probe: PathProbe
): void {
  const canonicalRoot = probe.realpath(root)
  for (const protectedRoot of protectedRoots) {
    const canonicalProtectedRoot = probe.exists(protectedRoot)
      ? probe.realpath(protectedRoot)
      : resolve(protectedRoot)
    if (
      isSameOrInside(canonicalRoot, canonicalProtectedRoot) ||
      isSameOrInside(canonicalProtectedRoot, canonicalRoot)
    ) {
      throw new Error(`gui_isolation_overlaps_protected_root:${protectedRoot}`)
    }
  }
}

export function isGuiIsolationMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return envValue(env, MIO_GUI_ISOLATION_MODE) === '1'
}

function hasGuiIsolationEnvironment(env: NodeJS.ProcessEnv): boolean {
  return [
    MIO_GUI_ISOLATION_MODE,
    MIO_GUI_ISOLATION_ROOT,
    MIO_GUI_ISOLATION_IDENTIFIER,
    MIO_GUI_CREDENTIAL_ROOT,
    MIO_GUI_ISOLATION_PREFLIGHT,
    MIO_GUI_PROTECTED_ROOTS
  ].some((name) => envValue(env, name) !== null)
}

export function resolveGuiIsolationRoots(
  env: NodeJS.ProcessEnv = process.env,
  probe: PathProbe = nativePathProbe
): GuiIsolationRoots | null {
  if (!hasGuiIsolationEnvironment(env)) {
    return null
  }
  if (!isGuiIsolationMode(env)) {
    throw new Error('gui_isolation_mode_missing_or_invalid')
  }
  if (envValue(env, MIO_GUI_ISOLATION_IDENTIFIER) !== GUI_ISOLATION_IDENTIFIER) {
    throw new Error('gui_isolation_identifier_missing_or_invalid')
  }
  if (envValue(env, MIO_GUI_ISOLATION_PREFLIGHT) !== '1') {
    throw new Error('gui_isolation_preflight_missing')
  }

  const root = requireAbsolute(env, MIO_GUI_ISOLATION_ROOT)
  const userData = requireAbsolute(env, 'MIO_USER_DATA')
  const userDataPath = requireAbsolute(env, 'MIO_USER_DATA_PATH')
  const runtimeProfile = requireAbsolute(env, 'MIO_TAURI_RUNTIME_PROFILE')
  const credentialRoot = requireAbsolute(env, MIO_GUI_CREDENTIAL_ROOT)
  const appDataRoot = requireAbsolute(env, 'APPDATA')
  const localAppDataRoot = requireAbsolute(env, 'LOCALAPPDATA')
  const home = requireAbsolute(env, 'HOME')
  const userProfile = requireAbsolute(env, 'USERPROFILE')
  if (
    !probe.exists(root) ||
    !probe.exists(userData) ||
    !probe.exists(userDataPath) ||
    !probe.exists(runtimeProfile) ||
    !probe.exists(credentialRoot) ||
    !probe.exists(home) ||
    !probe.exists(userProfile)
  ) {
    throw new Error('gui_isolation_root_missing')
  }
  if (!probe.exists(appDataRoot) || !probe.exists(localAppDataRoot)) {
    throw new Error('gui_isolation_native_root_missing')
  }

  assertNoLinkComponents(root, probe)
  assertDoesNotOverlapProtectedRoot(root, defaultProtectedRoots(env), probe)
  assertDedicatedPath(userData, root, 'miod', probe)
  assertDedicatedPath(userDataPath, root, 'miod', probe)
  assertDedicatedPath(runtimeProfile, root, 'runtime-profile', probe)
  assertDedicatedPath(credentialRoot, root, 'credentials', probe)
  assertDedicatedPath(appDataRoot, root, 'app-data', probe)
  assertDedicatedPath(localAppDataRoot, root, 'local-app-data', probe)
  assertDedicatedPath(home, root, 'home', probe)
  assertDedicatedPath(userProfile, root, 'home', probe)
  for (const path of [
    userData,
    userDataPath,
    runtimeProfile,
    credentialRoot,
    appDataRoot,
    localAppDataRoot,
    home,
    userProfile
  ]) {
    assertDoesNotOverlapProtectedRoot(path, defaultProtectedRoots(env), probe)
  }
  return { root, userData, runtimeProfile, credentialRoot, appDataRoot, localAppDataRoot, home }
}

export function assertGuiIsolationMode(
  env: NodeJS.ProcessEnv = process.env
): GuiIsolationRoots | null {
  return resolveGuiIsolationRoots(env)
}
