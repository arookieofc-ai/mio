<h1 align="center">
  <a href="https://github.com/arookieofc-ai/mio"><img src="resources/build/icon.png" alt="" width="64" valign="middle" /></a>
  Mio (澪)
</h1>

<p align="center">
  <strong>A desktop workspace for running, reviewing, and coordinating AI coding agents.</strong><br/>
  Give every task its own worktree, terminal, browser, and review loop.
</p>

<p align="center">
  <a href="https://github.com/arookieofc-ai/mio/releases"><img src="https://img.shields.io/github/v/release/arookieofc-ai/mio?display_name=tag&amp;style=flat" alt="Latest Mio release" /></a>
  <a href="https://github.com/arookieofc-ai/mio/actions/workflows/mio-ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/arookieofc-ai/mio/mio-ci.yml?branch=main&amp;style=flat&amp;label=checks" alt="Mio checks" /></a>
  <a href="https://github.com/arookieofc-ai/mio/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-4493F8?style=flat-square" alt="Supported platforms: macOS, Windows, and Linux" />
</p>

<p align="center">
  <sub><a href="docs/readme/README.zh-CN.md">中文</a> · <a href="docs/readme/README.ja.md">日本語</a> · <a href="docs/readme/README.ko.md">한국어</a> · <a href="docs/readme/README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.pt.md">Português</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.ru.md">Русский</a></sub>
</p>

<p align="center">
  <a href="docs/site/content/docs/install.mdx"><strong>Install</strong></a> ·
  <a href="docs/site/content/docs/first-session.mdx"><strong>First session</strong></a> ·
  <a href="docs/site/content/docs/index.mdx"><strong>Why Mio</strong></a> ·
  <a href="ROADMAP.md"><strong>Roadmap</strong></a>
</p>

<p align="center">
  <a href="https://github.com/arookieofc-ai/mio/releases"><ins>Download Mio</ins></a>
</p>

<p align="center">
  <img src="docs/assets/readme-hero.jpg" alt="Mio with a coordinator agent, parallel worktrees, and the Mio mobile companion" width="960" />
</p>

## Why Mio

Mio is for developers who want to use several coding agents without giving up the habits that make software work reviewable. Each task can live in a real Git worktree with its own agent process, terminal, browser, and source-control view.

- **Work in parallel.** Start several agents on the same problem, each in an isolated worktree, then compare their diffs.
- **Choose chat or terminal.** Use structured Chat UI when you want a readable conversation, or the raw terminal when you need the agent's complete output.
- **Review before you ship.** Inspect diffs, annotate exact lines, draft commits, and send pull-request feedback back to the agent.
- **Run where the work belongs.** Use the local machine, an SSH host, a Remote Mio Server, or a per-workspace cloud environment.
- **Keep moving away from the desk.** Pair the mobile companion to monitor agents, answer questions, and review worktrees from iOS or Android.

Mio runs the agents and subscriptions you already use. It is not a model, a Git replacement, or a managed VPS service. Remote modes use machines and cloud accounts you control.

## Start in five minutes

