//! Host memory snapshot for the Resource Manager status segment.
//!
//! Electron's `memory:getSnapshot` collects app process metrics plus host
//! totals via `os.totalmem()`/`os.freemem()`/`os.loadavg()`. The Tauri shell
//! answers the host block natively on all desktop platforms:
//! - Windows: `GlobalMemoryStatusEx` (`working-set`, `free-memory`)
//! - Linux: `/proc/meminfo` and `/proc/loadavg` (`rss`, `proc-meminfo`)
//! - macOS: `sysctlbyname("hw.memsize")`, `host_statistics64(HOST_VM_INFO64)`,
//!   and `getloadavg` (`footprint`, `memory-pressure`)
//! Per-worktree and per-process subtree telemetry stays zero when the miod
//! runtime is unreachable, matching the existing web fallback for those fields.

use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageValues {
    pub cpu: f64,
    pub memory: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostMemorySnapshot {
    pub total_memory: u64,
    pub free_memory: u64,
    pub available_memory: u64,
    pub available_memory_source: &'static str,
    pub used_memory: u64,
    pub memory_usage_percent: f64,
    pub cpu_core_count: u32,
    pub load_average1m: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppMemorySnapshot {
    #[serde(flatten)]
    pub usage: UsageValues,
    pub main: UsageValues,
    pub renderer: UsageValues,
    pub other: UsageValues,
    pub history: Vec<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySnapshot {
    pub app: AppMemorySnapshot,
    /// Empty on the Tauri shell: subtree telemetry is host-daemon work.
    pub worktrees: Vec<serde_json::Value>,
    pub host: HostMemorySnapshot,
    pub process_memory_metric: &'static str,
    pub total_cpu: f64,
    pub total_memory: u64,
    pub collected_at: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct HostMemoryReading {
    total: u64,
    free: u64,
    available: u64,
    available_source: &'static str,
}

#[cfg(any(target_os = "linux", test))]
fn parse_proc_meminfo(contents: &str) -> Option<HostMemoryReading> {
    let mut total_kib = None;
    let mut free_kib = None;
    let mut available_kib = None;
    for line in contents.lines() {
        let Some((key, rest)) = line.split_once(':') else {
            continue;
        };
        let value = rest
            .split_whitespace()
            .next()
            .and_then(|token| token.parse::<u64>().ok());
        match key {
            "MemTotal" => total_kib = value,
            "MemFree" => free_kib = value,
            "MemAvailable" => available_kib = value,
            _ => {}
        }
    }
    let total = total_kib?.saturating_mul(1024);
    let free = free_kib.unwrap_or(0).saturating_mul(1024).min(total);
    let (available, available_source) = match available_kib {
        Some(kib) => (kib.saturating_mul(1024).min(total), "proc-meminfo"),
        None => (free, "free-memory"),
    };
    Some(HostMemoryReading {
        total,
        free,
        available,
        available_source,
    })
}

#[cfg(any(target_os = "linux", test))]
fn parse_proc_loadavg(contents: &str) -> f64 {
    contents
        .split_whitespace()
        .next()
        .and_then(|token| token.parse::<f64>().ok())
        .filter(|value| value.is_finite() && *value >= 0.0)
        .unwrap_or(0.0)
}

#[cfg(windows)]
fn read_host_memory() -> Option<HostMemoryReading> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    unsafe {
        let mut status: MEMORYSTATUSEX = std::mem::zeroed();
        status.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut status) == 0 {
            return None;
        }
        Some(HostMemoryReading {
            total: status.ullTotalPhys,
            free: status.ullAvailPhys,
            available: status.ullAvailPhys,
            available_source: "free-memory",
        })
    }
}

#[cfg(target_os = "linux")]
fn read_host_memory() -> Option<HostMemoryReading> {
    let contents = std::fs::read_to_string("/proc/meminfo").ok()?;
    parse_proc_meminfo(&contents)
}

#[cfg(target_os = "macos")]
fn read_host_memory() -> Option<HostMemoryReading> {
    use std::ffi::CString;

    // Query physical RAM via sysctlbyname("hw.memsize").
    let mut total: u64 = 0;
    let mut size = std::mem::size_of::<u64>();
    let name = CString::new("hw.memsize").ok()?;
    let rc = unsafe {
        libc::sysctlbyname(
            name.as_ptr(),
            (&mut total as *mut u64).cast::<libc::c_void>(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    if rc != 0 || total == 0 {
        return None;
    }

    let page_size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    if page_size <= 0 {
        return Some(HostMemoryReading {
            total,
            free: 0,
            available: 0,
            available_source: "free-memory",
        });
    }
    let page_size = page_size as u64;

    #[repr(C)]
    #[derive(Default)]
    struct VmStatistics64 {
        free_count: u32,
        active_count: u32,
        inactive_count: u32,
        wire_count: u32,
        zero_fill_count: u64,
        reactivations: u64,
        pageins: u64,
        pageouts: u64,
        faults: u64,
        cow_faults: u64,
        lookups: u64,
        hits: u64,
        purges: u64,
        purgeable_count: u32,
        speculative_count: u32,
        decompressions: u64,
        compressions: u64,
        swapins: u64,
        swapouts: u64,
        compressor_page_count: u32,
        throttled_count: u32,
        external_page_count: u32,
        internal_page_count: u32,
        total_uncompressed_pages_in_compressor: u64,
    }

    const HOST_VM_INFO64: i32 = 4;
    const HOST_VM_INFO64_COUNT: u32 =
        (std::mem::size_of::<VmStatistics64>() / std::mem::size_of::<u32>()) as u32;

    extern "C" {
        fn mach_host_self() -> u32;
        fn host_statistics64(
            host_priv: u32,
            flavor: i32,
            host_info_out: *mut VmStatistics64,
            host_info_out_cnt: *mut u32,
        ) -> i32;
    }

    let mut vm = VmStatistics64::default();
    let mut count = HOST_VM_INFO64_COUNT;
    let kr = unsafe { host_statistics64(mach_host_self(), HOST_VM_INFO64, &mut vm, &mut count) };
    if kr != 0 {
        return Some(HostMemoryReading {
            total,
            free: 0,
            available: 0,
            available_source: "free-memory",
        });
    }
    let free = u64::from(vm.free_count)
        .saturating_mul(page_size)
        .min(total);
    // Free + inactive + purgeable approximates macOS reclaimable headroom.
    let available = u64::from(vm.free_count)
        .saturating_add(u64::from(vm.inactive_count))
        .saturating_add(u64::from(vm.purgeable_count))
        .saturating_mul(page_size)
        .min(total);
    Some(HostMemoryReading {
        total,
        free,
        available,
        available_source: "memory-pressure",
    })
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn read_host_memory() -> Option<HostMemoryReading> {
    None
}

fn read_load_average_1m() -> f64 {
    #[cfg(target_os = "linux")]
    {
        if let Ok(contents) = std::fs::read_to_string("/proc/loadavg") {
            return parse_proc_loadavg(&contents);
        }
        return 0.0;
    }
    #[cfg(target_os = "macos")]
    {
        let mut avg = [0.0f64; 1];
        let count = unsafe { libc::getloadavg(avg.as_mut_ptr(), 1) };
        return if count >= 1 && avg[0].is_finite() && avg[0] >= 0.0 {
            avg[0]
        } else {
            0.0
        };
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        0.0
    }
}

fn process_memory_metric() -> &'static str {
    if cfg!(target_os = "windows") {
        "working-set"
    } else if cfg!(target_os = "macos") {
        "footprint"
    } else {
        "rss"
    }
}

fn cpu_core_count() -> u32 {
    std::thread::available_parallelism()
        .map(|count| count.get() as u32)
        .unwrap_or(1)
}

#[tauri::command]
pub(crate) fn mio_memory_snapshot() -> Result<MemorySnapshot, String> {
    let reading = read_host_memory().unwrap_or(HostMemoryReading {
        total: 0,
        free: 0,
        available: 0,
        available_source: "free-memory",
    });
    let used = reading.total.saturating_sub(reading.available);
    let memory_usage_percent = if reading.total > 0 {
        (used as f64 / reading.total as f64) * 100.0
    } else {
        0.0
    };
    let usage = UsageValues::default();
    Ok(MemorySnapshot {
        app: AppMemorySnapshot {
            usage,
            main: usage,
            renderer: usage,
            other: usage,
            history: Vec::new(),
        },
        worktrees: Vec::new(),
        host: HostMemorySnapshot {
            total_memory: reading.total,
            free_memory: reading.free,
            available_memory: reading.available,
            available_memory_source: reading.available_source,
            used_memory: used,
            memory_usage_percent,
            cpu_core_count: cpu_core_count(),
            load_average1m: read_load_average_1m(),
        },
        process_memory_metric: process_memory_metric(),
        total_cpu: 0.0,
        total_memory: 0,
        collected_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
    })
}

#[cfg(test)]
mod tests {
    use super::{mio_memory_snapshot, parse_proc_loadavg, parse_proc_meminfo, HostMemoryReading};

    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn reports_real_host_memory() {
        let snapshot = mio_memory_snapshot().expect("snapshot resolves");
        assert!(
            snapshot.host.total_memory > 0,
            "total memory must be non-zero on desktop platforms"
        );
        assert!(snapshot.host.available_memory <= snapshot.host.total_memory);
        assert_eq!(
            snapshot.host.used_memory,
            snapshot.host.total_memory - snapshot.host.available_memory
        );
        assert!(snapshot.host.cpu_core_count >= 1);
    }

    #[test]
    fn parses_linux_proc_meminfo_with_and_without_available() {
        let sample = "\
MemTotal:       16384000 kB
MemFree:         2048000 kB
MemAvailable:    8192000 kB
Buffers:          512000 kB
";
        assert_eq!(
            parse_proc_meminfo(sample),
            Some(HostMemoryReading {
                total: 16_384_000 * 1024,
                free: 2_048_000 * 1024,
                available: 8_192_000 * 1024,
                available_source: "proc-meminfo",
            })
        );

        let without_available = "MemTotal: 4096 kB\nMemFree: 1024 kB\n";
        assert_eq!(
            parse_proc_meminfo(without_available),
            Some(HostMemoryReading {
                total: 4096 * 1024,
                free: 1024 * 1024,
                available: 1024 * 1024,
                available_source: "free-memory",
            })
        );
    }

    #[test]
    fn parses_linux_proc_loadavg() {
        assert!((parse_proc_loadavg("1.42 0.98 0.75 2/412 12345\n") - 1.42).abs() < 1e-9);
        assert_eq!(parse_proc_loadavg("invalid"), 0.0);
    }
}
