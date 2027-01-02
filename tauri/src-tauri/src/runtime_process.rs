use crate::crash_reports::{self, RuntimeUncapturedExit};
use crate::runtime_pairing_pipe::{PairingPipe, PendingPairingRequest};
use crate::runtime_readiness::drain_readiness;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
struct RuntimeSlot {
    child: Option<Child>,
    pairing: Option<String>,
    pairing_pipe: Option<Arc<PairingPipe>>,
    error: Option<String>,
    closed: bool,
    uncaptured_exit: Option<RuntimeUncapturedExit>,
}

pub struct MiodRuntime {
    slot: Mutex<RuntimeSlot>,
    close_requested: AtomicBool,
    resource_root: Option<PathBuf>,
}

#[derive(Serialize)]
pub struct RuntimeStatus {
    state: &'static str,
    error: Option<String>,
}

impl RuntimeSlot {
    fn refresh(&mut self) -> Result<(), String> {
        if let Some(child) = &mut self.child {
            if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
                let had_pairing = self.pairing.is_some();
                let expected = self.closed;
                self.child = None;
                self.pairing = None;
                if let Some(pipe) = self.pairing_pipe.take() {
                    pipe.close();
                }
                self.error = Some(format!("Node runtime exited: {status}"));
                // Why: an owner-signalled shutdown is expected teardown; any
                // other exit is an uncaptured process crash, converted into a
                // pending crash report on the next status poll.
                if !expected {
                    self.uncaptured_exit = Some(RuntimeUncapturedExit {
                        exit_code: status.code(),
                        had_pairing,
                    });
                }
            }
        }
        Ok(())
    }

    fn signal_owner_close(&mut self) {
        self.closed = true;
        self.pairing = None;
        if let Some(pipe) = self.pairing_pipe.take() {
            pipe.close();
        }
        if let Some(child) = &mut self.child {
            // EOF lets miod finish durable shutdown without stopping persistent PTYs.
            drop(child.stdin.take());
        }
    }

    fn close_owner(&mut self) {
        self.signal_owner_close();
        if let Some(mut child) = self.child.take() {
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        }
    }
}

impl MiodRuntime {
    pub fn new(resource_root: Option<PathBuf>) -> Self {
        Self {
            slot: Mutex::new(RuntimeSlot::default()),
            close_requested: AtomicBool::new(false),
            resource_root,
        }
    }

    pub fn prewarm(self: Arc<Self>, app: tauri::AppHandle) {
        tauri::async_runtime::spawn_blocking(move || {
            let _ = self.pairing(Some(app));
        });
    }

    pub fn close_owner(&self) {
        self.close_requested.store(true, Ordering::Release);
        if let Ok(mut slot) = self.slot.lock() {
            slot.close_owner();
        }
    }

    #[allow(dead_code)]
    fn take_uncaptured_exit(&self) -> Option<RuntimeUncapturedExit> {
        self.slot.lock().ok()?.uncaptured_exit.take()
    }

