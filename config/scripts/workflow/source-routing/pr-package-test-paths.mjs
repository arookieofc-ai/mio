import process from 'node:process'
import { pathToFileURL } from 'node:url'

const NATIVE_RUNTIME_PREFIXES = [
  'config/scripts/ensure-native-runtime',
  'config/scripts/native-build/node-addons/ensure-native-runtime',
  'config/scripts/initialize-windows-native-toolchain',
  'config/scripts/native-build/windows/initialize-windows-native-toolchain',
  'config/scripts/capture-windows-native-environment',
  'config/scripts/native-build/windows/capture-windows-native-environment',
  'config/scripts/rebuild-native-deps',
  'config/scripts/native-build/node-addons/rebuild-native-deps',
  'config/scripts/node-pty-job-ownership',
  'config/scripts/native-build/node-addons/node-pty-job-ownership',
  'config/scripts/windows-pe-machine',
  'config/scripts/native-build/windows/windows-pe-machine',
  'config/scripts/windows-pe-image-fixture',
  'config/scripts/native-build/windows/windows-pe-image-fixture',
  'config/scripts/script-module-dependencies',
  'config/scripts/test-fixtures/script-copy-closure/script-module-dependencies',
  'config/scripts/windows-process-tree-creation-time',
  'config/scripts/native-build/windows/windows-process-tree-creation-time',
  'config/scripts/windows-process-tree-gyp-rebuild',
  'config/scripts/native-build/windows/windows-process-tree-gyp-rebuild',
  'config/scripts/electron-builder-native-rebuild',
  'config/scripts/desktop-distribution/runtime-verification/electron-builder-native-rebuild',
  'config/scripts/native-build-entry',
  'config/scripts/native-build/node-addons/native-build-entry',
  'config/scripts/shared-native-build',
  'config/scripts/native-build/node-addons/shared-native-build',
  'config/patches/node-pty@',
  'config/patches/@vscode__windows-process-tree'
]

const SHARED_PACKAGE_PREFIXES = [
  '.npmrc',
  'pnpm-workspace.yaml',
  'config/pnpmfile.cjs',
  '.github/actions/install-mobile-dependencies/',
  'electron.vite.config.ts',
  'config/electron-builder',
  'config/packaged-runtime',
  'config/scripts/runtime-verification/packaged-main/',
  'config/packaged-native-build-entries',
  'config/dark-build-switches.',
  'config/build-plugins/',
  'config/scripts/desktop-build/',
  'config/scripts/native-build/build-journal-file-lock.mjs',
  'native/journal-file-lock/',
  'config/scripts/native-build/build-worktree-cow-clone.mjs',
  'native/worktree-cow-clone/',
  'config/scripts/build-',
  'config/scripts/cli-build/',
  'config/scripts/development/web-client/',
  'config/scripts/web-build/execution/',
  'config/scripts/native-build/macos/build-',
  'config/scripts/desktop-distribution/macos/',
  'config/scripts/build/mobile-web-app/build-',
  'config/scripts/native-build/composition/build-',
  'config/scripts/miod-distribution/prebuilds/build-',
  'config/scripts/miod-distribution/template/build-',
  'config/scripts/miod-distribution/server-bundle/build-',
  'config/scripts/plugin-build/declarative-runtime/build-',
  'config/scripts/terminal-dependencies/serialize-addon/build-',
  'config/scripts/build-identity/build-',
  'config/scripts/native-build/posix/unpackaged-provider-exec',
  'config/scripts/workspace-package-build/build-',
  'config/scripts/remote-host-build/wsl-guest/build-',
  'config/scripts/smoke-packaged',
  'config/scripts/desktop-distribution/runtime-verification/smoke-packaged',
  'config/scripts/install-electron-package-binary',
  'config/scripts/electron-installation/platform-layout/install-electron-package-binary',
  'config/scripts/verify-packaged',
  'config/scripts/desktop-distribution/runtime-verification/verify-packaged',
  'config/scripts/miod-distribution/template/verify-packaged',
  'config/scripts/verify-skills-cli-runtime',
  'config/scripts/runtime-verification/skills-cli/verify-skills-cli-runtime',
  'config/scripts/run-electron-vite',
  'config/scripts/development/launch/run-electron-vite',
  'config/scripts/desktop-build/execution/run-electron-vite',
  'skills/',
  'skill-guides/',
  'resources/build/',
  'resources/native-chat-visuals/',
  'resources/onboarding/',
  'resources/plugins/',
  'resources/skills/',
  // The packaged CLI ships tsc output beside node_modules, so any CLI module's imports can break it (#48778).
  'src/cli/',
  // The MCP SDK is a bundled devDependency here: `mio mcp connect`'s bridge and the shared server
  // processes import it, and only the packaged app checks what that pulls in (#48770 shipped ajv).
  'src/main/mcp-servers/',
  // Packaged CLI launch and Electron entry/native loading.
  'src/main/cli/',
  'src/main/node-runtime/',
  'src/main/miod/native-runtime/',
  'src/main/startup/pty-startup/',
  'src/packages/',
  'src/shared/cli/',
  'src/shared/desktop-distribution/',
  'src/shared/remote-runtime/miod-distribution/',
  'src/wsl-guest/',
  ...NATIVE_RUNTIME_PREFIXES
]

