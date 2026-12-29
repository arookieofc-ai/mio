# Local QA workflow

The desktop starts an optional `QaService` with `AutomationService`. QA state is stored in SQLite, and the local event bus can be replaced through the `WorkflowEventBus` option when the MQ adapter is ready.

`config/scripts/qa/github-webhook-local.ts` starts a local run and receiver for real GitHub App webhook tests. The receiver accepts the App manifest callback at `/github/app/create` and `/github/app/installed`, then accepts issue comments at `/github/app/webhook`.

The issue body keeps a correlation marker. Comments from an unregistered App installation are ignored. Each delivery is deduplicated before it reaches `QaEngine`.

The desktop must be running for execution and synchronization. The QA record, command, bounded test output, feedback and event history are stored in `qa-workflows.sqlite` in the Electron user data directory. Closing the app interrupts execution. Pending tests can be replayed on restart, so test commands should be safe to repeat. The `automation.qa` runtime method configures a command for an automation and reads or acts on its workflow. The automation details page exposes the same state and decision actions for automations with a precheck command. Webhooks are the primary feedback path, with a one-minute GitHub inspection fallback for missed deliveries. There is no automatic QA data purge.

## Transport boundary

`QaEngine` accepts a `WorkflowEventBus` and defaults to `LocalWorkflowBus`. The QA template uses the shared pipeline state machine. Its stages are fixed for this release and independent of the repository's triage pipeline. The trusted desktop UI supplies execution options.

SQLite saves a run revision and its outbound event atomically. Delivery uses a stable event ID, run ID, topic, revision and timestamp. Events contain no command or feedback text. Each consumer reads the authoritative run and ignores stale revisions. The engine claims submission before the external write. Interrupted submissions require reconciliation.

Before submission, GitHub runs verify that the workspace HEAD still matches the commit captured by the self-test. A changed workspace blocks submission until the self-test is run again. QA rule changes are versioned so a completed automation uses the rule that was active when it started.

A future MQ adapter should durably enqueue before resolving publish, keep ordering per run, redeliver failed consumer callbacks, and acknowledge successful consumption. Remote consumers will also need access to shared authoritative state and workspace execution authority. Replacing the bus alone does not enable distributed execution.