    pub fn close_owner_and_wait(&self, timeout: Duration) -> Result<(), String> {
        self.close_requested.store(true, Ordering::Release);
        {
            let mut slot = self
                .slot
                .lock()
                .map_err(|_| "Runtime lifecycle lock unavailable.")?;
            slot.signal_owner_close();
        }
        let deadline = Instant::now() + timeout;
        loop {
            {
                let mut slot = self
                    .slot
                    .lock()
                    .map_err(|_| "Runtime lifecycle lock unavailable.")?;
                slot.refresh()?;
                if slot.child.is_none() {
                    return Ok(());
                }
            }
            if Instant::now() >= deadline {
                return Err(
                    "The local runtime is still saving state. Wait and retry restarting Mio."
                        .into(),
                );
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    fn send_mobile_pairing(
        &self,
        request: serde_json::Value,
    ) -> Result<PendingPairingRequest, String> {
        let mut slot = self
            .slot
            .lock()
            .map_err(|_| "Runtime lifecycle lock unavailable.")?;
        slot.refresh()?;
        let pipe = slot
            .pairing_pipe
            .clone()
            .ok_or("Runtime pairing is unavailable.")?;
        let input = slot
            .child
            .as_mut()
            .and_then(|child| child.stdin.as_mut())
            .ok_or("Runtime input closed.")?;
        pipe.send(input, request)
    }

    fn pairing(&self, app: Option<tauri::AppHandle>) -> Result<String, String> {
        // One lifecycle lock serializes concurrent renderer startup/reload requests.
        let mut slot = self
            .slot
            .lock()
            .map_err(|_| "Runtime lifecycle lock unavailable.")?;
        if self.close_requested.load(Ordering::Acquire) {
            return Err("Runtime owner is closing.".into());
        }
        slot.refresh()?;
        if let Some(pairing) = &slot.pairing {
            return Ok(pairing.clone());
        }
        if slot.child.is_some() {
            return Err(slot
                .error
                .clone()
                .unwrap_or_else(|| "Previous runtime is still stopping.".into()));
        }
        let mut child = launch_runtime(self.resource_root.as_deref())?;
        let stdout = child.stdout.take().ok_or("Runtime stdout unavailable.")?;
        let (sender, receiver) = std::sync::mpsc::channel();
        let pairing_pipe = Arc::new(PairingPipe::default());
        let reader_pipe = pairing_pipe.clone();
        std::thread::spawn(move || {
            drain_readiness(stdout, sender, |line| {
                if let Some(app) = &app {
                    if let Some(request) =
                        crate::browser_session::DesktopProfileRequest::parse(line)
                    {
                        let response = request.reply(app);
                        let runtime = app.state::<Arc<MiodRuntime>>();
                        if let Ok(mut slot) = runtime.slot.lock() {
                            if slot
                                .pairing_pipe
                                .as_ref()
                                .is_some_and(|pipe| Arc::ptr_eq(pipe, &reader_pipe))
                            {
                                if let Some(input) =
                                    slot.child.as_mut().and_then(|child| child.stdin.as_mut())
                                {
                                    let _ = input.write_all(&response);
                                }
                            }
                        }
                        return;
                    }
                }
                reader_pipe.receive(
                    line,
                    &|| {
                        if let Some(app) = &app {
                            let _ = app.emit("mio:mobile-devices-changed", ());
                        }
                    },
                    &|notice| {
                        if let Some(app) = &app {
                            let _ = app.emit_to("main", "mio:desktop-owner-notice", notice);
                        }
                    },
                    &|event, payload| {
                        if let Some(app) = &app {
                            let _ = app.emit_to("main", event, payload);
                        }
                    },
                    &|| {
                        if let Some(app) = &app {
                            let app_handle = app.clone();
                            let _ = app.run_on_main_thread(move || {
                                crate::show_main_window_in_background(&app_handle);
                            });
                        }
                    },
                );
            });
            reader_pipe.close();
        });
        slot.child = Some(child);
        let deadline = Instant::now() + Duration::from_secs(60);
        let result = loop {
            let readiness = receiver.recv_timeout(Duration::from_millis(100));
            if self.close_requested.load(Ordering::Acquire) {
                return Err("Runtime owner is closing.".into());
            }
            match readiness {
                Ok(result) => break result,
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                    break Err("Runtime output closed.".into());
                }
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                    slot.refresh()?;
                    if slot.child.is_none() {
                        break Err(slot.error.clone().unwrap_or_default());
                    }
                    if Instant::now() >= deadline {
                        break Err("Node runtime readiness timed out.".into());
                    }
                }
            }
        };
        match result {
            Ok(pairing) => {
                slot.pairing = Some(pairing.clone());
                slot.pairing_pipe = Some(pairing_pipe);
                slot.error = None;
                Ok(pairing)
            }
            Err(error) => {
                if let Some(child) = &mut slot.child {
                    if let Some(mut input) = child.stdin.take() {
                        let _ = input.write_all(b"stop\n");
                    }
                }
                slot.error = Some(error.clone());
                Err(error)
            }
        }
    }
}

fn resolve_packaged_miod_template(resource_root: &Path, appdir: Option<&Path>) -> Option<PathBuf> {
    // Linux bundles keep miod-template under usr/share so linuxdeploy never scans foreign-target ELFs in usr/lib.
    let candidates = [
        Some(
            resource_root
                .join("miod")
                .join("resources")
                .join("miod-template"),
        ),
        resource_root
            .parent()
            .and_then(Path::parent)
            .map(|prefix| prefix.join("share").join("Mio").join("miod-template")),
        appdir.map(|dir| {
            dir.join("usr")
                .join("share")
                .join("Mio")
                .join("miod-template")
        }),
    ];
    candidates.into_iter().flatten().find(|path| path.is_dir())
}

fn launch_runtime(resource_root: Option<&Path>) -> Result<Child, String> {
    // Tauri's resource_dir() returns a canonicalized `\\?\` verbatim path on
    // Windows; Node.exe and CreateProcess handle plain drive paths more
    // reliably for cwd/argv, so strip the prefix.
    fn strip_verbatim(path: &Path) -> PathBuf {
        let s = path.as_os_str().to_string_lossy();
        s.strip_prefix(r"\\?\")
            .map(PathBuf::from)
            .unwrap_or_else(|| path.to_path_buf())
    }
    let (root, entry, supervisor, node, profile) = if cfg!(debug_assertions) {
        let root = std::env::var_os("MIO_DEV_REPO_ROOT")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."));
        let entry = root.join(".cache/miod-dev/miod-server.js");
        let supervisor = root.join("tauri/scripts/runtime-supervisor.mjs");
        let node = std::env::var_os("MIO_TAURI_NODE")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(if cfg!(windows) { "node.exe" } else { "node" }));
        let profile = user_data_dir();
        (root, entry, supervisor, node, profile)
    } else {
        let root = resource_root.ok_or("Tauri resource directory is unavailable.")?;
        let bundle = root.join("miod");
        let entry = bundle.join("miod.js");
        let supervisor = bundle.join("tauri-runtime-supervisor.mjs");
        let node = resolve_bundled_node(root, &bundle)?;
        let profile = user_data_dir();
        (root.to_path_buf(), entry, supervisor, node, profile)
    };
    let root = strip_verbatim(&root);
    let entry = strip_verbatim(&entry);
    let supervisor = strip_verbatim(&supervisor);
    let node = strip_verbatim(&node);
    if !entry.is_file() || !supervisor.is_file() {
        return Err(format!(
            "Tauri runtime bundle is incomplete: {} or {} is missing.",
            entry.display(),
            supervisor.display()
        ));
    }
    if cfg!(debug_assertions) {
        if node.is_absolute() && !node.is_file() {
            return Err(format!("Node runtime is missing at {}.", node.display()));
        }
    } else if !node.is_absolute() || !node.is_file() {
        return Err(format!(
            "Bundled Node runtime is missing at {}.",
            node.display()
        ));
    }
    let mut command = Command::new(&node);
    command
        .args([&supervisor, &entry])
        .current_dir(&root)
        .env("MIO_USER_DATA", &profile)
        .env("MIO_BACKGROUND_LAUNCH", "1")
        .env(
            "MIO_TAURI_PACKAGED",
            if cfg!(debug_assertions) { "0" } else { "1" },
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped());
    if !cfg!(debug_assertions) {
        let speech_modules = root.join("node_modules");
        if speech_modules.is_dir() {
            command.env("MIO_SPEECH_RECOGNIZER_DIR", &speech_modules);
        }
        if std::env::var_os("MIO_MIOD_TEMPLATE_PATH").is_none() {
            let appdir = std::env::var_os("APPDIR").map(PathBuf::from);
            if let Some(template_dir) = resolve_packaged_miod_template(&root, appdir.as_deref()) {
                command.env("MIO_MIOD_TEMPLATE_PATH", &template_dir);
            }
        }
    }
    let stderr_target = profile.join("miod-supervisor-stderr.log").into_os_string();
    // Only the process that created the profile can discount its own launcher logs.
    command.env_remove("MIO_TAURI_CREATED_PROFILE");
    if let Some(parent) = profile.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if std::fs::create_dir(&profile).is_ok() {
        command.env("MIO_TAURI_CREATED_PROFILE", "1");
    }
    match std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&stderr_target)
    {
        Ok(file) => {
            command.stderr(Stdio::from(file));
        }
        Err(_) => {
            command.stderr(Stdio::null());
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let diag_path = profile.join("miod-launch-diag.log");
    let mut child = command
        .spawn()
        .map_err(|error| format!("Failed to start Node supervisor: {error}"))?;
    {
        let pid = child.id();
        let alive = matches!(child.try_wait(), Ok(None));
        let _ = std::fs::create_dir_all(&profile);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&diag_path)
        {
            use std::io::Write as _;
            let _ = writeln!(
                f,
                "[launch] pid={} alive_after_spawn={} node={} supervisor={} entry={}",
                pid,
                alive,
                node.display(),
                supervisor.display(),
                entry.display()
            );
        }
    }
    Ok(child)
}

fn resolve_bundled_node(resource_root: &Path, bundle: &Path) -> Result<PathBuf, String> {
    let marker = std::fs::read_to_string(bundle.join(".runtime-node"))
        .map_err(|error| format!("Could not read the bundled Node marker: {error}"))?;
    let hash = marker.trim();
    if hash.is_empty() || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("The bundled Node marker is invalid.".into());
    }
    let executable = if cfg!(windows) {
        "node.exe"
    } else {
        "bin/node"
    };
    Ok(resource_root
        .join("runtimes")
        .join(format!("node-{hash}"))
        .join(executable))
}

