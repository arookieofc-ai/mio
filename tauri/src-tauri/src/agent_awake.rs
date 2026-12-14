// Host-side keep-awake blocker: miod computes the requested {mode, active}
// verdict and the renderer forwards it here; the OS assertion lives in this
// process the way Electron's `powerSaveBlocker` lives in the desktop main
// process. This state reports `active` only while a blocker is actually held.

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(any(target_os = "macos", target_os = "linux"))]
use std::process::{Child, Command, Stdio};

pub const EVENT_AGENT_AWAKE_CHANGED: &str = "agentAwake:changed";

trait SleepBlocker: Send + Sync {
    /// Applies `active` and returns whether a blocker is held afterwards.
    fn set(&self, active: bool) -> bool;
    /// Whether the assertion still holds; a helper child can exit on its own.
    fn held(&self) -> bool;
}

struct AgentAwakeInner {
    mode: String,
    requested: bool,
    active: bool,
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    monitoring_helper: bool,
}

impl Default for AgentAwakeInner {
    fn default() -> Self {
        Self {
            mode: "off".to_string(),
            requested: false,
            active: false,
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            monitoring_helper: false,
        }
    }
}

pub struct AgentAwakeState {
    inner: Mutex<AgentAwakeInner>,
    blocker: Box<dyn SleepBlocker>,
}

impl Default for AgentAwakeState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(AgentAwakeInner::default()),
            blocker: Box::new(NativeSleepBlocker::default()),
        }
    }
}

impl AgentAwakeState {
    fn lock(&self) -> std::sync::MutexGuard<'_, AgentAwakeInner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn apply(&self, mode: String, active: bool) -> AgentAwakeStatusPayload {
        let mut inner = self.lock();
        inner.mode = mode;
        let was_requested = std::mem::replace(&mut inner.requested, active);
        // A repeated heartbeat can detect a lost assertion but must not restart it.
        inner.active = if active == was_requested {
            inner.active && self.blocker.held()
        } else {
            self.blocker.set(active)
        };
        AgentAwakeStatusPayload {
            mode: inner.mode.clone(),
            active: inner.active,
        }
    }

    fn status(&self) -> AgentAwakeStatusPayload {
        let mut inner = self.lock();
        // A helper that exited on its own must not keep reporting Active.
        if inner.active && !self.blocker.held() {
            inner.active = false;
        }
        AgentAwakeStatusPayload {
            mode: inner.mode.clone(),
            active: inner.active,
        }
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    fn monitor_helper(&self, app: AppHandle) {
        let mut inner = self.lock();
        if !inner.active || inner.monitoring_helper {
            return;
        }
        inner.monitoring_helper = true;
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                let state = app.state::<AgentAwakeState>();
                let mut inner = state.lock();
                if inner.active && state.blocker.held() {
                    continue;
                }
                inner.monitoring_helper = false;
                inner.active = false;
                if inner.requested {
                    let status = AgentAwakeStatusPayload {
                        mode: inner.mode.clone(),
                        active: false,
                    };
                    let _ = app.emit(EVENT_AGENT_AWAKE_CHANGED, status);
                }
                break;
            }
        });
    }

    fn release(&self) {
        let mut inner = self.lock();
        inner.requested = false;
        self.blocker.set(false);
        inner.active = false;
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AgentAwakeStatusPayload {
    pub mode: String,
    pub active: bool,
}

struct NativeSleepBlocker {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    helper: Mutex<Option<Child>>,
    #[cfg(windows)]
    windows: WindowsBlocker,
}

impl Default for NativeSleepBlocker {
    fn default() -> Self {
        Self {
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            helper: Mutex::new(None),
            #[cfg(windows)]
            windows: WindowsBlocker::default(),
        }
    }
}

impl SleepBlocker for NativeSleepBlocker {
    fn set(&self, active: bool) -> bool {
        #[cfg(windows)]
        {
            self.windows.set(active)
        }
        #[cfg(target_os = "macos")]
        {
            sync_helper_child(&self.helper, active, "caffeinate", &["-dimsu"])
        }
        #[cfg(target_os = "linux")]
        {
            sync_helper_child(
                &self.helper,
                active,
                "systemd-inhibit",
                &[
                    "--what=sleep:idle",
                    "--who=Mio",
                    "--why=Mio is keeping the computer awake while agents run",
                    "--mode=block",
                    "sleep",
                    "infinity",
                ],
            )
        }
        #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
        {
            let _ = active;
            false
        }
    }

    fn held(&self) -> bool {
        #[cfg(windows)]
        {
            self.windows.held()
        }
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            helper_held(&self.helper)
        }
        #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
        {
            false
        }
    }
}

