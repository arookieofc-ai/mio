# Niubash terminals

[Niubash](https://github.com/unixwin/niubash) is a native Bash-compatible shell, not an
AI agent. Its executable is `niu.exe` on Windows and `niu` on macOS/Linux. Install it
separately and add its directory to the execution host's `PATH`; Mio does not bundle
or install Niubash.

## Windows

- Open the new-terminal menu and choose **Niubash** when Mio detects it.
- To make it the default, open **Settings → Terminal → Windows Shell → Niubash**.
  This affects new panes only. Initial Windows setup also offers the detected shell.
- From the Mio CLI, use `mio terminal create --help` for workspace arguments and
  pass `--shell niu` (or `--shell niu.exe`). `--command niu` would instead start it
  inside the default shell.

Mio launches an interactive Niubash process directly in the workspace directory.
It uses POSIX command quoting but preserves native Windows paths and the
semicolon-separated `PATH`; it never sends Niubash through Git Bash's MSYS wrappers
or `cygpath`. Your `~/.niubashrc` remains Niubash's own configuration.

Windows setup scripts without a shebang remain batch scripts. Shell setup scripts
run through Niubash with native paths rather than Git Bash's `/c/...` spelling.

### Codex in native chat

Packaged Windows x64 builds can run Codex commands directly through Niubash.
Mio detects `niu.exe` on the execution host independently of the terminal preference.
An explicit Codex command or arguments take precedence. If the installed CLI is newer
than the bundled build or its version cannot be read, Mio keeps the installed CLI
to protect account data. Commands may then run through PowerShell.

The [Codex Niubash workflow](.github/workflows/codex-niubash.yml) checks the latest
stable Codex release every six hours and supports manual runs on `main`. It pins the
source commit, V8 inputs and Windows archive checksum, then builds and verifies the
patched runtime on Windows before opening a pull request. The repository must allow
GitHub Actions to create pull requests. If the patch fails, update `shell.patch`
against the new source and run the workflow checks in a pull request.
The updated runtime ships with the next Windows build after merge.

## macOS and Linux

Set the existing default-shell path setting to your installed `niu` executable, or
use it as your account's shell. Mio's shell-profile discovery includes Niubash when
it is on `PATH`. Windows-specific shell choices are not shown on these hosts.

## Remote execution and compatibility

Availability belongs to the execution host, not the client desktop. Install Niubash
on each host that needs it. The remote capability response has an optional
`niubashAvailable` field; older hosts without Niubash discovery retain their existing
shell choices. Local Windows shell preferences never override SSH command quoting.
Windows Niubash is not offered for WSL-only projects.

Mio does not inject its Bash-specific shell wrappers into Niubash.
