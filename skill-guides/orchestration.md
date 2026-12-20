---
name: orchestration
description: >-
  Run work in separate Mio worker agents and get their results back. Use when
  the user invokes /orchestration, asks for Mio workers or supervision
  (monitor, task DAGs, ask/reply, decision gates), or asks to split,
  parallelize or fan out code changes across agents, worktrees or branches;
  use Mio workers for those. Also use when the work needs a different agent
  (such as Codex from Claude) or its own Mio workspace: "Have Codex (or
  Claude) review this and report back" means an Mio worker of that agent.
  Also use when you are a dispatched worker (a prompt with Task and Dispatch
  IDs: ask, worker_done). Unless the user asks for Mio workers or a named
  agent, searches, reads and research in your workspace stay with your own
  subagents, even in parallel. Use `mio-cli` to hand work off
  with nothing expected back ("hand off", "handover", "give this to another
  agent", "another worktree"), and for terminal control, shell commands,
  worktree management, and reading or waiting on terminals.
---

# Mio orchestration

If your prompt has a preamble with Task and Dispatch IDs, you are a worker:
follow the preamble. To ask your coordinator, run `ask`, then end your turn;
Mio wakes you with the answer. To hand work off with nothing back, use `mio-cli`.
When you report your effort, take it from the dispatch's `--effort` or your process
argv, not from a numeric `reasoning_effort`: that number is not on a 0–100 scale
(claude-opus-5-5: low=5, medium=10, high=15, xhigh=40).

## Recipe

`MIO` stands for the executable you used to run `skills get`; type it in its
place and use it for every command.

Write multiline text to a file with your file tool, then pass that file: --body-file, --spec-file, git commit -F, gh ... --body-file.
Never use heredocs (<<) or here-strings (<<<); they can hang the shell.
If send, reply or worker-start fails, do only what the CLI prints and keep that file unchanged. Never retry on your own or with a new ID.

```text
MIO orchestration worker-start --environment local --spec "<task>" --worktree current --agent <agent>
```

`--environment local` keeps a command on this machine's Mio whatever
`MIO_ENVIRONMENT` or a pairing code in your shell selects. Put it on every
start you mean to run here, and on the commands that create or list that
Run's Tasks and workers (`run-create`, `task-create`, `task-list`,
`worker-list`) so they reach the same Mio; a start on a paired server takes
`--on <server>` instead.

`<agent>` is an Mio agent id: one the user named, else the agent you are
running as when the worker shares your execution host. Otherwise, such as a
different SSH/WSL host or `--on`, ask the user. `worker-start` does not check
that the CLI is installed; a missing one fails as an `agent_readiness` timeout.

- Start independent workers at the same time, up to about 4 at once, and
  start the rest as those return. Separate tool calls often run one after
  another, so start each group from one shell command: load
  `references/parallel-start.md` for the POSIX and PowerShell forms.
  Then **end your turn**. "Report back" and
  "tell me when it's done" still mean end your turn; Mio wakes you and you
  report then.
- If a receipt has `next`, follow it. When Mio has nothing for you, end your
  turn.
- `--worktree current` uses your workspace. Use a new one only when the user
  asks or sharing would conflict: `--worktree new-child --name <short-name>`
  nests it under yours. For one with no parent, use
  `--worktree new-top-level --repo id:<repoId> --name <short-name>`
  (`MIO repo list --json` gives the id). If nothing needs to come back to you
  (the user will work in those chats), don't start workers; per workspace run
  `MIO worktree create --name <name> --no-parent --agent <agent> --prompt "<brief>" --json`
  and end your turn.
- Pick the machine before you start when the user named another machine for
  this project, now or earlier in this Run, when the work is for another
  project, or when your workspace has no project: load
  `references/placement-and-remote.md` ("Which machine"). Otherwise your
  current workspace's project runs where you are, with no host check.
- Add `--model` only if the user named one. If your agent does not offer it,
  run `MIO agent models` to find and use an installed agent that does.
- If `worker-start` fails, do not rerun it; read `failedStage` and load
  `references/recovery-and-cleanup.md`.
- To talk to a worker, use
  `MIO orchestration send --to dispatch:<dispatch_id> --subject "<clear task title>" --body "<message>"`
  in any state: a working worker gets it when its current turn ends.
  A finished or closed worker you started in this Run can take direct follow-up
  work too instead of starting a second worker with `worker-start`: Mio
  continues it in place or reopens its saved conversation/thread as a follow-up
  Task that reports with `worker_done` (do not pass `--on` for a Dispatch
  follow-up). Use the default `--type status` (or `dispatch`/`handoff`), not
  `--type question` (which refuses finished workers); the `--subject` becomes
  the follow-up task title, and the receipt reports `follow_up`, `reopened`, or
  `started_fresh`. Find a finished worker's `dispatch:<dispatch_id>` from
  `MIO orchestration worker-list`, its Item link, or a bot's
  `MIO bot work list`; if its Item is closed or no longer listed, check
  `MIO bot item list --all` then `MIO bot item show <n>` (do not scan unrelated
  Items). Only the chat coordinating that Run can send follow-ups to its
  finished worker; if `send` refuses with `consumer_fenced` (started from
  another chat) or if a legacy paired-server attachment refuses with
  `dispatch_inactive`, start a new worker in its workspace with
  `worker-start --worktree <selector>` (adding `--on <server>` on a paired
  server; load `references/placement-and-remote.md` first). In the same chat,
  `send` without `--item` continues a finished worker even when it belonged to
  an earlier Item; pass `--item <n>` only for a local finished worker that has
  no Item or already belongs to open Item `<n>` (never pass `--item` to a
  paired-server worker, and do not rebind a worker to a different Item—omit
  `--item`, or reopen its completed Item with
  `MIO bot item set <n> --status in-progress`, asking first if your owner
  canceled it). Only a worker you started counts; unrelated work, an
  independent/blind review, an explicit fresh start, and parallel work each get
  a new worker (the same folder alone is not a continuation).

