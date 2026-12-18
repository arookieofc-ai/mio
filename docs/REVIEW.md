# Review instructions

Failure in this repo means breaking cross-platform behavior (macOS, Linux, Windows), breaking remote-host or non-git folder workspace flows, leaking secrets or credentials, stealing desktop window focus in background launches or tests, or weakening a verification gate. Those are always Important.

- A claim about behavior needs a file and a line as evidence.
- If a bug is part of a pattern across files, say so once so every case gets fixed together.
- When process, shell, git, or path code changes, check it goes through `@mio/process-host` and `gitExecFileAsync` and builds paths with path utilities, not hardcoded separators.
- When source-control or review code changes, check GitLab and remote hosts are handled alongside GitHub.
- When pipeline, hook, CI, or review policy files change (`.orca/pipeline.json`, `docs/REVIEW.md`, `.claude/**`, `.github/**`), any loosening of a guardrail is Important.
- Skip lockfiles, generated files, and anything CI already checks.
- Style and naming are a Nit. Report five of those at most.