fn profile_at(base: &Path, legacy_dir: Option<&str>) -> PathBuf {
    let current = base.join("mio");
    if current.exists() {
        return current;
    }
    if let Some(legacy) = legacy_dir {
        let legacy = base.join(legacy);
        if [
            "orca-profile-index.json",
            "orca-profile-index.json.bak",
            "orca-data.json",
            "orca-data.json.bak.1",
        ]
        .iter()
        .any(|name| legacy.join(name).is_file())
        {
            return legacy;
        }
    }
    current
}

fn default_packaged_profile() -> PathBuf {
    let home = || {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
    };
    if cfg!(windows) {
        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        profile_at(&base, Some("ADE"))
    } else if cfg!(target_os = "macos") {
        profile_at(&home().join("Library/Application Support"), None)
    } else {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home().join(".config"));
        profile_at(&base, Some("ADE"))
    }
}

/// Use one profile path for runtime startup and native readers.
pub fn user_data_dir() -> PathBuf {
    if cfg!(feature = "gui-isolation") {
        return std::env::var_os("MIO_USER_DATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| panic!("gui-isolation runtime requires MIO_USER_DATA"));
    }
    if cfg!(debug_assertions) {
        if let Some(path) = std::env::var_os("MIO_TAURI_RUNTIME_PROFILE")
            .or_else(|| std::env::var_os("MIO_USER_DATA"))
            .or_else(|| std::env::var_os("MIO_USER_DATA_PATH"))
        {
            return PathBuf::from(path);
        }
    }
    if let Some(path) =
        std::env::var_os("MIO_DESKTOP_USER_DATA").or_else(|| std::env::var_os("ADE_USER_DATA"))
    {
        return PathBuf::from(path);
    }
    if cfg!(debug_assertions) {
        return std::env::var_os("MIO_DEV_REPO_ROOT")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
            .join(".cache/tauri-miod-profile");
    }
    default_packaged_profile()
}

#[tauri::command]
pub async fn mio_runtime_pairing(
    app: tauri::AppHandle,
    runtime: State<'_, Arc<MiodRuntime>>,
) -> Result<String, String> {
    let runtime = Arc::clone(runtime.inner());
    tauri::async_runtime::spawn_blocking(move || runtime.pairing(Some(app)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn mio_mobile_pairing(
    app: tauri::AppHandle,
    runtime: State<'_, Arc<MiodRuntime>>,
    request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let action = request.get("action").and_then(serde_json::Value::as_str);
    if action == Some("open-network-settings") {
        if crate::gui_isolation::compiled_isolation() {
            return Ok(serde_json::Value::Bool(false));
        }
        return Ok(serde_json::Value::Bool(
            cfg!(windows)
                && app
                    .opener()
                    .open_url("ms-settings:network-status", None::<&str>)
                    .is_ok(),
        ));
    }
    let timeout = Duration::from_secs(match action {
        Some("firewall-repair") => 310,
        Some("auth-connect") => 360,
        Some("auth-refresh" | "auth-sign-out") => 120,
        _ => 30,
    });
    let runtime = Arc::clone(runtime.inner());
    let pending =
        tauri::async_runtime::spawn_blocking(move || runtime.send_mobile_pairing(request))
            .await
            .map_err(|error| error.to_string())??;
    pending.receive(timeout).await
}

#[tauri::command]
pub fn mio_runtime_status(
    app: tauri::AppHandle,
    runtime: State<'_, Arc<MiodRuntime>>,
    crash_reports: State<'_, crate::crash_reports::CrashReportState>,
) -> Result<RuntimeStatus, String> {
    let runtime = Arc::clone(runtime.inner());
    let status = {
        let Ok(mut slot) = runtime.slot.try_lock() else {
            return Ok(RuntimeStatus {
                state: "starting",
                error: None,
            });
        };
        slot.refresh()?;
        RuntimeStatus {
            state: if slot.closed {
                "stopped"
            } else if slot.pairing.is_some() {
                "ready"
            } else if slot.error.is_some() {
                "failed"
            } else {
                "idle"
            },
            error: slot.error.clone(),
        }
    };
    if let Some(exit) = runtime.take_uncaptured_exit() {
        if let Err(error) = crash_reports::record_runtime_exit(&app, &crash_reports, exit) {
            eprintln!("mio runtime crash report unavailable: {error}");
        }
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closing_an_idle_owner_prevents_future_launches() {
        let runtime = MiodRuntime::new(None);
        runtime.close_owner();
        assert!(runtime.pairing(None).unwrap_err().contains("closing"));
        runtime.close_owner();
    }

    #[test]
    fn waits_for_the_owned_runtime_to_finish_after_eof() {
        let runtime = runtime_with_shutdown_child();
        runtime
            .close_owner_and_wait(Duration::from_secs(10))
            .unwrap();
        let slot = runtime.slot.lock().unwrap();
        assert!(slot.closed);
        assert!(slot.child.is_none());
        assert!(slot.pairing.is_none());
        drop(slot);
        assert!(runtime.pairing(None).unwrap_err().contains("closing"));
        runtime.close_owner_and_wait(Duration::ZERO).unwrap();
    }

    #[test]
    fn a_shutdown_timeout_retains_the_child_for_a_later_retry() {
        let runtime = runtime_with_shutdown_child();
        assert!(runtime
            .close_owner_and_wait(Duration::ZERO)
            .unwrap_err()
            .contains("still saving state"));
        assert!(runtime.slot.lock().unwrap().child.is_some());
        runtime
            .close_owner_and_wait(Duration::from_secs(10))
            .unwrap();
        assert!(runtime.slot.lock().unwrap().child.is_none());
    }

    fn runtime_with_shutdown_child() -> MiodRuntime {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                "runtime_process::tests::runtime_shutdown_child",
                "--ignored",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let runtime = MiodRuntime::new(None);
        {
            let mut slot = runtime.slot.lock().unwrap();
            slot.child = Some(command.spawn().unwrap());
            slot.pairing = Some("test-pairing".into());
        }
        runtime
    }

    #[test]
    #[ignore = "Child fixture used by the runtime shutdown tests"]
    fn runtime_shutdown_child() {
        use std::io::Read;
        let mut input = Vec::new();
        std::io::stdin().read_to_end(&mut input).unwrap();
        std::thread::sleep(Duration::from_millis(250));
    }

    #[test]
    #[ignore = "Child fixture used by the runtime exit-capture tests"]
    fn runtime_exit_child() {
        let code = std::env::var("MIO_TEST_EXIT_CODE")
            .ok()
            .and_then(|value| value.parse::<i32>().ok())
            .unwrap_or(3);
        std::process::exit(code);
    }

    fn runtime_with_exit_child(code: &str) -> MiodRuntime {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                "runtime_process::tests::runtime_exit_child",
                "--ignored",
            ])
            .env("MIO_TEST_EXIT_CODE", code)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let runtime = MiodRuntime::new(None);
        {
            let mut slot = runtime.slot.lock().unwrap();
            slot.child = Some(command.spawn().unwrap());
            slot.pairing = Some("test-pairing".into());
        }
        runtime
    }

    #[test]
    fn unexpected_child_exit_is_captured_for_crash_reporting() {
        let runtime = runtime_with_exit_child("3");
        let deadline = Instant::now() + Duration::from_secs(10);
        let exit = loop {
            {
                let mut slot = runtime.slot.lock().unwrap();
                slot.refresh().unwrap();
            }
            if let Some(exit) = runtime.take_uncaptured_exit() {
                break exit;
            }
            if Instant::now() >= deadline {
                panic!("child exit was not observed");
            }
            std::thread::sleep(Duration::from_millis(50));
        };
        assert_eq!(exit.exit_code, Some(3));
        assert!(exit.had_pairing);
        // Why: latest-wins dedupe; the drain is one-shot.
        assert!(runtime.take_uncaptured_exit().is_none());
    }

    #[test]
    fn expected_shutdown_exit_is_not_captured() {
        let runtime = runtime_with_shutdown_child();
        runtime.close_owner();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            {
                let mut slot = runtime.slot.lock().unwrap();
                slot.refresh().unwrap();
                if slot.child.is_none() {
                    break;
                }
            }
            if Instant::now() >= deadline {
                panic!("shutdown child did not exit");
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(runtime.take_uncaptured_exit().is_none());
    }

    #[test]
    fn resolves_packaged_miod_template_across_platform_layouts() {
        let base =
            std::env::temp_dir().join(format!("mio-template-resolve-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let root = base.join("usr").join("lib").join("Mio");
        let appdir = base.join("appdir");
        std::fs::create_dir_all(&root).unwrap();
        assert!(resolve_packaged_miod_template(&root, Some(&appdir)).is_none());

        let appdir_share = appdir
            .join("usr")
            .join("share")
            .join("Mio")
            .join("miod-template");
        std::fs::create_dir_all(&appdir_share).unwrap();
        assert_eq!(
            resolve_packaged_miod_template(&root, Some(&appdir)),
            Some(appdir_share.clone())
        );

        let usr_share = base
            .join("usr")
            .join("share")
            .join("Mio")
            .join("miod-template");
        std::fs::create_dir_all(&usr_share).unwrap();
        assert_eq!(
            resolve_packaged_miod_template(&root, Some(&appdir)),
            Some(usr_share.clone())
        );

        let embedded = root.join("miod").join("resources").join("miod-template");
        std::fs::create_dir_all(&embedded).unwrap();
        assert_eq!(
            resolve_packaged_miod_template(&root, Some(&appdir)),
            Some(embedded)
        );

        let _ = std::fs::remove_dir_all(&base);
    }
}
