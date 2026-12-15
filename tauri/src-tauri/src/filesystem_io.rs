use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

const MAX_READ_FILE_BYTES: u64 = 10 * 1024 * 1024;
const WATCH_BATCH_WINDOW_MS: u64 = 75;
const WATCH_QUEUE_CAPACITY: usize = 8_192;
// Match the renderer's bounded file-watch buffer.
const MAX_PENDING_WATCH_EVENTS: usize = 5_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileArgs {
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileResultDto {
    pub content: String,
    pub is_binary: bool,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_image: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_identity: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileChunkArgs {
    pub file_path: String,
    pub offset: u64,
    pub length: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileChunkResultDto {
    pub content_base64: String,
    pub bytes_read: usize,
    pub eof: bool,
    pub size: u64,
    pub mtime: u64,
    pub ctime: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatArgs {
    pub file_path: String,
    #[serde(default)]
    pub include_file_identity: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatResultDto {
    pub size: u64,
    pub is_directory: bool,
    pub mtime: u64,
    pub ctime: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_identity: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChangeEventDto {
    pub kind: String,
    pub absolute_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_absolute_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_directory: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChangedPayloadDto {
    pub worktree_path: String,
    pub events: Vec<FsChangeEventDto>,
}

struct ActiveWatch {
    stop_tx: mpsc::Sender<()>,
}

#[derive(Default)]
pub struct FsWatcherState {
    watches: Mutex<HashMap<String, ActiveWatch>>,
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(unix)]
fn ctime_ms(meta: &fs::Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    let seconds = meta.ctime().max(0) as u64;
    let nanos = meta.ctime_nsec().max(0) as u64;
    seconds
        .saturating_mul(1000)
        .saturating_add(nanos / 1_000_000)
}

#[cfg(windows)]
fn ctime_ms(meta: &fs::Metadata) -> u64 {
    meta.created()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(not(any(unix, windows)))]
fn ctime_ms(_meta: &fs::Metadata) -> u64 {
    0
}

fn image_mime_for_path(path: &Path) -> Option<&'static str> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("png") => Some("image/png"),
        Some("jpg" | "jpeg") => Some("image/jpeg"),
        Some("gif") => Some("image/gif"),
        Some("webp") => Some("image/webp"),
        Some("svg") => Some("image/svg+xml"),
        Some("ico") => Some("image/x-icon"),
        _ => None,
    }
}

fn read_file_sync(file_path: &str) -> Result<ReadFileResultDto, String> {
    let path = Path::new(file_path);
    let meta = fs::metadata(path).map_err(|err| format!("Failed to stat '{file_path}': {err}"))?;
    if meta.is_dir() {
        return Err(format!("Path is a directory: {file_path}"));
    }
    let size = meta.len();
    let file_identity = Some(format!("{size}:{}", mtime_ms(&meta)));

    if size > MAX_READ_FILE_BYTES {
        return Ok(ReadFileResultDto {
            content: String::new(),
            is_binary: true,
            size,
            is_image: None,
            mime_type: None,
            file_identity,
        });
    }

    let bytes = fs::read(path).map_err(|err| format!("Failed to read '{file_path}': {err}"))?;

    if let Some(mime) = image_mime_for_path(path) {
        return Ok(ReadFileResultDto {
            content: BASE64.encode(&bytes),
            is_binary: true,
            size,
            is_image: Some(true),
            mime_type: Some(mime.to_string()),
            file_identity,
        });
    }

    let probe_len = bytes.len().min(8192);
    if bytes[..probe_len].contains(&0) {
        return Ok(ReadFileResultDto {
            content: String::new(),
            is_binary: true,
            size,
            is_image: None,
            mime_type: None,
            file_identity,
        });
    }

    Ok(ReadFileResultDto {
        content: String::from_utf8_lossy(&bytes).into_owned(),
        is_binary: false,
        size,
        is_image: None,
        mime_type: None,
        file_identity,
    })
}

fn read_file_chunk_sync(
    file_path: &str,
    offset: u64,
    length: usize,
) -> Result<ReadFileChunkResultDto, String> {
    let mut file =
        File::open(file_path).map_err(|err| format!("Failed to open '{file_path}': {err}"))?;
    let meta = file
        .metadata()
        .map_err(|err| format!("Failed to stat '{file_path}': {err}"))?;
    let total_len = meta.len();
    let mtime = mtime_ms(&meta);
    let ctime = ctime_ms(&meta);
    if offset >= total_len || length == 0 {
        return Ok(ReadFileChunkResultDto {
            content_base64: String::new(),
            bytes_read: 0,
            eof: true,
            size: total_len,
            mtime,
            ctime,
        });
    }
    file.seek(SeekFrom::Start(offset))
        .map_err(|err| format!("Failed to seek '{file_path}': {err}"))?;
    let to_read = (length as u64).min(total_len - offset) as usize;
    let mut buf = vec![0u8; to_read];
    let mut read_total = 0usize;
    while read_total < to_read {
        let n = file
            .read(&mut buf[read_total..])
            .map_err(|err| format!("Failed to read '{file_path}': {err}"))?;
        if n == 0 {
            break;
        }
        read_total += n;
    }
    buf.truncate(read_total);
    let eof = offset + (read_total as u64) >= total_len;
    Ok(ReadFileChunkResultDto {
        content_base64: BASE64.encode(&buf),
        bytes_read: read_total,
        eof,
        size: total_len,
        mtime,
        ctime,
    })
}

fn stat_sync(file_path: &str, include_file_identity: bool) -> Result<StatResultDto, String> {
    let meta =
        fs::metadata(file_path).map_err(|err| format!("Failed to stat '{file_path}': {err}"))?;
    let file_identity = if include_file_identity && meta.is_file() {
        #[cfg(target_os = "macos")]
        {
            use std::os::unix::fs::MetadataExt;
            (meta.ino() != 0).then(|| format!("{}:{}", meta.dev(), meta.ino()))
        }
        #[cfg(not(target_os = "macos"))]
        {
            None
        }
    } else {
        None
    };
    Ok(StatResultDto {
        file_identity,
        size: meta.len(),
        is_directory: meta.is_dir(),
        mtime: mtime_ms(&meta),
        ctime: ctime_ms(&meta),
    })
}

fn should_ignore_watch_path(path: &Path) -> bool {
    let s = path.to_string_lossy();
    s.contains("/.git/objects")
        || s.contains("\\.git\\objects")
        || s.contains("/.git/logs")
        || s.contains("\\.git\\logs")
}

fn map_notify_event(event: Event) -> Vec<FsChangeEventDto> {
    let kind = match event.kind {
        EventKind::Create(_) => "create",
        EventKind::Modify(notify::event::ModifyKind::Metadata(
            notify::event::MetadataKind::Extended,
        )) => return Vec::new(),
        EventKind::Modify(notify::event::ModifyKind::Metadata(
            notify::event::MetadataKind::Other,
        )) if event.info() == Some("meta: finder info") => {
            return Vec::new();
        }
        EventKind::Modify(_) => "update",
        EventKind::Remove(_) => "delete",
        _ => return Vec::new(),
    };
    event
        .paths
        .into_iter()
        .filter(|p| !should_ignore_watch_path(p))
        .map(|p| FsChangeEventDto {
            kind: kind.to_string(),
            is_directory: if kind == "delete" {
                None
            } else {
                Some(p.is_dir())
            },
            absolute_path: p.to_string_lossy().into_owned(),
            old_absolute_path: None,
        })
        .collect()
}

const NO_OVERFLOW: u8 = 0;
const QUEUE_OVERFLOW: u8 = 1;
const RESCAN_REQUIRED: u8 = 2;

fn enqueue_watch_event(
    tx: &mpsc::SyncSender<notify::Result<Event>>,
    overflow: &AtomicU8,
    result: notify::Result<Event>,
) {
    if let Err(mpsc::TrySendError::Full(dropped)) = tx.try_send(result) {
        let severity = if dropped.is_ok_and(|event| event.need_rescan()) {
            RESCAN_REQUIRED
        } else {
            QUEUE_OVERFLOW
        };
        // Subsequent dropped events must not mask a lost kernel rescan request.
        overflow.fetch_max(severity, Ordering::Release);
    }
}

// inotify can lose directory creates. Register the missing subdirectories before notifying the UI.
fn recover_dropped_watches(watcher: &mut RecommendedWatcher, root: &Path) {
    #[cfg(target_os = "linux")]
    let _ = watcher.watch(root, RecursiveMode::Recursive);
    #[cfg(not(target_os = "linux"))]
    let _ = (watcher, root);
}

fn push_bounded_watch_events(
    pending: &mut Vec<FsChangeEventDto>,
    events: Vec<FsChangeEventDto>,
) -> bool {
    if events.len() > MAX_PENDING_WATCH_EVENTS
        || pending.len() + events.len() > MAX_PENDING_WATCH_EVENTS
    {
        pending.clear();
        return true;
    }
    pending.extend(events);
    false
}

fn take_watch_batch(
    pending: &mut Vec<FsChangeEventDto>,
    overflowed: bool,
    worktree_path: &str,
) -> Vec<FsChangeEventDto> {
    if overflowed {
        pending.clear();
        return vec![FsChangeEventDto {
            kind: "overflow".to_string(),
            absolute_path: worktree_path.to_string(),
            old_absolute_path: None,
            is_directory: None,
        }];
    }
    std::mem::take(pending)
}

fn run_watch_delivery(
    rx: mpsc::Receiver<notify::Result<Event>>,
    stop_rx: mpsc::Receiver<()>,
    overflow_pending: Arc<AtomicU8>,
    worktree_path: &str,
    batch_window: Duration,
    mut rewatch: impl FnMut(),
    mut emit: impl FnMut(Vec<FsChangeEventDto>),
) {
    let mut pending: Vec<FsChangeEventDto> = Vec::new();
    let mut overflow = NO_OVERFLOW;
    let mut disconnected = false;
    let mut flush_at: Option<Instant> = None;

    loop {
        let stopping = !matches!(stop_rx.try_recv(), Err(mpsc::TryRecvError::Empty));
        overflow = overflow.max(overflow_pending.swap(NO_OVERFLOW, Ordering::AcqRel));
        if overflow != NO_OVERFLOW {
            pending.clear();
            flush_at.get_or_insert_with(|| Instant::now() + batch_window);
        }
        // Check the deadline before receiving so sustained events cannot starve delivery.
        if stopping || disconnected || flush_at.is_some_and(|deadline| Instant::now() >= deadline) {
            if overflow == RESCAN_REQUIRED && !stopping {
                rewatch();
            }
            let batch = take_watch_batch(&mut pending, overflow != NO_OVERFLOW, worktree_path);
            if !batch.is_empty() {
                emit(batch);
            }
            if stopping || disconnected {
                return;
            }
            flush_at = None;
            overflow = NO_OVERFLOW;
            continue;
        }
        let timeout = flush_at
            .map(|deadline| deadline.saturating_duration_since(Instant::now()))
            .unwrap_or(batch_window)
            // Never sleep past one batch window so stop requests are observed promptly.
            .min(Duration::from_millis(WATCH_BATCH_WINDOW_MS));
        match rx.recv_timeout(timeout) {
            Ok(Ok(event)) => {
                flush_at.get_or_insert_with(|| Instant::now() + batch_window);
                if event.need_rescan() {
                    overflow = RESCAN_REQUIRED;
                } else if overflow == NO_OVERFLOW
                    && push_bounded_watch_events(&mut pending, map_notify_event(event))
                {
                    overflow = QUEUE_OVERFLOW;
                }
            }
            Ok(Err(_)) | Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => disconnected = true,
        }
    }
}

#[tauri::command]
pub async fn mio_read_file(args: ReadFileArgs) -> Result<ReadFileResultDto, String> {
    let file_path = args.file_path;
    tokio::task::spawn_blocking(move || read_file_sync(&file_path))
        .await
        .map_err(|err| format!("read_file task failed: {err}"))?
}

#[tauri::command]
pub async fn mio_read_file_chunk(
    args: ReadFileChunkArgs,
) -> Result<ReadFileChunkResultDto, String> {
    tokio::task::spawn_blocking(move || {
        read_file_chunk_sync(&args.file_path, args.offset, args.length)
    })
    .await
    .map_err(|err| format!("read_file_chunk task failed: {err}"))?
}

#[tauri::command]
pub async fn mio_stat(args: StatArgs) -> Result<StatResultDto, String> {
    let file_path = args.file_path;
    tokio::task::spawn_blocking(move || stat_sync(&file_path, args.include_file_identity))
        .await
        .map_err(|err| format!("stat task failed: {err}"))?
}

#[tauri::command]
pub fn mio_watch_worktree(
    app: AppHandle,
    state: State<'_, FsWatcherState>,
    worktree_path: String,
) -> Result<(), String> {
    let mut watches = state
        .watches
        .lock()
        .map_err(|_| "watch lock poisoned".to_string())?;
    if watches.contains_key(&worktree_path) {
        return Ok(());
    }

    let root = PathBuf::from(&worktree_path);
    if !root.exists() {
        return Err(format!("Worktree path does not exist: {worktree_path}"));
    }

    let (ev_tx, ev_rx) = mpsc::sync_channel::<notify::Result<Event>>(WATCH_QUEUE_CAPACITY);
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let overflow_pending = Arc::new(AtomicU8::new(NO_OVERFLOW));
    let cb_overflow = overflow_pending.clone();
    let mut watcher = notify::recommended_watcher(move |res| {
        enqueue_watch_event(&ev_tx, &cb_overflow, res);
    })
    .map_err(|err| format!("Failed to create watcher: {err}"))?;

    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|err| format!("Failed to watch '{worktree_path}': {err}"))?;

    let wt = worktree_path.clone();
    std::thread::spawn(move || {
        run_watch_delivery(
            ev_rx,
            stop_rx,
            overflow_pending,
            &wt,
            Duration::from_millis(WATCH_BATCH_WINDOW_MS),
            move || recover_dropped_watches(&mut watcher, &root),
            |events| {
                let _ = app.emit(
                    "fs:changed",
                    FsChangedPayloadDto {
                        worktree_path: wt.clone(),
                        events,
                    },
                );
            },
        );
    });

    watches.insert(worktree_path, ActiveWatch { stop_tx });
    Ok(())
}

#[tauri::command]
pub fn mio_unwatch_worktree(
    state: State<'_, FsWatcherState>,
    worktree_path: String,
) -> Result<(), String> {
    let mut watches = state
        .watches
        .lock()
        .map_err(|_| "watch lock poisoned".to_string())?;
    if let Some(active) = watches.remove(&worktree_path) {
        let _ = active.stop_tx.send(());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("mio-fs-io-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn read_file_chunk_and_stat_work_for_text_and_binary() {
        let dir = make_temp_dir("io");
        let txt = dir.join("hello.txt");
        let bin = dir.join("data.bin");
        fs::write(&txt, "hello world").unwrap();
        fs::write(&bin, [0u8, 1, 2, 3]).unwrap();

        let text_res = read_file_sync(txt.to_str().unwrap()).unwrap();
        assert!(!text_res.is_binary);
        assert_eq!(text_res.content, "hello world");
        assert_eq!(text_res.size, 11);

        let bin_res = read_file_sync(bin.to_str().unwrap()).unwrap();
        assert!(bin_res.is_binary);

        let chunk = read_file_chunk_sync(txt.to_str().unwrap(), 6, 5).unwrap();
        assert_eq!(chunk.bytes_read, 5);
        assert!(chunk.eof);
        assert_eq!(BASE64.decode(chunk.content_base64).unwrap(), b"world");

        let st = stat_sync(txt.to_str().unwrap(), false).unwrap();
        assert_eq!(st.size, 11);
        assert!(!st.is_directory);

        let _ = fs::remove_dir_all(&dir);
    }

    fn watch_delete_event(paths: Vec<String>) -> Event {
        Event {
            kind: EventKind::Remove(notify::event::RemoveKind::Any),
            paths: paths.into_iter().map(PathBuf::from).collect(),
            attrs: Default::default(),
        }
    }

    fn spawn_test_delivery(
        rx: mpsc::Receiver<notify::Result<Event>>,
        stop_rx: mpsc::Receiver<()>,
        overflow_pending: Arc<AtomicU8>,
        window_ms: u64,
        batches: mpsc::Sender<Vec<FsChangeEventDto>>,
    ) -> std::thread::JoinHandle<()> {
        std::thread::spawn(move || {
            run_watch_delivery(
                rx,
                stop_rx,
                overflow_pending,
                "/root",
                Duration::from_millis(window_ms),
                || {},
                move |events| {
                    let _ = batches.send(events);
                },
            )
        })
    }

    #[test]
    fn watch_delivery_rescan_event_collapses_to_overflow() {
        let (tx, rx) = mpsc::channel();
        let (_stop_tx, stop_rx) = mpsc::channel();
        let (batches, received) = mpsc::channel();
        let handle = spawn_test_delivery(
            rx,
            stop_rx,
            Arc::new(AtomicU8::new(NO_OVERFLOW)),
            5,
            batches,
        );

        let rescan = Event::new(EventKind::Other).set_flag(notify::event::Flag::Rescan);
        tx.send(Ok(watch_delete_event(vec!["/root/a".into()])))
            .unwrap();
        tx.send(Ok(rescan)).unwrap();
        tx.send(Ok(watch_delete_event(vec!["/root/b".into()])))
            .unwrap();
        drop(tx);

        let batch = received.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(batch.len(), 1);
        assert_eq!(batch[0].kind, "overflow");
        assert_eq!(batch[0].absolute_path, "/root");
        handle.join().unwrap();
    }

    #[test]
    fn watch_delivery_preserves_rescans_dropped_by_a_full_queue() {
        let (tx, rx) = mpsc::sync_channel(1);
        let (_stop_tx, stop_rx) = mpsc::channel();
        let overflow = Arc::new(AtomicU8::new(NO_OVERFLOW));
        let ordinary = || Ok(watch_delete_event(vec!["/root/a".into()]));
        enqueue_watch_event(&tx, &overflow, ordinary());
        for _ in 0..2 {
            let event = Event::new(EventKind::Other).set_flag(notify::event::Flag::Rescan);
            enqueue_watch_event(&tx, &overflow, Ok(event));
        }
        enqueue_watch_event(&tx, &overflow, ordinary());
        drop(tx);

        let mut rewatches = 0;
        let mut batches = Vec::new();
        run_watch_delivery(
            rx,
            stop_rx,
            overflow,
            "/root",
            Duration::from_secs(1),
            || rewatches += 1,
            |batch| batches.push(batch),
        );
        assert_eq!(rewatches, 1);
        assert_eq!(batches.len(), 1);
        assert_eq!(batches[0].len(), 1);
        assert_eq!(batches[0][0].kind, "overflow");
    }

    #[test]
    fn watch_delivery_flushes_pending_events_on_disconnect() {
        let (tx, rx) = mpsc::channel();
        let (_stop_tx, stop_rx) = mpsc::channel();
        let (batches, received) = mpsc::channel();
        let handle = spawn_test_delivery(
            rx,
            stop_rx,
            Arc::new(AtomicU8::new(NO_OVERFLOW)),
            5,
            batches,
        );

        tx.send(Ok(watch_delete_event(vec!["/root/a".into()])))
            .unwrap();
        tx.send(Ok(watch_delete_event(vec!["/root/b".into()])))
            .unwrap();
        drop(tx);

        let batch = received.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(batch.len(), 2);
        assert_eq!(batch[0].kind, "delete");
        assert_eq!(batch[0].absolute_path, "/root/a");
        handle.join().unwrap();
    }

    #[test]
    fn watch_delivery_collapses_oversized_events_to_one_overflow() {
        let (tx, rx) = mpsc::channel();
        let (_stop_tx, stop_rx) = mpsc::channel();
        let (batches, received) = mpsc::channel();
        let handle = spawn_test_delivery(
            rx,
            stop_rx,
            Arc::new(AtomicU8::new(NO_OVERFLOW)),
            5,
            batches,
        );

        let paths: Vec<String> = (0..=MAX_PENDING_WATCH_EVENTS)
            .map(|index| format!("/root/{index}"))
            .collect();
        tx.send(Ok(watch_delete_event(paths))).unwrap();
        drop(tx);

        let batch = received.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(batch.len(), 1);
        assert_eq!(batch[0].kind, "overflow");
        assert_eq!(batch[0].absolute_path, "/root");
        handle.join().unwrap();
    }

    #[test]
    fn watch_delivery_flushes_sustained_events_before_quiet() {
        let (tx, rx) = mpsc::channel();
        let (_stop_tx, stop_rx) = mpsc::channel();
        let (batches, received) = mpsc::channel();
        let handle = spawn_test_delivery(
            rx,
            stop_rx,
            Arc::new(AtomicU8::new(NO_OVERFLOW)),
            10,
            batches,
        );

        for index in 0..100 {
            tx.send(Ok(watch_delete_event(vec![format!("/root/{index}")])))
                .unwrap();
            std::thread::sleep(Duration::from_millis(2));
            if let Ok(batch) = received.try_recv() {
                assert!(!batch.is_empty());
                drop(tx);
                handle.join().unwrap();
                return;
            }
        }
        panic!("sustained events were not flushed by the batch deadline");
    }

    #[test]
    fn watch_delivery_stop_flushes_last_overflow() {
        let (_tx, rx) = mpsc::channel();
        let (stop_tx, stop_rx) = mpsc::channel();
        stop_tx.send(()).unwrap();
        let mut events = Vec::new();
        run_watch_delivery(
            rx,
            stop_rx,
            Arc::new(AtomicU8::new(RESCAN_REQUIRED)),
            "/root",
            Duration::from_secs(1),
            || panic!("stopped watches must not be restarted"),
            |batch| events.extend(batch),
        );
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].kind, "overflow");
    }
}