export const LINUX_PACKAGE_PREFIXES = [
  ...SHARED_PACKAGE_PREFIXES,
  'config/scripts/desktop-distribution/appimage/',
  'config/scripts/desktop-distribution/linux/',
  'config/scripts/verify-linux-glibc',
  'config/scripts/native-build/linux/',
  'config/scripts/package-linux-formats',
  'config/scripts/tool-invocation/process-failure-message.mjs',
  'config/scripts/artifact-storage/reflink-copy/space-sharing-copy.mjs',
  '.github/actions/prepare-linux-package-fixture/',
  '.github/actions/prepare-wayland-clipboard/',
  'config/docker/cli-launch-contract/',
  'config/docker/headless-pairing/',
  'config/docker/headless-serve-shutdown/',
  'config/docker/daemon-shutdown-descendants/',
  'config/scripts/run-linux-cli-launch-contract',
  'config/scripts/runtime-verification/desktop-transport/run-linux-cli-launch-contract',
  'config/scripts/run-headless-linux-pairing-docker',
  'config/scripts/runtime-verification/daemon-lifecycle/run-headless-linux-pairing-docker',
  'config/scripts/run-daemon-shutdown-descendants-docker',
  'config/scripts/runtime-verification/daemon-lifecycle/run-daemon-shutdown-descendants-docker',
  'config/scripts/static-appimage-package-contract',
  'config/scripts/desktop-distribution/appimage/static-appimage-package-contract',
  'native/computer-use-linux/',
  'native/wayland-clipboard/',
  'native/provider-exec/',
  'config/provider-exec-resources',
  'config/scripts/native-build/posix/build-',
  'resources/linux/',
  'config/scripts/run-headless-serve',
  'config/scripts/runtime-verification/daemon-lifecycle/run-headless-serve',
  // The Linux package job also exercises AppImage launch, daemon teardown, and watchdog startup.
  'src/main/daemon/',
  'src/main/miod/miod-local-serve-selection-entry.ts',
  'src/main/miod/runtime-launch/',
  'src/main/miod/serve-startup/',
  'src/main/providers/local-pty/',
  'src/main/pty/',
  'src/main/startup/linux-runtime/',
  'src/main/startup/quit/',
  'src/main/server/',
  'src/main/updater/linux-package/',
  'src/shared/remote-runtime/serve-supervisor/'
]

export const WINDOWS_PACKAGE_PREFIXES = [
  ...SHARED_PACKAGE_PREFIXES,
  '.github/actions/prepare-windows-package-rust/',
  'config/nsis/',
  'config/scripts/desktop-distribution/nsis/',
  'config/scripts/desktop-distribution/windows/',
  'config/scripts/native-build/windows/',
  'native/windows-cli-launcher/',
  'native/windows-agent-hook/',
  'native/windows-notifications/',
  'native/windows-registry/',
  'native/windows-security/',
  'native/computer-use-windows/',
  'resources/win32/',
  'config/scripts/build-windows-cli-launcher',
  'config/scripts/build-windows-agent-hook',
  'config/scripts/windows-rust-executable-build',
  'config/scripts/verify-packaged-windows-agent-hook',
  'config/scripts/desktop-distribution/runtime-verification/verify-packaged-windows-agent-hook',
  'config/scripts/windows-pty-native-capability',
  'tests/tools/windows-pty-native-capability-smoke/'
]

export const LINUX_PACKAGE_TESTS = [
  'config/scripts/desktop-distribution/runtime-verification/packaged-repository-input-exclusion.test.mjs'
]

// Cloud-only code must run check-test-file-runners: cloud is neither linted nor format-checked, and any source can register tests.
const CLOUD_TEST_RUNNER_INPUT = /^cloud\/(?:.+\.[cm]?[jt]sx?|(?:.+\/)?package\.json)$/