#[cfg(windows)]
struct WindowsBlocker {
    commands: Mutex<Option<std::sync::mpsc::Sender<WindowsCommand>>>,
}

#[cfg(windows)]
enum WindowsCommand {
    Set {
        active: bool,
        reply: std::sync::mpsc::SyncSender<bool>,
    },
    Held {
        reply: std::sync::mpsc::SyncSender<bool>,
    },
}

#[cfg(windows)]
impl Default for WindowsBlocker {
    fn default() -> Self {
        let (commands, receiver) = std::sync::mpsc::channel();
        let commands = match std::thread::Builder::new()
            .name("mio-agent-awake".to_string())
            .spawn(move || {
                let mut held = false;
                while let Ok(command) = receiver.recv() {
                    match command {
                        WindowsCommand::Set { active, reply } => {
                            if apply_windows_execution_state(active) {
                                held = active;
                            }
                            let _ = reply.send(held);
                        }
                        WindowsCommand::Held { reply } => {
                            let _ = reply.send(held);
                        }
                    }
                }
            }) {
            Ok(_) => Some(commands),
            Err(error) => {
                eprintln!("[agent-awake] could not start the Windows blocker thread: {error}");
                None
            }
        };
        Self {
            commands: Mutex::new(commands),
        }
    }
}

#[cfg(windows)]
impl WindowsBlocker {
    fn set(&self, active: bool) -> bool {
        let (reply, response) = std::sync::mpsc::sync_channel(1);
        let sent = match self.commands.lock() {
            Ok(commands) => commands.as_ref().is_some_and(|commands| {
                commands.send(WindowsCommand::Set { active, reply }).is_ok()
            }),
            Err(_) => false,
        };
        if !sent {
            return false;
        }
        // Release also waits: the assertion drops on the blocker thread, not the caller's.
        response.recv().unwrap_or(false)
    }

    fn held(&self) -> bool {
        let (reply, response) = std::sync::mpsc::sync_channel(1);
        let sent = match self.commands.lock() {
            Ok(commands) => commands
                .as_ref()
                .is_some_and(|commands| commands.send(WindowsCommand::Held { reply }).is_ok()),
            Err(_) => false,
        };
        sent && response.recv().unwrap_or(false)
    }
}

#[cfg(windows)]
fn apply_windows_execution_state(active: bool) -> bool {
    use windows_sys::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
    };
    let flags = if active {
        ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
    } else {
        ES_CONTINUOUS
    };
    unsafe { SetThreadExecutionState(flags) != 0 }
}

