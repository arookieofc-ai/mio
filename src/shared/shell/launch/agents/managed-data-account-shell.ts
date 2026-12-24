import { nativeCliOverrides } from '../../../agent-launch/environment/native-cli-account-environment'

export const MANAGED_DATA_ACCOUNT_POSIX_RESTORE = `if [[ -n "\${MIO_DATA_ACCOUNT_DATA_HOME:-}" && "\${MIO_DATA_ACCOUNT_PROVIDER:-}" == copilot ]]; then
  export COPILOT_HOME="$MIO_DATA_ACCOUNT_DATA_HOME"
  unset ${nativeCliOverrides.copilot.join(' ')}
elif [[ -n "\${MIO_DATA_ACCOUNT_DATA_HOME:-}" && "\${MIO_DATA_ACCOUNT_PROVIDER:-}" == grok ]]; then
  export GROK_HOME="$MIO_DATA_ACCOUNT_DATA_HOME"
  unset ${nativeCliOverrides.grok.join(' ')}
elif [[ -n "\${MIO_DATA_ACCOUNT_DATA_HOME:-}" ]]; then
  export XDG_DATA_HOME="\${MIO_DATA_ACCOUNT_DATA_HOME}"
  export XDG_STATE_HOME="\${MIO_DATA_ACCOUNT_STATE_HOME}"
  if [[ "\${MIO_DATA_ACCOUNT_PROVIDER:-}" == opencode ]]; then
    export OPENCODE_AUTH_CONTENT=""
    export OPENCODE_DB="opencode.db"
    if [[ -n "\${MIO_DATA_ACCOUNT_CONFIG:-}" ]]; then
      export OPENCODE_CONFIG="\${MIO_DATA_ACCOUNT_CONFIG}"
    fi
  fi
fi`

export const MANAGED_DATA_ACCOUNT_POWERSHELL_RESTORE = `if ($env:MIO_DATA_ACCOUNT_DATA_HOME -and $env:MIO_DATA_ACCOUNT_PROVIDER -eq 'copilot') {
  $env:COPILOT_HOME = $env:MIO_DATA_ACCOUNT_DATA_HOME
  Remove-Item ${nativeCliOverrides.copilot.map((name) => `Env:${name}`).join(',')} -ErrorAction SilentlyContinue
} elseif ($env:MIO_DATA_ACCOUNT_DATA_HOME -and $env:MIO_DATA_ACCOUNT_PROVIDER -eq 'grok') {
  $env:GROK_HOME = $env:MIO_DATA_ACCOUNT_DATA_HOME
  Remove-Item ${nativeCliOverrides.grok.map((name) => `Env:${name}`).join(',')} -ErrorAction SilentlyContinue
} elseif ($env:MIO_DATA_ACCOUNT_DATA_HOME) {
  $env:XDG_DATA_HOME = $env:MIO_DATA_ACCOUNT_DATA_HOME
  $env:XDG_STATE_HOME = $env:MIO_DATA_ACCOUNT_STATE_HOME
  if ($env:MIO_DATA_ACCOUNT_PROVIDER -eq 'opencode') {
    $env:OPENCODE_AUTH_CONTENT = ''
    $env:OPENCODE_DB = 'opencode.db'
    if ($env:MIO_DATA_ACCOUNT_CONFIG) {
      $env:OPENCODE_CONFIG = $env:MIO_DATA_ACCOUNT_CONFIG
    }
  }
}`

export const MANAGED_DATA_ACCOUNT_FISH_RESTORE = `        if test -n "$MIO_DATA_ACCOUNT_DATA_HOME"; and test "$MIO_DATA_ACCOUNT_PROVIDER" = copilot
            set -gx COPILOT_HOME "$MIO_DATA_ACCOUNT_DATA_HOME"
            set -e ${nativeCliOverrides.copilot.join(' ')}
        else if test -n "$MIO_DATA_ACCOUNT_DATA_HOME"; and test "$MIO_DATA_ACCOUNT_PROVIDER" = grok
            set -gx GROK_HOME "$MIO_DATA_ACCOUNT_DATA_HOME"
            set -e ${nativeCliOverrides.grok.join(' ')}
        else if set -q MIO_DATA_ACCOUNT_DATA_HOME; and test -n "$MIO_DATA_ACCOUNT_DATA_HOME"
            set -gx XDG_DATA_HOME "$MIO_DATA_ACCOUNT_DATA_HOME"
            set -gx XDG_STATE_HOME "$MIO_DATA_ACCOUNT_STATE_HOME"
            if test "$MIO_DATA_ACCOUNT_PROVIDER" = opencode
                set -gx OPENCODE_AUTH_CONTENT ''
                set -gx OPENCODE_DB opencode.db
                if set -q MIO_DATA_ACCOUNT_CONFIG; and test -n "$MIO_DATA_ACCOUNT_CONFIG"
                    set -gx OPENCODE_CONFIG "$MIO_DATA_ACCOUNT_CONFIG"
                end
            end
        end`