Never:

- Poll or run watch scripts: a script's plain `check` takes your mail, so it is
  hidden from you and Mio has nothing to wake you with. Mio wakes you.
- Steer or read through a worker's terminal: a worker may be a chat with none.
  Use `send` to steer and
  `MIO orchestration worker-read --dispatch <dispatch_id>` to read its recent
  output; both work for every worker.
- Make checkouts yourself; let `worker-start` create a worker's workspace.

## When Mio wakes you

- In a chat, each message arrives whole as its own message: act on it. A wake
  that names a `check` command (a terminal, or one message too large for a chat
  message) means run that command. Answer a `question` with
  `MIO orchestration reply --id <message_id> --body "<answer>"` when the answer
  follows from the task or the user's instructions; otherwise ask the user first.
  While you ask the user, keep the worker (the question's `from`) waiting with
  `MIO orchestration send --to dispatch:<dispatch_id> --thread-id <message_id> --subject "Asking the user" --body "<what you asked>"`.
- An `escalation` with `stopReason` means the worker stopped without
  `worker_done`: for `lost`, inspect `worker-show` first — the original agent
  may still be running, and `unverifiable` liveness does not authorize sending
  mail or retrying (report the uncertainty instead); for `exited`, process exit
  is confirmed — stop if needed, then retry it or tell the user; for other stop
  reasons, steer it with `send`, stop and retry it, or tell the user.
- A `worker_done` settles its Task; never mark a reported failure completed.
- When every worker has settled, report to the user per Task: outcome,
  evidence, open blockers.
- Lost track? `MIO orchestration inbox --terminal run:<run_id> --limit 50`
  shows mail `check` already handled.

Finished workers close on their own unless `worker-list` gives one a `next`; follow
it. Kept-open workers, including new-workspace ones, stay open for the user.
A closing worker also closes the setup terminal and startup tabs its start opened,
and terminals it created without `--keep-open` (workers started before this version,
or on a legacy paired host, have none); a failed setup stays open.
`send` reopens a closed worker when you need it again.
Start a worker in your workspace with `--keep-open` when the user will keep using
its chat after it reports: they want to watch it or talk to it. To keep one already
started, run
`MIO orchestration worker-keep-open --dispatch <dispatch_id>`.

## Task spec

Make each spec self-contained: the target, the change, constraints, what the
worker may edit, and the evidence that proves it is done. Say what the
deliverable is. A failing command or check the worker runs is a result to
report (succeeded), not a failed Task, unless it keeps the worker from
finishing. A Task that succeeds unblocks its dependents even when its report
lists problems; if a later Task should start only on good results, start it
yourself after reading the report instead of making it depend on this one.
Send fixes to a worker unless the user gave them to you.

If the user said which machine to use, this one ("here") included, or "Which
machine" picked it, a new Task's spec ends with a second line, either a line
break inside the quotes or the last line of a `--spec-file`:

```text
--spec "<task>
Placement: <machine name> (<kind> <id>), <reason>."
```

This machine is `this machine (local)`; a reason is `the user named it`.

Fetch this guide once. Summarize the worker's evidence; rerun checks only for a
gap or contradiction.

## Safety

Silence, a timeout, or `unverifiable` liveness alone never proves exit or authorizes
autonomous recovery. For explicit user cancellation or assignment abandonment,
load `references/recovery-and-cleanup.md`: requesting a guarded stop or fencing an
assignment does not prove its agent stopped.

## References

`MIO skills get orchestration --reference references/<file>.md`

| Situation                                                                 | Reference                            |
| ------------------------------------------------------------------------- | ------------------------------------ |
| Task DAGs, several Runs                                                   | `references/coordinator-loop.md`     |
| Another project or machine, child worktrees, SSH, WSL, a connected server | `references/placement-and-remote.md` |
| Group messages                                                            | `references/messaging-and-gates.md`  |
| A failed or unknown worker; retry, stop, reset                            | `references/recovery-and-cleanup.md` |
| How a worker ends: settled, ended, destroyed                              | `references/worker-teardown.md`      |
| Several independent workers at once                                       | `references/parallel-start.md`       |
| Custom argv or terminal layout                                            | `references/low-level-topology.md`   |
