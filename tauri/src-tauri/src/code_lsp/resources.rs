use super::{LspStatusEvent, ServerKey, ServerSlot, Servers, EVENT_LSP_STATUS};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ServiceMode {
    Light,
    #[default]
    Smart,
    Full,
}

impl ServiceMode {
    pub(super) fn idle(self) -> Duration {
        Duration::from_secs(match self {
            Self::Light => 15,
            Self::Smart => 90,
            Self::Full => 600,
        })
    }

    pub(super) fn budget(self) -> u64 {
        let mib = match self {
            Self::Light => 512,
            Self::Smart => 1536,
            Self::Full => 4096,
        };
        mib * 1024 * 1024
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceUsage {
    pub name: String,
    pub pid: u32,
    pub memory_bytes: Option<u64>,
    pub startup_ms: u64,
}

pub(super) async fn usage(
    servers: &Servers,
    workspace: Option<&Path>,
) -> HashMap<String, Vec<ServiceUsage>> {
    let mut samples = HashMap::<String, Vec<ServiceUsage>>::new();
    for slot in servers.lock().await.values() {
        let Ok(guard) = slot.try_lock() else { continue };
        let Some(server) = guard.as_ref() else {
            continue;
        };
        if server.peer.is_closed() || workspace.is_some_and(|root| !server.root.starts_with(root)) {
            continue;
        }
        if let Some(pid) = server.peer.pid() {
            samples
                .entry(server.server_id.clone())
                .or_default()
                .push(ServiceUsage {
                    name: server.server_id.clone(),
                    pid,
                    memory_bytes: memory_bytes(pid),
                    startup_ms: server.startup_ms,
                });
        }
    }
    samples
}

pub(super) fn watch(servers: Weak<Mutex<HashMap<ServerKey, ServerSlot>>>, app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            let Some(servers) = servers.upgrade() else {
                break;
            };
            reap(&servers, &app).await;
        }
    });
}

async fn reap(servers: &Servers, app: &AppHandle) {
    let mut slots = servers.lock().await;
    let mut total = 0;
    let mut candidates = Vec::new();
    for (key, slot) in slots.iter() {
        let Ok(guard) = slot.try_lock() else { continue };
        let Some(server) = guard.as_ref() else {
            continue;
        };
        let (last, mode) = *server.activity.lock().unwrap();
        let bytes = server.peer.pid().and_then(memory_bytes).unwrap_or_default();
        total += bytes;
        if Arc::strong_count(server) == 1 {
            candidates.push((last, mode, bytes, key.clone()));
        }
    }
    candidates.sort_by_key(|(last, ..)| *last);
    for (last, mode, bytes, key) in candidates {
        let idle = Instant::now().saturating_duration_since(last);
        let Ok(mut guard) = slots[&key].try_lock() else {
            continue;
        };
        let Some(server) = guard.as_ref() else {
            continue;
        };
        if !server.peer.is_closed()
            && idle < mode.idle()
            && (total <= mode.budget() || idle < Duration::from_secs(10))
        {
            continue;
        }
        if server.activity.lock().unwrap().0 != last {
            continue;
        }
        let Some(server) = guard.take() else { continue };
        let server = match Arc::try_unwrap(server) {
            Ok(server) => server,
            Err(in_use) => {
                *guard = Some(in_use);
                continue;
            }
        };
        server.peer.kill();
        total = total.saturating_sub(bytes);
        let _ = app.emit(
            EVENT_LSP_STATUS,
            LspStatusEvent {
                server_id: key.server_id,
                root_path: server.root.to_string_lossy().into_owned(),
                status: "stopped".to_string(),
                message: None,
            },
        );
    }
    slots.retain(|_, slot| {
        Arc::strong_count(slot) > 1 || slot.try_lock().map_or(true, |s| s.is_some())
    });
}

#[cfg(windows)]
pub(super) fn memory_bytes(pid: u32) -> Option<u64> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::{
            ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS},
            Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ},
        },
    };
    // The handle belongs to this sample and is closed on both query outcomes.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut counters = PROCESS_MEMORY_COUNTERS::default();
        let size = std::mem::size_of_val(&counters) as u32;
        let ok = GetProcessMemoryInfo(process, &mut counters, size);
        CloseHandle(process);
        (ok != 0).then_some(counters.WorkingSetSize as u64)
    }
}

#[cfg(target_os = "linux")]
pub(super) fn memory_bytes(pid: u32) -> Option<u64> {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    let rss = status
        .lines()
        .find_map(|line| line.strip_prefix("VmRSS:"))?;
    rss.split_whitespace()
        .next()?
        .parse::<u64>()
        .ok()?
        .checked_mul(1024)
}

#[cfg(target_os = "macos")]
pub(super) fn memory_bytes(pid: u32) -> Option<u64> {
    // proc_pidinfo initializes the task info only when it returns the full structure size.
    unsafe {
        let mut info = std::mem::MaybeUninit::<libc::proc_taskinfo>::uninit();
        let size = std::mem::size_of::<libc::proc_taskinfo>() as i32;
        let read = libc::proc_pidinfo(
            pid as i32,
            libc::PROC_PIDTASKINFO,
            0,
            info.as_mut_ptr().cast(),
            size,
        );
        (read == size).then(|| info.assume_init().pti_resident_size)
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
pub(super) fn memory_bytes(_pid: u32) -> Option<u64> {
    None
}