1. [Download Mio](https://github.com/arookieofc-ai/mio/releases) for macOS, Windows, or Linux.
2. Open a project and let Mio import the agent settings you already have.
3. Create a worktree and choose an agent such as Claude Code, Codex, Cursor CLI, OpenCode, or Pi.
4. Ask the agent to work, then review its diff in Mio before committing.

The [first-session guide](docs/site/content/docs/first-session.mdx) walks through a three-agent setup from an empty install. The [supported agents guide](docs/site/content/docs/agents/supported.mdx) lists the built-in integrations. Mio also works with any CLI agent that can run in a terminal.

## What you can do in Mio

<table>
<tr>
<td width="50%" valign="middle">

### Parallel agents and worktrees

Split a large task into isolated worktrees, run agents side by side, and keep each result easy to compare or discard.

[Worktrees](docs/site/content/docs/model/worktrees.mdx) · [Orchestration](docs/site/content/docs/cli/orchestration.mdx)

</td>
<td width="50%">
  <a href="docs/site/content/docs/model/worktrees.mdx"><picture><source srcset="docs/assets/readme-features/parallel-worktrees.webp" type="image/webp"><img src="docs/assets/readme-features/parallel-worktrees.poster.jpg" alt="Several isolated worktrees running beside one another in Mio" width="100%" /></picture></a>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Chat, terminal, and session history

Open a supported agent in Chat UI, continue it in a terminal, or return to a saved session without losing its context.

[Chat UI](docs/site/content/docs/agents/native-chat.mdx) · [Session history](docs/site/content/docs/agents/session-history.mdx)

</td>
<td width="50%">
  <a href="docs/site/content/docs/agents/native-chat.mdx"><picture><source srcset="docs/assets/readme-features/chat-or-terminal.webp" type="image/webp"><img src="docs/assets/readme-features/chat-or-terminal.poster.jpg" alt="The same agent conversation shown in Chat UI and a terminal" width="100%" /></picture></a>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Review and ship changes

Read diffs, leave notes on exact lines, draft commits, and push a pull request when the work is ready.

[Review diffs](docs/site/content/docs/review/annotate-ai-diff.mdx) · [Commit and push](docs/site/content/docs/review/commit-push.mdx)

</td>
<td width="50%">
  <a href="docs/site/content/docs/review/annotate-ai-diff.mdx"><picture><source srcset="docs/assets/readme-features/annotate-ai-diffs.webp" type="image/webp"><img src="docs/assets/readme-features/annotate-ai-diffs.poster.jpg" alt="An inline note on a changed diff line in Mio" width="100%" /></picture></a>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Run locally or remotely

Keep the UI on your laptop while agents run on an SSH host, a paired Mio server, or a disposable per-workspace environment.

[Ways to run Mio](docs/site/content/docs/ways-to-run.mdx) · [SSH worktrees](docs/site/content/docs/ssh.mdx)

</td>
<td width="50%">
  <a href="docs/site/content/docs/ways-to-run.mdx"><picture><source srcset="docs/assets/readme-features/remote.webp" type="image/webp"><img src="docs/assets/readme-features/remote.poster.jpg" alt="Choosing a local or remote execution host for a Mio worktree" width="100%" /></picture></a>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Mobile companion

Pair iOS or Android with Mio to monitor agents, answer questions, inspect source control, and switch accounts while you are away from your desk.

[Mobile companion](docs/site/content/docs/mobile.mdx) · [Mio releases](https://github.com/arookieofc-ai/mio/releases)

</td>
<td width="50%">
  <a href="docs/site/content/docs/mobile.mdx"><picture><source srcset="docs/assets/readme-features/mobile-companion.webp" type="image/webp"><img src="docs/assets/readme-features/mobile-companion.poster.jpg" alt="The Mio mobile companion monitoring an agent session" width="100%" /></picture></a>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Browser and CLI tools

Use Design Mode to inspect a real web page, preview files beside your agent, or script worktrees and automations from the Mio CLI.

[Design Mode](docs/site/content/docs/browser/design-mode.mdx) · [Mio CLI](docs/site/content/docs/cli/overview.mdx)

</td>
<td width="50%">
  <a href="docs/site/content/docs/browser/design-mode.mdx"><picture><source srcset="docs/assets/readme-features/design-mode.webp" type="image/webp"><img src="docs/assets/readme-features/design-mode.poster.jpg" alt="Selecting a web page element with Mio Design Mode" width="100%" /></picture></a>
</td>
</tr>
</table>

Other built-in workflows include GitHub and Linear work items, Markdown and image previews, usage and account tracking, automations, computer use, plugins, dictation, and split panes. Browse the [documentation](docs/site/content/docs/index.mdx) for the details.

## Pick where agents run

| Mode                                                                                      | Files and agents live on                       | Good fit                                         |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------ |
| [Local desktop](docs/site/content/docs/first-session.mdx)                                 | Your current computer                          | Fast day-to-day coding                           |
| [SSH target](docs/site/content/docs/ssh.mdx)                                              | A host you already own or administer           | Dev boxes, GPU hosts, and always-on machines     |
| [Remote Mio Server](docs/site/content/docs/remote-servers.mdx)                            | A computer running Mio or mio serve            | Persistent sessions, mobile, and shared runtimes |
| [Cloud VM](docs/site/content/docs/ways-to-run.mdx#4-cloud-vms-per-workspace-environments) | A per-workspace environment from your provider | Disposable, isolated, recipe-defined compute     |

You can mix these modes in one installation. See [Ways to run Mio](docs/site/content/docs/ways-to-run.mdx) for the trade-offs and setup steps.

## Install

### Desktop

Download a release for [macOS, Windows, or Linux](https://github.com/arookieofc-ai/mio/releases).

- **macOS** — open the DMG and move Mio to Applications.
- **Windows** — run the Mio setup executable.
- **Linux** — make the AppImage executable with chmod +x and run it.

The full [install guide](docs/site/content/docs/install.mdx) covers updates and registering the mio CLI.

### Mobile

The mobile companion is in the mobile directory. Pair it with a running Mio desktop or Remote Mio Server using the [mobile guide](docs/site/content/docs/mobile.mdx). Published builds, when available, are listed with the [Mio releases](https://github.com/arookieofc-ai/mio/releases).

## Documentation

- [What is Mio?](docs/site/content/docs/index.mdx) — the short product overview
- [Your first three-agent session](docs/site/content/docs/first-session.mdx) — the quickest hands-on tour
- [Supported agents](docs/site/content/docs/agents/supported.mdx) — built-in agents and integration notes
- [Usage and rate-limit tracking](docs/site/content/docs/agents/usage-tracking.mdx) — usage, limits, and account switching
- [Remote Mio Servers](docs/site/content/docs/remote-servers.mdx) — pair another computer or run mio serve
- [Mio CLI](docs/site/content/docs/cli/overview.mdx) — script worktrees, terminals, browser tasks, and skills
- [Roadmap](ROADMAP.md) — architecture milestones and planned work

## Develop Mio

Mio uses Tauri 2 for the desktop shell, Rust for native operations, and the bundled miod Node runtime for host services. See [Tauri architecture](tauri/README.md), [development notes](docs/development.md), and [Niubash](NIUBASH.md) for platform-specific details.

```bash
pnpm install
pnpm -C mobile install --frozen-lockfile
pnpm dev
pnpm check:changed
pnpm run build:tauri
```

For contribution rules, read [CONTRIBUTING.md](.github/CONTRIBUTING.md). The repository's normal checks are intentionally scoped to changed files, so run pnpm check:changed before opening a pull request.

## Support

- [Open an issue](https://github.com/arookieofc-ai/mio/issues) for a reproducible bug or feature request.
- [Read the documentation](docs/site/content/docs/index.mdx) for setup and troubleshooting.
- [Follow releases](https://github.com/arookieofc-ai/mio/releases) for desktop and mobile builds.

## Project lineage

Mio began from [Orca](https://github.com/stablyai/orca) and is now developed in this repository under the Mio name. The active product, documentation, and release history live here.

## License

Mio is released under the [MIT License](LICENSE). Copyright © 2026 Lovecast Inc.