export function isCloudTestRunnerInput(file) {
  return CLOUD_TEST_RUNNER_INPUT.test(file)
}

// The package tests (windows) job's "Test Windows-specific boundaries" step runs exactly these files.
export const WINDOWS_BOUNDARY_TESTS = [
  'config/scripts/native-build/node-addons/rebuild-native-deps-windows-process-tree.test.mjs',
  'config/scripts/native-build/node-addons/rebuild-native-deps-node-pty.test.mjs',
  'config/scripts/desktop-distribution/runtime-verification/verify-packaged-node-pty-job-ownership.test.mjs',
  'config/scripts/native-build/windows/windows-pe-machine.test.mjs',
  'config/scripts/native-build/windows/build-windows-cli-launcher.test.mjs',
  'config/scripts/desktop-distribution/runtime-verification/verify-packaged-windows-agent-hook.test.mjs',
  'config/scripts/desktop-distribution/runtime-verification/package-electron-runtime-contract.test.mjs',
  'config/scripts/desktop-distribution/runtime-verification/electron-builder-runtime-resources.test.mjs',
  'src/shared/__tests__/process-host/windows-command-line.win32.test.ts',
  'src/shared/__tests__/process-host/windows-cmd-shim-resolution.test.ts',
  'src/shared/__tests__/process-host/windows-tree-kill-late-taskkill.win32.test.ts',
  'src/main/windows/windows-process-tree-command-line-patch.test.ts',
  'src/main/cli/wsl/wsl-cli-powershell-boundary.test.ts',
  'src/main/mio-profiles/profile-index-store.test.ts',
  'src/shared/secure-storage/secure-path-windows-acl.win32.test.ts',
  'src/shared/agent-session/lifecycle/launch/agent-session-setup-commands.windows.test.ts',
  'src/main/runtime/rpc/server/pairing/unreadable-secret-store-preservation.win32.test.ts',
  'src/cli/orchestration/recovery/orchestration-mutation-recovery.test.ts',
  'src/main/cli/launchers/cli-dev-launcher.win32.test.ts'
]

const WINDOWS_BOUNDARY_PREFIXES = [
  '.npmrc',
  'pnpm-workspace.yaml',
  'config/pnpmfile.cjs',
  'config/vitest.config.',
  'config/scripts/vitest-',
  'config/scripts/test-runtime/environment/vitest-',
  'config/scripts/test-runtime/execution-policy/vitest-',
  'config/scripts/test-runtime/dom/vitest-',
  'config/scripts/test-runtime/module-cache/vitest-',
  'config/scripts/test-runtime/node-worker/vitest-',
  'config/scripts/test-runtime/sqlite-admission/vitest-',
  'config/scripts/ci-unit-',
  'config/scripts/ci/unit-selection/dependency-graph/ci-unit-',
  'config/scripts/ci/unit-selection/ci-unit-',
  'config/scripts/ci/unit-cache/ci-unit-',
  'config/scripts/ci/sharding/ci-unit-',
  'config/scripts/workspace-source-exports',
  'config/scripts/workspace/source-exports/workspace-source-exports',
  'config/dark-build-switches.',
  '.github/actions/prepare-windows-package-rust/',
  'config/scripts/native-build/windows/',
  'native/windows-agent-hook/',
  'native/windows-cli-launcher/',
  'native/windows-security/',
  ...NATIVE_RUNTIME_PREFIXES,
  'src/packages/process-host/',
  'src/cli/orchestration/recovery/orchestration-mutation-recovery',
  'src/main/cli/command-paths/cli-install-path-format',
  'src/main/cli/launchers/cli-dev-launcher',
  'src/main/cli/wsl/',
  'src/main/codex/hooks/',
  'src/main/external-editors/external-editor-launch',
  'src/main/mio-profiles/',
  'src/main/persistence/profile-state/',
  'src/main/runtime/files/watch/windows-file-watch',
  'src/main/runtime/rpc/server/pairing/',
  'src/main/windows/',
  'src/shared/agent-launch/startup/setup-agent-sequencing',
  'src/shared/agent-session/lifecycle/launch/agent-session-setup-commands',
  'src/shared/file-watch/windows-',
  'src/shared/file-write/windows-',
  'src/shared/mio-profiles/',
  'src/shared/secure-storage/'
]

export function isWindowsBoundaryPath(file) {
  return (
    WINDOWS_BOUNDARY_TESTS.includes(file) ||
    WINDOWS_BOUNDARY_PREFIXES.some((prefix) => file.startsWith(prefix))
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(WINDOWS_BOUNDARY_TESTS.join('\n'))
}
