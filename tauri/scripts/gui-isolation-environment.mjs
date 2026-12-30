import { normalize, resolve } from 'node:path'

export const GUI_ISOLATION_IDENTIFIER = 'com.arookieofc.mio.gui-test'
export const GUI_ISOLATION_BUILD_IDENTITY = 'gui-isolation'

const isolationMarkers = [
  'MIO_GUI_ISOLATION_MODE',
  'MIO_GUI_ISOLATION_ROOT',
  'MIO_GUI_ISOLATION_IDENTIFIER',
  'MIO_GUI_ISOLATION_BUILD_IDENTITY',
  'MIO_GUI_CREDENTIAL_ROOT',
  'MIO_GUI_ISOLATION_PREFLIGHT',
  'MIO_GUI_PROTECTED_ROOTS',
  'MIO_GUI_TAURI_APP_DATA_ROOT',
  'MIO_GUI_TAURI_APP_LOCAL_DATA_ROOT'
]

const requiredIsolationNames = [
  ...isolationMarkers,
  'MIO_USER_DATA',
  'MIO_USER_DATA_PATH',
  'MIO_TAURI_RUNTIME_PROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOME',
  'USERPROFILE',
  'WEBVIEW2_USER_DATA_FOLDER'
]

const rootChildren = [
  ['MIO_USER_DATA', 'miod'],
  ['MIO_USER_DATA_PATH', 'miod'],
  ['MIO_TAURI_RUNTIME_PROFILE', 'runtime-profile'],
  ['MIO_GUI_CREDENTIAL_ROOT', 'credentials'],
  ['APPDATA', 'app-data'],
  ['LOCALAPPDATA', 'local-app-data'],
  ['HOME', 'home'],
  ['USERPROFILE', 'home']
]

function pathKey(value) {
  const normalized = normalize(resolve(value)).replaceAll('\\', '/')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function requireValue(environment, name) {
  const value = environment[name]
  if (!value) {
    throw new Error(`GUI isolation environment is missing ${name}.`)
  }
  return value
}

function assertSamePath(environment, name, expected) {
  if (pathKey(requireValue(environment, name)) !== pathKey(expected)) {
    throw new Error(`GUI isolation environment has an invalid ${name}.`)
  }
}

export function isolationEnvironmentPresent(environment) {
  return isolationMarkers.some((name) => environment[name] !== undefined)
}

export function validateGuiIsolationEnvironment(environment) {
  if (!isolationEnvironmentPresent(environment)) {
    return false
  }

  for (const name of requiredIsolationNames) {
    requireValue(environment, name)
  }
  if (environment.MIO_GUI_ISOLATION_MODE !== '1') {
    throw new Error('GUI isolation mode must be 1.')
  }
  if (environment.MIO_GUI_ISOLATION_IDENTIFIER !== GUI_ISOLATION_IDENTIFIER) {
    throw new Error('GUI isolation identifier is invalid.')
  }
  if (environment.MIO_GUI_ISOLATION_BUILD_IDENTITY !== GUI_ISOLATION_BUILD_IDENTITY) {
    throw new Error('GUI isolation build identity is invalid.')
  }
  if (environment.MIO_GUI_ISOLATION_PREFLIGHT !== '1') {
    throw new Error('GUI isolation preflight is missing.')
  }

  const root = requireValue(environment, 'MIO_GUI_ISOLATION_ROOT')
  for (const [name, child] of rootChildren) {
    assertSamePath(environment, name, resolve(root, child))
  }
  assertSamePath(
    environment,
    'MIO_GUI_TAURI_APP_DATA_ROOT',
    resolve(environment.APPDATA, GUI_ISOLATION_IDENTIFIER)
  )
  assertSamePath(
    environment,
    'MIO_GUI_TAURI_APP_LOCAL_DATA_ROOT',
    resolve(environment.LOCALAPPDATA, GUI_ISOLATION_IDENTIFIER)
  )
  assertSamePath(
    environment,
    'WEBVIEW2_USER_DATA_FOLDER',
    environment.MIO_GUI_TAURI_APP_LOCAL_DATA_ROOT
  )
  if (pathKey(environment.HOME) !== pathKey(environment.USERPROFILE)) {
    throw new Error('GUI isolation HOME and USERPROFILE must match.')
  }
  return true
}

export function createGuiIsolationEnvironment({
  baseEnvironment,
  isolationRoot,
  protectedRoots,
  appData,
  localAppData
}) {
  const environment = { ...baseEnvironment }
  for (const name of [
    ...requiredIsolationNames,
    'MIO_DESKTOP_USER_DATA',
    'ADE_USER_DATA',
    'MIO_E2E_USER_DATA_DIR'
  ]) {
    delete environment[name]
  }

  const userData = resolve(isolationRoot, 'miod')
  const runtimeProfile = resolve(isolationRoot, 'runtime-profile')
  const credentialRoot = resolve(isolationRoot, 'credentials')
  const home = resolve(isolationRoot, 'home')
  const tauriAppDataRoot = resolve(appData, GUI_ISOLATION_IDENTIFIER)
  const tauriAppLocalDataRoot = resolve(localAppData, GUI_ISOLATION_IDENTIFIER)
  Object.assign(environment, {
    HOME: home,
    USERPROFILE: home,
    MIO_USER_DATA_PATH: userData,
    MIO_USER_DATA: userData,
    MIO_TAURI_RUNTIME_PROFILE: runtimeProfile,
    MIO_GUI_CREDENTIAL_ROOT: credentialRoot,
    APPDATA: resolve(appData),
    LOCALAPPDATA: resolve(localAppData),
    WEBVIEW2_USER_DATA_FOLDER: tauriAppLocalDataRoot,
    MIO_GUI_ISOLATION_MODE: '1',
    MIO_GUI_ISOLATION_IDENTIFIER: GUI_ISOLATION_IDENTIFIER,
    MIO_GUI_ISOLATION_BUILD_IDENTITY: GUI_ISOLATION_BUILD_IDENTITY,
    MIO_GUI_ISOLATION_PREFLIGHT: '1',
    MIO_GUI_ISOLATION_ROOT: resolve(isolationRoot),
    MIO_GUI_PROTECTED_ROOTS: protectedRoots.join(';'),
    MIO_GUI_TAURI_APP_DATA_ROOT: tauriAppDataRoot,
    MIO_GUI_TAURI_APP_LOCAL_DATA_ROOT: tauriAppLocalDataRoot
  })
  validateGuiIsolationEnvironment(environment)
  return environment
}