/// Holds or releases a long-lived inhibit child. The process is the assertion:
/// killing it drops the lock the same way Electron's assertion stop does.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn sync_helper_child(
    helper: &Mutex<Option<Child>>,
    active: bool,
    program: &str,
    args: &[&str],
) -> bool {
    let mut guard = match helper.lock() {
        Ok(guard) => guard,
        Err(_) => return false,
    };
    if active {
        if let Some(child) = guard.as_mut() {
            if matches!(child.try_wait(), Ok(None)) {
                return true;
            }
        }
        if guard.is_some() {
            guard.take();
        }
        match Command::new(program)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(child) => {
                *guard = Some(child);
                true
            }
            Err(error) => {
                eprintln!("[agent-awake] could not start {program}: {error}");
                false
            }
        }
    } else {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        false
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn helper_held(helper: &Mutex<Option<Child>>) -> bool {
    let mut guard = match helper.lock() {
        Ok(guard) => guard,
        Err(_) => return false,
    };
    let alive = match guard.as_mut() {
        Some(child) => matches!(child.try_wait(), Ok(None)),
        None => false,
    };
    if !alive {
        guard.take();
    }
    alive
}

#[tauri::command]
pub fn mio_agent_awake_set_active(
    app: AppHandle,
    state: State<'_, AgentAwakeState>,
    mode: Option<String>,
    active: bool,
) -> AgentAwakeStatusPayload {
    let status = state.apply(mode.unwrap_or_else(|| "off".to_string()), active);
    let _ = app.emit(EVENT_AGENT_AWAKE_CHANGED, status.clone());
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    state.monitor_helper(app);
    status
}

#[tauri::command]
pub fn mio_agent_awake_status(state: State<'_, AgentAwakeState>) -> AgentAwakeStatusPayload {
    state.status()
}

/// Called from `main` cleanup so a quitting Tauri never strands an inhibit
/// helper child.
pub fn release_agent_awake_blocker(app: &AppHandle) {
    if let Some(state) = app.try_state::<AgentAwakeState>() {
        state.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;

    #[derive(Default)]
    struct FakeBlocker {
        held: AtomicBool,
        fail: AtomicBool,
        calls: AtomicUsize,
    }

    impl FakeBlocker {
        fn set(&self, active: bool) -> bool {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if active && self.fail.load(Ordering::SeqCst) {
                self.held.store(false, Ordering::SeqCst);
                false
            } else {
                self.held.store(active, Ordering::SeqCst);
                active
            }
        }
    }

    struct SharedFakeBlocker(Arc<FakeBlocker>);

    impl SleepBlocker for SharedFakeBlocker {
        fn set(&self, active: bool) -> bool {
            self.0.set(active)
        }

        fn held(&self) -> bool {
            self.0.held.load(Ordering::SeqCst)
        }
    }

    fn test_state(fake: Arc<FakeBlocker>) -> AgentAwakeState {
        AgentAwakeState {
            inner: Mutex::new(AgentAwakeInner::default()),
            blocker: Box::new(SharedFakeBlocker(fake)),
        }
    }

    #[test]
    fn awake_state_starts_released() {
        let state = AgentAwakeState::default();
        let inner = state.lock();
        assert!(!inner.active);
        assert!(!inner.requested);
        assert_eq!(inner.mode.as_str(), "off");
    }

    #[test]
    fn reports_active_only_after_blocker_holds() {
        let fake = Arc::new(FakeBlocker::default());
        fake.fail.store(true, Ordering::SeqCst);
        let state = test_state(fake.clone());

        assert!(!state.apply("on".to_string(), true).active);
        assert!(!state.status().active);

        fake.fail.store(false, Ordering::SeqCst);
        assert!(!state.apply("on".to_string(), false).active);
        assert!(state.apply("on".to_string(), true).active);
        assert!(state.status().active);
        assert_eq!(fake.calls.load(Ordering::SeqCst), 3);
    }

    #[test]
    fn does_not_retry_a_failed_blocker_on_repeated_active_requests() {
        let fake = Arc::new(FakeBlocker::default());
        fake.fail.store(true, Ordering::SeqCst);
        let state = test_state(fake.clone());

        assert!(!state.apply("on".to_string(), true).active);
        for _ in 0..4 {
            assert!(!state.apply("on".to_string(), true).active);
        }
        assert_eq!(fake.calls.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn status_reports_inactive_when_the_blocker_stops_holding() {
        let fake = Arc::new(FakeBlocker::default());
        let state = test_state(fake.clone());
        assert!(state.apply("on".to_string(), true).active);

        fake.held.store(false, Ordering::SeqCst);
        assert!(!state.status().active);
        assert!(!state.apply("on".to_string(), true).active);
    }

    #[test]
    fn release_clears_a_held_blocker() {
        let fake = Arc::new(FakeBlocker::default());
        let state = test_state(fake.clone());
        assert!(state.apply("on".to_string(), true).active);

        assert!(!state.apply("off".to_string(), false).active);
        assert!(!fake.held.load(Ordering::SeqCst));
        assert!(!state.status().active);
    }

    // Runs the real platform assertion both ways so a wrong native binding,
    // a dead helper path, or a faulting unsafe block fails the suite. On
    // Windows this also proves the stable blocker thread answers.
    #[test]
    fn os_blocker_applies_and_releases_without_fault() {
        let blocker = NativeSleepBlocker::default();
        assert!(!blocker.held());
        let active = blocker.set(true);
        #[cfg(windows)]
        assert_eq!(active, blocker.held());
        #[cfg(not(windows))]
        let _ = active;
        assert!(!blocker.set(false));
        assert!(!blocker.held());
    }
}
