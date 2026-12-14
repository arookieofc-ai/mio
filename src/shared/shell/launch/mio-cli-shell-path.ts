// Login profiles can rebuild PATH; re-add Mio's CLI first and Mio's own agent copies last.
export const MIO_CLI_POSIX_PATH_RESTORE = `if [ -n "\${MIO_CLI_BIN_DIR:-}" ]; then
  case "\${PATH:-}" in
    "$MIO_CLI_BIN_DIR"|"$MIO_CLI_BIN_DIR":*) ;;
    *) export PATH="$MIO_CLI_BIN_DIR\${PATH:+:$PATH}" ;;
  esac
fi
if [ -n "\${MIO_MANAGED_AGENT_PATH:-}" ]; then
  case ":\${PATH:-}:" in
    *":$MIO_MANAGED_AGENT_PATH:"*) ;;
    *) export PATH="\${PATH:+$PATH:}$MIO_MANAGED_AGENT_PATH" ;;
  esac
fi`

// Fish equivalent of MIO_CLI_POSIX_PATH_RESTORE; never uses bare fish_add_path (which mutates universal $fish_user_paths).
export const MIO_CLI_FISH_PATH_RESTORE = `if set -q MIO_CLI_BIN_DIR; and test -n "$MIO_CLI_BIN_DIR"
  if not set -q PATH[1]; or test "x$PATH[1]" != "x$MIO_CLI_BIN_DIR"
    set -l _mio_path_rest
    for _mio_path_entry in $PATH
      if test "x$_mio_path_entry" != "x$MIO_CLI_BIN_DIR"
        set -a _mio_path_rest "$_mio_path_entry"
      end
    end
    set -gx PATH "$MIO_CLI_BIN_DIR" $_mio_path_rest
  end
end
if set -q MIO_MANAGED_AGENT_PATH
  for _mio_agent_dir in $MIO_MANAGED_AGENT_PATH
    if test -n "$_mio_agent_dir"; and not contains -- "$_mio_agent_dir" $PATH
      set -gx PATH $PATH "$_mio_agent_dir"
    end
  end
end`
