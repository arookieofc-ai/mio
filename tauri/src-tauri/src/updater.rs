use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::UpdaterExt;

fn reject_gui_isolation_update() -> Result<(), String> {
    if crate::gui_isolation::compiled_isolation() {
        return Err("gui_isolation_updates_disabled".to_string());
    }
    Ok(())
}

const RELEASE_REPOSITORY: &str = "arookieofc-ai/mio";

const GITHUB_RELEASES_PER_PAGE: u32 = 100;
const GITHUB_API_TIMEOUT_SECS: u64 = 8;
/// Mirrors Electron's release-list cache TTL: a few minutes of picker
/// browsing costs one request per channel instead of one per mount.
const RELEASE_BUILD_CACHE_TTL_MS: u64 = 5 * 60_000;

pub const EVENT_UPDATER_STATUS: &str = "updater:status";

/// Synced from `src/main/daemon/protocol/daemon-protocol-version.ts` by
/// `sync-tauri-version.mjs`; failing here fails the build instead of shipping
/// an updater that cannot reject a protocol downgrade.
fn running_daemon_protocol_version() -> u64 {
    let conf: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json parses");
    conf["plugins"]["updater"]["daemonProtocolVersion"]
        .as_u64()
        .filter(|value| *value > 0)
        .expect("plugins.updater.daemonProtocolVersion missing; run sync-tauri-version.mjs")
}

/// `as_u64` rejects non-integers and negatives, so malformed values read as
/// absent rather than truncating; u64-range values compare without wrapping.
fn read_manifest_daemon_protocol(manifest: &serde_json::Value) -> Option<u64> {
    manifest["daemonProtocolVersion"]
        .as_u64()
        .filter(|value| *value > 0)
}

/// Mirrors upstream Orca #53115: an explicit older protocol always blocks, and
/// a manifest that predates the field blocks dev builds only — dev builds come
/// from main, so a same-numbered stable cut earlier ranks newer by semver yet
/// ships an older daemon. Stable builds keep upgrading as before.
fn is_daemon_protocol_downgrade(
    running_version: &str,
    running_protocol: u64,
    target_protocol: Option<u64>,
) -> bool {
    match target_protocol {
        Some(target) => target < running_protocol,
        None => is_dev_channel_version(running_version),
    }
}

fn is_dev_channel_version(version: &str) -> bool {
    let channel = release_channel_for_version(version);
    channel == "hourly" || channel == "daily" || channel == "adhoc"
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state")]
pub enum NativeUpdaterStatus {
    #[serde(rename = "idle")]
    Idle,
    #[serde(rename = "checking")]
    Checking {
        #[serde(rename = "userInitiated")]
        user_initiated: bool,
    },
    #[serde(rename = "available")]
    Available {
        version: String,
        changelog: Option<NativeChangelog>,
    },
    #[serde(rename = "not-available")]
    NotAvailable {
        #[serde(rename = "delayedUpdate", skip_serializing_if = "Option::is_none")]
        delayed_update: Option<DelayedUpdate>,
        #[serde(rename = "userInitiated")]
        user_initiated: bool,
    },
    #[serde(rename = "downloading")]
    Downloading { percent: f64, version: String },
    #[serde(rename = "downloaded")]
    Downloaded { version: String },
    #[serde(rename = "error")]
    Error { message: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DelayedUpdate {
    version: String,
    released_at: i64,
    available_at: i64,
    delay_days: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct NativeChangelog {
    pub release: NativeChangelogRelease,
    #[serde(rename = "releasesBehind")]
    pub releases_behind: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NativeChangelogRelease {
    pub title: String,
    pub description: String,
    #[serde(rename = "releaseNotesUrl")]
    pub release_notes_url: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterCheckArgs {
    pub user_initiated: Option<bool>,
    pub delay_days: Option<u32>,
    pub include_prerelease: Option<bool>,
    pub include_perf_prerelease: Option<bool>,
    pub channel: Option<String>,
    pub target_tag: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterBuildListArgs {
    pub channel: String,
    pub force: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeReleaseBuild {
    pub tag: String,
    pub version: String,
    pub channel: String,
    pub name: Option<String>,
    pub published_at: Option<String>,
    pub release_url: String,
    pub installer_url: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeReleaseBuildListResult {
    pub ok: bool,
    pub channel: String,
    pub builds: Option<Vec<NativeReleaseBuild>>,
    pub message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: Option<String>,
    name: Option<String>,
    draft: Option<bool>,
    published_at: Option<String>,
    html_url: Option<String>,
    assets: Option<Vec<GitHubAsset>>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: Option<String>,
}

pub struct UpdaterState {
    operation: tokio::sync::Mutex<()>,
    pending_update: Mutex<Option<tauri_plugin_updater::Update>>,
    pending_bytes: Mutex<Option<Vec<u8>>>,
    status: Mutex<NativeUpdaterStatus>,
    pending_channel_build: Mutex<Option<ChannelBuildInstall>>,
    release_build_cache: ReleaseBuildListCache,
}

impl Default for UpdaterState {
    fn default() -> Self {
        Self {
            operation: tokio::sync::Mutex::new(()),
            pending_update: Mutex::new(None),
            pending_bytes: Mutex::new(None),
            status: Mutex::new(NativeUpdaterStatus::Idle),
            pending_channel_build: Mutex::new(None),
            release_build_cache: ReleaseBuildListCache::new(RELEASE_BUILD_CACHE_TTL_MS),
        }
    }
}

/// A GitHub-resolved build the signed updater cannot install itself.
/// Why kept: `mio_updater_download` must explain the manual-install route
/// instead of failing with a generic "no update" message.
#[derive(Debug, Clone)]
pub struct ChannelBuildInstall {
    version: String,
    installer_url: Option<String>,
    release_url: String,
}

fn updater_now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone)]
struct CachedReleaseBuildEntry {
    started_at_ms: u64,
    cell: Arc<tokio::sync::OnceCell<Result<Vec<NativeReleaseBuild>, String>>>,
}

/// Per-channel cache of listed release builds, mirroring Electron's
/// `ReleaseBuildListCache`: repeats inside the TTL share one entry, a forced
/// refresh starts a new load, concurrent callers share the in-flight fetch,
/// and a failed load never poisons the next call.
pub struct ReleaseBuildListCache {
    ttl_ms: u64,
    clock: Box<dyn Fn() -> u64 + Send + Sync>,
    entries: Mutex<HashMap<String, CachedReleaseBuildEntry>>,
}

impl ReleaseBuildListCache {
    fn new(ttl_ms: u64) -> Self {
        Self::with_clock(ttl_ms, Box::new(updater_now_ms))
    }

    fn with_clock(ttl_ms: u64, clock: Box<dyn Fn() -> u64 + Send + Sync>) -> Self {
        Self {
            ttl_ms,
            clock,
            entries: Mutex::new(HashMap::new()),
        }
    }

    async fn list<F, Fut>(
        &self,
        channel: &str,
        force: bool,
        load: F,
    ) -> Result<Vec<NativeReleaseBuild>, String>
    where
        F: FnOnce() -> Fut,
        Fut: std::future::Future<Output = Result<Vec<NativeReleaseBuild>, String>>,
    {
        if !force {
            let fresh = self.entries.lock().ok().and_then(|entries| {
                entries.get(channel).cloned().filter(|entry| {
                    entry.started_at_ms.saturating_add(self.ttl_ms) > (self.clock)()
                })
            });
            if let Some(entry) = fresh {
                return entry.cell.get_or_init(load).await.clone();
            }
        }
        let entry = CachedReleaseBuildEntry {
            started_at_ms: (self.clock)(),
            cell: Arc::new(tokio::sync::OnceCell::new()),
        };
        if let Ok(mut entries) = self.entries.lock() {
            entries.insert(channel.to_string(), entry.clone());
        }
        let result = entry.cell.get_or_init(load).await.clone();
        if result.is_err() {
            // Why only our own entry: a forced reload may have replaced it
            // while this load was in flight; that entry stays servable.
            if let Ok(mut entries) = self.entries.lock() {
                let ours = entries
                    .get(channel)
                    .is_some_and(|current| Arc::ptr_eq(&current.cell, &entry.cell));
                if ours {
                    entries.remove(channel);
                }
            }
        }
        result
    }
}

fn publish_status(app: &AppHandle, state: &UpdaterState, status: NativeUpdaterStatus) {
    if let Ok(mut current) = state.status.lock() {
        *current = status.clone();
    }
    let _ = app.emit(EVENT_UPDATER_STATUS, status);
}

#[tauri::command]
pub fn mio_updater_get_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub fn mio_updater_get_status(state: State<UpdaterState>) -> NativeUpdaterStatus {
    state
        .status
        .lock()
        .map(|status| status.clone())
        .unwrap_or(NativeUpdaterStatus::Idle)
}

/// Which GitHub-backed check a non-default `mio_updater_check` request asks for.
/// Why mirrored: Electron routes the same options through `UpdateCheckVariant`
/// in `updater-check-state.ts` — perf only matches `rc.N.perf` tags, prerelease
/// matches the stable/RC series with perf excluded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ChannelCheckKind {
    /// Exact build jump from the settings picker (`check({channel, targetTag})`).
    Pinned,
    /// Ctrl+click modifier check: newest `X.Y.Z-rc.N.perf` tag only.
    Perf,
    /// Shift+click modifier check: newest stable-or-RC tag, perf excluded.
    Prerelease,
}

fn channel_check_kind(args: &UpdaterCheckArgs) -> Option<ChannelCheckKind> {
    if !args.channel.as_deref().unwrap_or("").is_empty()
        && !args.target_tag.as_deref().unwrap_or("").is_empty()
    {
        return Some(ChannelCheckKind::Pinned);
    }
    if args.include_perf_prerelease.unwrap_or(false) {
        return Some(ChannelCheckKind::Perf);
    }
    if args.include_prerelease.unwrap_or(false) {
        return Some(ChannelCheckKind::Prerelease);
    }
    None
}

fn clear_channel_build(state: &State<UpdaterState>) {
    if let Ok(mut pending) = state.pending_channel_build.lock() {
        *pending = None;
    }
}

/// Numeric release comparison mirroring `compareAppVersions`: core parts
/// numerically, stable above prerelease, identifiers numerically when both are
/// digits. Unparseable versions compare equal so a bad tag never wins a max.
fn compare_release_versions(left: &str, right: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let parse = |value: &str| {
        let normalized = value.trim().trim_start_matches(['v', 'V']);
        let (core, prerelease) = match normalized.split_once('-') {
            Some((core, pre)) => (core, Some(pre)),
            None => (normalized, None),
        };
        let mut parts = Vec::new();
        for part in core.split('.') {
            if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
                return None;
            }
            parts.push(part.parse::<u64>().unwrap_or(u64::MAX));
        }
        if parts.len() != 3 {
            return None;
        }
        let prerelease = match prerelease {
            Some(pre) if !pre.is_empty() => pre.split('.').map(str::to_string).collect(),
            Some(_) => return None,
            None => Vec::new(),
        };
        Some((parts, prerelease))
    };
    let (Some((left_core, left_pre)), Some((right_core, right_pre))) = (parse(left), parse(right))
    else {
        return Ordering::Equal;
    };
    for index in 0..3 {
        match left_core[index].cmp(&right_core[index]) {
            Ordering::Equal => {}
            ordering => return ordering,
        }
    }
    match (left_pre.is_empty(), right_pre.is_empty()) {
        (true, true) => Ordering::Equal,
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            let width = left_pre.len().max(right_pre.len());
            for index in 0..width {
                match (left_pre.get(index), right_pre.get(index)) {
                    (None, None) => return Ordering::Equal,
                    (None, _) => return Ordering::Less,
                    (_, None) => return Ordering::Greater,
                    (Some(left_part), Some(right_part)) => {
                        let ordering = compare_prerelease_identifier(left_part, right_part);
                        if ordering != Ordering::Equal {
                            return ordering;
                        }
                    }
                }
            }
            Ordering::Equal
        }
    }
}

fn compare_prerelease_identifier(left: &str, right: &str) -> std::cmp::Ordering {
    let left_numeric = !left.is_empty() && left.bytes().all(|byte| byte.is_ascii_digit());
    let right_numeric = !right.is_empty() && right.bytes().all(|byte| byte.is_ascii_digit());
    match (left_numeric, right_numeric) {
        (true, true) => left
            .parse::<u64>()
            .unwrap_or(u64::MAX)
            .cmp(&right.parse::<u64>().unwrap_or(u64::MAX)),
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        (false, false) => left.cmp(right),
    }
}

/// Why explicit: perf tags are `X.Y.Z-rc.N.perf`, and a plain "contains perf"
/// test would also match a hypothetical stable `+perf` build-metadata suffix.
fn is_perf_prerelease_version(version: &str) -> bool {
    let base = version.trim().trim_start_matches(['v', 'V']);
    let prerelease = match base.split_once('-') {
        Some((_, pre)) => pre,
        None => return false,
    };
    let identifiers: Vec<&str> = prerelease.split('.').collect();
    identifiers.len() == 3
        && identifiers[0] == "rc"
        && !identifiers[1].is_empty()
        && identifiers[1].bytes().all(|byte| byte.is_ascii_digit())
        && identifiers[2] == "perf"
}

/// Resolves a channel/variant check against an already-fetched build list.
/// Returns the build to report, or `None` when the answer is "not available".
/// Why pinned-needs-downgrade: the picker jumps to older tags on purpose, so
/// only the running version itself counts as not-available.
fn resolve_channel_build<'a>(
    current_version: &str,
    kind: ChannelCheckKind,
    target_tag: &str,
    builds: &'a [NativeReleaseBuild],
) -> Option<&'a NativeReleaseBuild> {
    use std::cmp::Ordering;
    match kind {
        ChannelCheckKind::Pinned => {
            builds
                .iter()
                .find(|build| build.tag == target_tag)
                .filter(|build| {
                    compare_release_versions(&build.version, current_version) != Ordering::Equal
                })
        }
        ChannelCheckKind::Prerelease => builds
            .iter()
            .filter(|build| !is_perf_prerelease_version(&build.version))
            .filter(|build| {
                compare_release_versions(&build.version, current_version) == Ordering::Greater
            })
            .max_by(|left, right| compare_release_versions(&left.version, &right.version)),
        ChannelCheckKind::Perf => builds
            .iter()
            .filter(|build| is_perf_prerelease_version(&build.version))
            .filter(|build| {
                compare_release_versions(&build.version, current_version) == Ordering::Greater
            })
            .max_by(|left, right| compare_release_versions(&left.version, &right.version)),
    }
}

/// GitHub-backed availability check for pinned builds and modifier-click
/// variants. The signed updater feed has no channel concept, so these resolve
/// against the release list and report availability with the release-page URL;
/// installation stays manual (see `mio_updater_download`).
async fn check_github_channel_build(
    app: AppHandle,
    state: &State<'_, UpdaterState>,
    user_initiated: bool,
    kind: ChannelCheckKind,
    channel: String,
    target_tag: String,
) -> Result<NativeUpdaterStatus, String> {
    publish_status(
        &app,
        state,
        NativeUpdaterStatus::Checking { user_initiated },
    );
    // Why up front: a stale signed pending_update must not survive into a
    // channel result, or Download would install a build the check never reported.
    clear_channel_build(state);
    if let Ok(mut pending) = state.pending_update.lock() {
        *pending = None;
    }
    if let Ok(mut bytes) = state.pending_bytes.lock() {
        *bytes = None;
    }
    // Why `rc` for bare variants: Shift/Ctrl+click checks run against the main
    // repo series, exactly like Electron's atom-feed preflight.
    let channel_name = if channel.is_empty() {
        "rc"
    } else {
        channel.as_str()
    };
    // Why cached: the picker and modifier checks re-list on every mount,
    // and each list was one GitHub API request against the shared quota.
    let builds = match state
        .release_build_cache
        .list(channel_name, false, || list_github_builds(channel_name))
        .await
    {
        Ok(builds) => builds,
        Err(message) => {
            let status = NativeUpdaterStatus::Error {
                message: message.clone(),
            };
            publish_status(&app, state, status.clone());
            return Err(message);
        }
    };
    let current_version = app.package_info().version.to_string();
    match resolve_channel_build(&current_version, kind, &target_tag, &builds) {
        Some(build) => {
            if let Ok(mut pending) = state.pending_channel_build.lock() {
                *pending = Some(ChannelBuildInstall {
                    version: build.version.clone(),
                    installer_url: build.installer_url.clone(),
                    release_url: build.release_url.clone(),
                });
            }
            let status = NativeUpdaterStatus::Available {
                version: build.version.clone(),
                changelog: Some(NativeChangelog {
                    release: NativeChangelogRelease {
                        title: format!("Mio {}", build.version),
                        description: build.name.clone().unwrap_or_default(),
                        release_notes_url: build.release_url.clone(),
                    },
                    releases_behind: None,
                }),
            };
            publish_status(&app, state, status.clone());
            Ok(status)
        }
        None => {
            if kind == ChannelCheckKind::Pinned
                && !builds.iter().any(|build| build.tag == target_tag)
            {
                let message = format!("No build \"{target_tag}\" in the {channel_name} channel.");
                let status = NativeUpdaterStatus::Error {
                    message: message.clone(),
                };
                publish_status(&app, state, status.clone());
                return Err(message);
            }
            let status = NativeUpdaterStatus::NotAvailable {
                user_initiated,
                delayed_update: None,
            };
            publish_status(&app, state, status.clone());
            Ok(status)
        }
    }
}

#[tauri::command]
pub async fn mio_updater_check(
    app: AppHandle,
    state: State<'_, UpdaterState>,
    args: Option<UpdaterCheckArgs>,
) -> Result<NativeUpdaterStatus, String> {
    reject_gui_isolation_update()?;
    let _operation = state.operation.lock().await;
    let args = args.unwrap_or_default();
    let user_initiated = args.user_initiated.unwrap_or(true);
    if !user_initiated
        && (state
            .pending_bytes
            .lock()
            .map_err(|e| e.to_string())?
            .is_some()
            || state
                .pending_channel_build
                .lock()
                .map_err(|e| e.to_string())?
                .is_some())
    {
        return Ok(NativeUpdaterStatus::Idle);
    }
    if let Some(kind) = channel_check_kind(&args) {
        return check_github_channel_build(
            app,
            &state,
            user_initiated,
            kind,
            args.channel.unwrap_or_default(),
            args.target_tag.unwrap_or_default(),
        )
        .await;
    }
    clear_channel_build(&state);
    publish_status(
        &app,
        &state,
        NativeUpdaterStatus::Checking { user_initiated },
    );
    *state.pending_update.lock().map_err(|e| e.to_string())? = None;
    *state.pending_bytes.lock().map_err(|e| e.to_string())? = None;
    let running_version = app.package_info().version.to_string();
    let result = async {
        app.updater_builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()?
            .check()
            .await
    }
    .await;
    let result = match result {
        Err(tauri_plugin_updater::Error::ReleaseNotFound) if no_published_release().await => {
            Ok(None)
        }
        other => other,
    };
    match result {
        Ok(Some(update)) => {
            if is_daemon_protocol_downgrade(
                running_version.as_str(),
                running_daemon_protocol_version(),
                read_manifest_daemon_protocol(&update.raw_json),
            ) {
                eprintln!(
                    "[updater] release {} held: older daemon protocol than current={}",
                    update.version, running_version
                );
                let status = NativeUpdaterStatus::NotAvailable {
                    user_initiated,
                    delayed_update: None,
                };
                publish_status(&app, &state, status.clone());
                return Ok(status);
            }
            let delay_days = args.delay_days.unwrap_or(0).min(90);
            if delay_days > 0 {
                let Some(date) = update.date else {
                    let message =
                        "The update manifest is missing its publication date.".to_string();
                    publish_status(
                        &app,
                        &state,
                        NativeUpdaterStatus::Error {
                            message: message.clone(),
                        },
                    );
                    return Err(message);
                };
                let released_at = date.unix_timestamp() * 1000;
                let available_at = released_at + i64::from(delay_days) * 86_400_000;
                if available_at > updater_now_ms() as i64 {
                    let status = NativeUpdaterStatus::NotAvailable {
                        user_initiated,
                        delayed_update: Some(DelayedUpdate {
                            version: update.version,
                            released_at,
                            available_at,
                            delay_days,
                        }),
                    };
                    publish_status(&app, &state, status.clone());
                    return Ok(status);
                }
            }
            let status = NativeUpdaterStatus::Available {
                version: update.version.clone(),
                changelog: update.body.clone().map(|description| NativeChangelog {
                    release: NativeChangelogRelease {
                        title: format!("Mio {}", update.version),
                        description,
                        release_notes_url: format!(
                            "https://github.com/{RELEASE_REPOSITORY}/releases/tag/v{}",
                            update.version
                        ),
                    },
                    releases_behind: None,
                }),
            };
            if let Ok(mut pending) = state.pending_update.lock() {
                *pending = Some(update);
            }
            if let Ok(mut bytes) = state.pending_bytes.lock() {
                *bytes = None;
            }
            publish_status(&app, &state, status.clone());
            Ok(status)
        }
        Ok(None) => {
            let status = NativeUpdaterStatus::NotAvailable {
                user_initiated,
                delayed_update: None,
            };
            publish_status(&app, &state, status.clone());
            Ok(status)
        }
        Err(error) => {
            let status = NativeUpdaterStatus::Error {
                message: error.to_string(),
            };
            publish_status(&app, &state, status.clone());
            Err(status_message(&status))
        }
    }
}

/// Lists published builds for the settings picker without coupling Tauri to the
/// Electron updater's in-process release cache: repeats inside the TTL share
/// one entry and only `force` starts a new load.
#[tauri::command]
pub async fn mio_updater_list_builds(
    state: State<'_, UpdaterState>,
    args: UpdaterBuildListArgs,
) -> Result<NativeReleaseBuildListResult, String> {
    reject_gui_isolation_update()?;
    let channel = args.channel;
    let force = args.force.unwrap_or(false);
    let result = state
        .release_build_cache
        .list(&channel, force, || list_github_builds(&channel))
        .await;
    Ok(match result {
        Ok(builds) => NativeReleaseBuildListResult {
            ok: true,
            channel,
            builds: Some(builds),
            message: None,
        },
        Err(message) => NativeReleaseBuildListResult {
            ok: false,
            channel,
            builds: None,
            message: Some(message),
        },
    })
}

async fn no_published_release() -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(GITHUB_API_TIMEOUT_SECS))
        .user_agent("Mio updater")
        .build()
    else {
        return false;
    };
    client
        .get(format!(
            "https://api.github.com/repos/{RELEASE_REPOSITORY}/releases/latest"
        ))
        .send()
        .await
        .is_ok_and(|response| response.status() == reqwest::StatusCode::NOT_FOUND)
}

async fn list_github_builds(channel: &str) -> Result<Vec<NativeReleaseBuild>, String> {
    let repository = match channel {
        "stable" | "rc" | "hourly" | "daily" | "adhoc" => RELEASE_REPOSITORY,
        _ => return Err(format!("Unknown release channel \"{channel}\".")),
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(GITHUB_API_TIMEOUT_SECS))
        .user_agent("Mio updater")
        .build()
        .map_err(|error| format!("Could not initialize the release client: {error}"))?;
    let url = format!(
        "https://api.github.com/repos/{repository}/releases?per_page={GITHUB_RELEASES_PER_PAGE}"
    );
    let response = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("Could not list {channel} builds: {error}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(if status.as_u16() == 404 {
            format!("No releases repository found at {repository}.")
        } else if status.as_u16() == 403 || status.as_u16() == 429 {
            format!("GitHub rate limit reached while listing {channel} builds.")
        } else {
            format!("Could not list {channel} builds (HTTP {status}).")
        });
    }
    let releases = response
        .json::<Vec<GitHubRelease>>()
        .await
        .map_err(|error| format!("Could not read the {channel} release list: {error}"))?;
    let mut builds = releases
        .into_iter()
        .filter_map(|release| parse_release_build(release, repository, channel))
        .collect::<Vec<_>>();
    // Why numeric and not lexicographic: plain string order puts `1.4.9`
    // above `1.4.214`, which misorders the settings picker and the "newest"
    // resolution in `resolve_channel_build`.
    builds.sort_by(|left, right| compare_release_versions(&right.version, &left.version));
    Ok(builds)
}

fn parse_release_build(
    release: GitHubRelease,
    repository: &str,
    requested_channel: &str,
) -> Option<NativeReleaseBuild> {
    if release.draft.unwrap_or(false) {
        return None;
    }
    let tag = release.tag_name?;
    let version = tag.strip_prefix('v').unwrap_or(&tag).to_owned();
    if !is_supported_release_version(&version)
        || release_channel_for_version(&version) != requested_channel
    {
        return None;
    }
    let assets = release
        .assets
        .unwrap_or_default()
        .into_iter()
        .filter_map(|asset| asset.name)
        .collect::<Vec<_>>();
    if !has_installable_asset(&assets) {
        return None;
    }
    let encoded_tag = utf8_percent_encode(&tag, NON_ALPHANUMERIC).to_string();
    let release_url = release
        .html_url
        .unwrap_or_else(|| format!("https://github.com/{repository}/releases/tag/{encoded_tag}"));
    let name = release
        .name
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty() && value != &tag);
    let installer_url = find_installer_asset(&assets).map(|asset| {
        format!(
            "https://github.com/{repository}/releases/download/{}/{}",
            encoded_tag,
            utf8_percent_encode(asset, NON_ALPHANUMERIC)
        )
    });
    Some(NativeReleaseBuild {
        tag,
        version,
        channel: requested_channel.to_owned(),
        name,
        published_at: release.published_at,
        release_url,
        installer_url,
    })
}

fn release_channel_for_version(version: &str) -> &'static str {
    if version.contains("-hourly.") {
        "hourly"
    } else if version.contains("-daily.") {
        "daily"
    } else if version.contains("-adhoc.") {
        "adhoc"
    } else if version.contains('-') {
        "rc"
    } else {
        "stable"
    }
}

fn is_supported_release_version(version: &str) -> bool {
    let (base, prerelease) = version
        .split_once('-')
        .map_or((version, None), |(base, suffix)| (base, Some(suffix)));
    let base_parts = base.split('.').collect::<Vec<_>>();
    base_parts.len() == 3
        && base_parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
        && prerelease.map_or(true, |suffix| !suffix.is_empty())
}

fn has_installable_asset(assets: &[String]) -> bool {
    assets.iter().any(|name| name == "latest.json") && find_installer_asset(assets).is_some()
}

fn find_installer_asset(assets: &[String]) -> Option<&str> {
    if cfg!(target_os = "windows") {
        assets
            .iter()
            .find(|asset| asset.to_ascii_lowercase().ends_with("-setup.exe"))
            .map(String::as_str)
    } else if cfg!(target_os = "macos") {
        assets
            .iter()
            .find(|asset| asset.to_ascii_lowercase().ends_with(".dmg"))
            .map(String::as_str)
    } else if cfg!(target_os = "linux") {
        assets
            .iter()
            .find(|asset| asset.to_ascii_lowercase().ends_with(".appimage"))
            .map(String::as_str)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::{
        channel_check_kind, compare_release_versions, is_daemon_protocol_downgrade,
        is_perf_prerelease_version, is_supported_release_version, read_manifest_daemon_protocol,
        release_channel_for_version, resolve_channel_build, should_abandon_channel_card,
        ChannelCheckKind, NativeReleaseBuild, NativeUpdaterStatus, ReleaseBuildListCache,
        UpdaterCheckArgs, RELEASE_BUILD_CACHE_TTL_MS, RELEASE_REPOSITORY,
    };
    use std::cmp::Ordering;
    use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering as AtomicOrdering};
    use std::sync::Arc;

    fn channel_build(tag: &str, version: &str) -> NativeReleaseBuild {
        NativeReleaseBuild {
            tag: tag.to_string(),
            version: version.to_string(),
            channel: "rc".to_string(),
            name: None,
            published_at: None,
            release_url: format!("https://github.com/{RELEASE_REPOSITORY}/releases/tag/{tag}"),
            installer_url: None,
        }
    }

    fn build_list_cache(now: Arc<AtomicU64>) -> ReleaseBuildListCache {
        ReleaseBuildListCache::with_clock(
            RELEASE_BUILD_CACHE_TTL_MS,
            Box::new(move || now.load(AtomicOrdering::SeqCst)),
        )
    }

    fn rc_builds() -> Vec<NativeReleaseBuild> {
        vec![channel_build("v1.4.214-rc.1", "1.4.214-rc.1")]
    }

    fn check_args(
        include_prerelease: bool,
        include_perf_prerelease: bool,
        channel: Option<&str>,
        target_tag: Option<&str>,
    ) -> UpdaterCheckArgs {
        UpdaterCheckArgs {
            user_initiated: Some(true),
            delay_days: None,
            include_prerelease: Some(include_prerelease),
            include_perf_prerelease: Some(include_perf_prerelease),
            channel: channel.map(str::to_string),
            target_tag: target_tag.map(str::to_string),
        }
    }

    #[test]
    fn classifies_release_channels_from_version_stamps() {
        assert_eq!(release_channel_for_version("1.4.214"), "stable");
        assert_eq!(release_channel_for_version("1.4.214-rc.1"), "rc");
        assert_eq!(
            release_channel_for_version("1.4.214-hourly.202610190300"),
            "hourly"
        );
        assert_eq!(
            release_channel_for_version("1.4.214-daily.202610190300"),
            "daily"
        );
        assert_eq!(
            release_channel_for_version("1.4.214-adhoc.20261019030000"),
            "adhoc"
        );
    }

    #[test]
    fn rejects_non_semver_release_tags() {
        assert!(is_supported_release_version("1.4.214"));
        assert!(is_supported_release_version("1.4.214-rc.1"));
        assert!(!is_supported_release_version("latest"));
        assert!(!is_supported_release_version("1.4"));
        assert!(!is_supported_release_version("1.4.214-"));
    }

    #[test]
    fn daemon_protocol_guard_blocks_only_downgrades() {
        // An explicit older protocol blocks every running channel.
        for version in ["1.4.224", "1.4.224-rc.1", "1.4.224-hourly.202610190300"] {
            assert!(is_daemon_protocol_downgrade(version, 64, Some(63)));
        }
        // Same or newer protocols never block, even from a dev channel.
        for target in [Some(64), Some(65)] {
            assert!(!is_daemon_protocol_downgrade(
                "1.4.224-hourly.202610190300",
                64,
                target
            ));
        }
        // Manifests published before the field hold dev builds only: stable and
        // rc lines move forward, while a same-numbered release cut before a
        // main build ranks newer by semver yet ships an older daemon.
        assert!(is_daemon_protocol_downgrade(
            "1.4.224-hourly.202610190300",
            64,
            None
        ));
        assert!(is_daemon_protocol_downgrade(
            "1.4.224-adhoc.20261019030000",
            64,
            None
        ));
        assert!(!is_daemon_protocol_downgrade("1.4.224", 64, None));
        assert!(!is_daemon_protocol_downgrade("1.4.224-rc.1", 64, None));
    }

    #[test]
    fn manifest_protocol_reads_only_plain_positive_integers() {
        let parse = |field: serde_json::Value| {
            read_manifest_daemon_protocol(&serde_json::json!({
                "version": "1.4.225",
                "daemonProtocolVersion": field
            }))
        };
        assert_eq!(parse(serde_json::json!(64)), Some(64));
        assert_eq!(parse(serde_json::json!(u64::MAX)), Some(u64::MAX));
        // Fractions, negatives, strings and oversized integers read as absent;
        // a dev build then treats the manifest as pre-field instead of wrapping.
        assert_eq!(parse(serde_json::json!(64.5)), None);
        assert_eq!(parse(serde_json::json!(-1)), None);
        assert_eq!(parse(serde_json::json!(0)), None);
        assert_eq!(parse(serde_json::json!("64")), None);
        assert_eq!(parse(serde_json::json!(1e30)), None);
        assert_eq!(
            read_manifest_daemon_protocol(&serde_json::json!({ "version": "1.4.225" })),
            None
        );
    }

    #[test]
    fn compares_release_versions_numerically() {
        assert_eq!(compare_release_versions("1.4.9", "1.4.214"), Ordering::Less);
        assert_eq!(
            compare_release_versions("1.4.214", "1.4.214"),
            Ordering::Equal
        );
        assert_eq!(
            compare_release_versions("2.0.0", "1.9.9"),
            Ordering::Greater
        );
        // Why stable above prerelease: mirrors `compareAppVersions`.
        assert_eq!(
            compare_release_versions("1.4.214", "1.4.214-rc.1"),
            Ordering::Greater
        );
        assert_eq!(
            compare_release_versions("1.4.214-rc.1", "1.4.214-rc.2"),
            Ordering::Less
        );
        assert_eq!(
            compare_release_versions("1.4.214-rc.1", "1.4.214-rc.1.perf"),
            Ordering::Less
        );
        // Why equal on garbage: an unparseable tag must never win a newest pick.
        assert_eq!(
            compare_release_versions("latest", "1.4.214"),
            Ordering::Equal
        );
        assert_eq!(compare_release_versions("1.4", "1.4.214"), Ordering::Equal);
    }

    #[test]
    fn detects_perf_prerelease_versions() {
        assert!(is_perf_prerelease_version("1.4.214-rc.1.perf"));
        assert!(!is_perf_prerelease_version("1.4.214-rc.1"));
        assert!(!is_perf_prerelease_version("1.4.214"));
        assert!(!is_perf_prerelease_version("1.4.214-hourly.202610190300"));
        assert!(!is_perf_prerelease_version("1.4.214-rc.perf"));
    }

    #[test]
    fn routes_check_args_to_channel_check_kinds() {
        assert_eq!(channel_check_kind(&UpdaterCheckArgs::default()), None);
        assert_eq!(
            channel_check_kind(&check_args(true, false, None, None)),
            Some(ChannelCheckKind::Prerelease)
        );
        // Why perf wins: Electron's variant routing checks perf first too.
        assert_eq!(
            channel_check_kind(&check_args(true, true, None, None)),
            Some(ChannelCheckKind::Perf)
        );
        assert_eq!(
            channel_check_kind(&check_args(false, false, Some("rc"), Some("v1.4.1"))),
            Some(ChannelCheckKind::Pinned)
        );
        // Why none: a pinned check needs both parts, like Electron's options trio.
        assert_eq!(
            channel_check_kind(&check_args(false, false, Some("rc"), None)),
            None
        );
    }

    #[test]
    fn resolves_pinned_builds_including_older_ones() {
        let builds = vec![
            channel_build("v1.4.214", "1.4.214"),
            channel_build("v1.4.200", "1.4.200"),
        ];
        let found = resolve_channel_build("1.4.214", ChannelCheckKind::Pinned, "v1.4.200", &builds);
        assert_eq!(found.map(|build| build.version.as_str()), Some("1.4.200"));
        // Why none: jumping to the running build is a not-available, not an error.
        assert!(
            resolve_channel_build("1.4.214", ChannelCheckKind::Pinned, "v1.4.214", &builds)
                .is_none()
        );
        assert!(
            resolve_channel_build("1.4.214", ChannelCheckKind::Pinned, "v9.9.9", &builds).is_none()
        );
    }

    #[test]
    fn resolves_variant_checks_to_the_newest_matching_build() {
        let builds = vec![
            channel_build("v1.4.214", "1.4.214"),
            channel_build("v1.4.220-rc.1", "1.4.220-rc.1"),
            channel_build("v1.4.230-rc.2.perf", "1.4.230-rc.2.perf"),
        ];
        // Why rc.1: the prerelease series skips perf tags even when newer.
        let prerelease =
            resolve_channel_build("1.4.214", ChannelCheckKind::Prerelease, "", &builds);
        assert_eq!(
            prerelease.map(|build| build.version.as_str()),
            Some("1.4.220-rc.1")
        );
        let perf = resolve_channel_build("1.4.214", ChannelCheckKind::Perf, "", &builds);
        assert_eq!(
            perf.map(|build| build.version.as_str()),
            Some("1.4.230-rc.2.perf")
        );
        // Why none: nothing newer on either series.
        assert!(resolve_channel_build(
            "1.4.230-rc.2.perf",
            ChannelCheckKind::Prerelease,
            "",
            &builds
        )
        .is_none());
        assert!(
            resolve_channel_build("1.4.230-rc.2.perf", ChannelCheckKind::Perf, "", &builds)
                .is_none()
        );
    }

    fn available_status() -> NativeUpdaterStatus {
        NativeUpdaterStatus::Available {
            version: "9.9.9".to_string(),
            changelog: None,
        }
    }

    #[test]
    fn dismiss_abandons_only_unacted_channel_cards() {
        assert!(should_abandon_channel_card(&available_status(), true));
        assert!(!should_abandon_channel_card(&available_status(), false));
        assert!(!should_abandon_channel_card(
            &NativeUpdaterStatus::Idle,
            true
        ));
        assert!(!should_abandon_channel_card(
            &NativeUpdaterStatus::Downloaded {
                version: "9.9.9".to_string()
            },
            true
        ));
    }

    #[test]
    fn release_build_cache_serves_repeats_within_the_ttl() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = build_list_cache(Arc::clone(&now));
        let loads = Arc::new(AtomicUsize::new(0));
        for _ in 0..2 {
            let counter = Arc::clone(&loads);
            let builds = tauri::async_runtime::block_on(cache.list("rc", false, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(rc_builds())
            }))
            .expect("cached list");
            assert_eq!(builds.len(), 1);
        }
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 1);
    }

    #[test]
    fn release_build_cache_reloads_after_the_ttl() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = build_list_cache(Arc::clone(&now));
        let loads = Arc::new(AtomicUsize::new(0));
        for _ in 0..2 {
            let counter = Arc::clone(&loads);
            tauri::async_runtime::block_on(cache.list("rc", false, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(rc_builds())
            }))
            .expect("cached list");
            now.fetch_add(RELEASE_BUILD_CACHE_TTL_MS + 1, AtomicOrdering::SeqCst);
        }
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 2);
    }

    #[test]
    fn release_build_cache_reloads_on_force_inside_the_ttl() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = build_list_cache(Arc::clone(&now));
        let loads = Arc::new(AtomicUsize::new(0));
        for force in [false, true] {
            let counter = Arc::clone(&loads);
            tauri::async_runtime::block_on(cache.list("rc", force, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(rc_builds())
            }))
            .expect("cached list");
        }
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 2);
    }

    #[test]
    fn release_build_cache_keys_by_channel() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = build_list_cache(Arc::clone(&now));
        let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
        for channel in ["rc", "hourly", "rc"] {
            let seen_channels = Arc::clone(&seen);
            tauri::async_runtime::block_on(cache.list(channel, false, || async move {
                seen_channels
                    .lock()
                    .ok()
                    .map(|mut channels| channels.push(channel.to_string()));
                Ok(rc_builds())
            }))
            .expect("cached list");
        }
        assert_eq!(
            seen.lock().ok().map(|channels| channels.clone()),
            Some(vec!["rc".to_string(), "hourly".to_string()])
        );
    }

    #[test]
    fn release_build_cache_does_not_keep_failed_loads() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = build_list_cache(Arc::clone(&now));
        let loads = Arc::new(AtomicUsize::new(0));
        let first = {
            let counter = Arc::clone(&loads);
            tauri::async_runtime::block_on(cache.list("rc", false, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Err("GitHub rate limit reached.".to_string())
            }))
        };
        assert!(first.is_err());
        let second = {
            let counter = Arc::clone(&loads);
            tauri::async_runtime::block_on(cache.list("rc", false, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(rc_builds())
            }))
        };
        assert_eq!(second.expect("retry lists").len(), 1);
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 2);
    }

    #[test]
    fn release_build_cache_shares_one_in_flight_load() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = Arc::new(build_list_cache(Arc::clone(&now)));
        let loads = Arc::new(AtomicUsize::new(0));
        let entered = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let barrier = Arc::new(std::sync::Barrier::new(2));
        std::thread::scope(|scope| {
            let thread_cache = Arc::clone(&cache);
            let thread_loads = Arc::clone(&loads);
            let thread_entered = Arc::clone(&entered);
            let thread_barrier = Arc::clone(&barrier);
            scope.spawn(move || {
                thread_barrier.wait();
                tauri::async_runtime::block_on(thread_cache.list("rc", false, || async move {
                    thread_entered.store(true, AtomicOrdering::SeqCst);
                    std::thread::sleep(std::time::Duration::from_millis(300));
                    thread_loads.fetch_add(1, AtomicOrdering::SeqCst);
                    Ok(rc_builds())
                }))
                .expect("shared load");
            });
            barrier.wait();
            // Why spin: the second caller must arrive while the first fetch
            // is in flight, or it would legitimately start its own load.
            for _ in 0..5_000 {
                if entered.load(AtomicOrdering::SeqCst) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            assert!(entered.load(AtomicOrdering::SeqCst));
            let counter = Arc::clone(&loads);
            tauri::async_runtime::block_on(cache.list("rc", false, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(rc_builds())
            }))
            .expect("shared load");
        });
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 1);
    }

    #[test]
    fn release_build_cache_keeps_a_forced_reload_over_a_failing_entry() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let cache = Arc::new(build_list_cache(Arc::clone(&now)));
        let loads = Arc::new(AtomicUsize::new(0));
        let entered = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let (fail_tx, fail_rx) = tokio::sync::oneshot::channel::<String>();
        let fail_rx = Arc::new(std::sync::Mutex::new(Some(fail_rx)));
        std::thread::scope(|scope| {
            let (thread_cache, thread_loads, thread_entered, thread_fail_rx) = (
                Arc::clone(&cache),
                Arc::clone(&loads),
                Arc::clone(&entered),
                Arc::clone(&fail_rx),
            );
            scope.spawn(move || {
                tauri::async_runtime::block_on(thread_cache.list(
                    "rc",
                    false,
                    move || async move {
                        thread_loads.fetch_add(1, AtomicOrdering::SeqCst);
                        thread_entered.store(true, AtomicOrdering::SeqCst);
                        let receiver = thread_fail_rx
                            .lock()
                            .ok()
                            .and_then(|mut receiver| receiver.take())
                            .expect("failing load owns the receiver");
                        Err(receiver.await.unwrap_or_else(|_| "timed out".to_string()))
                    },
                ))
                .expect_err("first load fails");
            });
            for _ in 0..5_000 {
                if entered.load(AtomicOrdering::SeqCst) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            assert!(entered.load(AtomicOrdering::SeqCst));
            let counter = Arc::clone(&loads);
            tauri::async_runtime::block_on(cache.list("rc", true, || async move {
                counter.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(rc_builds())
            }))
            .expect("forced reload");
            let _ = fail_tx.send("timed out".to_string());
        });
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 2);
        // The surviving forced entry serves the next call without a third load.
        let counter = Arc::clone(&loads);
        let builds = tauri::async_runtime::block_on(cache.list("rc", false, || async move {
            counter.fetch_add(1, AtomicOrdering::SeqCst);
            Ok(rc_builds())
        }))
        .expect("forced entry serves");
        assert_eq!(builds.len(), 1);
        assert_eq!(loads.load(AtomicOrdering::SeqCst), 2);
    }
}

#[tauri::command]
pub async fn mio_updater_download(
    app: AppHandle,
    expected_version: Option<String>,
    state: State<'_, UpdaterState>,
) -> Result<NativeUpdaterStatus, String> {
    reject_gui_isolation_update()?;
    let _operation = state.operation.lock().await;
    let update = state
        .pending_update
        .lock()
        .map_err(|_| "Updater state is unavailable.".to_string())?
        .clone()
        .ok_or_else(|| {
            // Why a guided error: channel/variant checks resolve GitHub builds
            // the signed feed cannot install, mirroring Electron's pinned
            // dev-channel error that points at the release page instead.
            if let Ok(pending) = state.pending_channel_build.lock() {
                if let Some(build) = pending.as_ref() {
                    let location = build.installer_url.as_deref().unwrap_or(&build.release_url);
                    return format!(
                        "Build {} cannot be installed by the signed updater. Download the installer from {} and run it once — updates work normally from there, including back to Stable.",
                        build.version, location
                    );
                }
            }
            "No update is available to download.".to_string()
        })?;
    if expected_version
        .as_ref()
        .is_some_and(|v| v != &update.version)
    {
        return Err("The selected update changed.".to_string());
    }
    let version = update.version.clone();
    let progress_version = version.clone();
    let app_for_progress = app.clone();
    let mut downloaded_bytes = 0u64;
    let bytes = update
        .download(
            move |chunk_length, content_length| {
                downloaded_bytes = downloaded_bytes.saturating_add(chunk_length as u64);
                let percent = content_length
                    .filter(|length| *length > 0)
                    .map(|length| ((downloaded_bytes as f64 / length as f64) * 100.0).min(100.0))
                    .unwrap_or(0.0);
                let state = app_for_progress.state::<UpdaterState>();
                publish_status(
                    &app_for_progress,
                    &state,
                    NativeUpdaterStatus::Downloading {
                        percent,
                        version: progress_version.clone(),
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|error| {
            let message = error.to_string();
            publish_status(
                &app,
                &state,
                NativeUpdaterStatus::Error {
                    message: message.clone(),
                },
            );
            message
        })?;
    if let Ok(mut pending_bytes) = state.pending_bytes.lock() {
        *pending_bytes = Some(bytes);
    }
    let status = NativeUpdaterStatus::Downloaded { version };
    publish_status(&app, &state, status.clone());
    Ok(status)
}

#[tauri::command]
pub async fn mio_updater_quit_and_install(
    app: AppHandle,
    expected_version: Option<String>,
    state: State<'_, UpdaterState>,
) -> Result<(), String> {
    reject_gui_isolation_update()?;
    let _operation = state.operation.lock().await;
    let update = state
        .pending_update
        .lock()
        .map_err(|_| "Updater state is unavailable.".to_string())?
        .clone()
        .ok_or_else(|| "No update is available to install.".to_string())?;
    if expected_version
        .as_ref()
        .is_some_and(|v| v != &update.version)
    {
        return Err("The selected update changed.".to_string());
    }
    let bytes = state
        .pending_bytes
        .lock()
        .map_err(|_| "Updater state is unavailable.".to_string())?;
    let bytes = bytes
        .as_ref()
        .ok_or_else(|| "Download the update before installing it.".to_string())?;
    update.install(bytes).map_err(|error| error.to_string())?;
    app.restart()
}

/// Whether dismissing the update card abandons native state.
/// Why mirrored: Electron only abandons un-acted local/pinned cards — a plain
/// signed-feed card dismisses renderer-locally and keeps its pending update.
fn should_abandon_channel_card(status: &NativeUpdaterStatus, channel_pending: bool) -> bool {
    channel_pending && matches!(status, NativeUpdaterStatus::Available { .. })
}

#[tauri::command]
pub fn mio_updater_dismiss_nudge() {
    // No-op by parity: Tauri runs no nudge campaigns and its statuses never carry
    // an active nudge id, so the renderer only calls this with nothing to dismiss.
}

#[tauri::command]
pub fn mio_updater_dismiss_available_update(app: AppHandle, state: State<UpdaterState>) {
    let channel_pending = state
        .pending_channel_build
        .lock()
        .map(|pending| pending.is_some())
        .unwrap_or(false);
    let abandon = state
        .status
        .lock()
        .map(|status| should_abandon_channel_card(&status, channel_pending))
        .unwrap_or(false);
    if !abandon {
        return;
    }
    clear_channel_build(&state);
    publish_status(&app, &state, NativeUpdaterStatus::Idle);
}

fn status_message(status: &NativeUpdaterStatus) -> String {
    match status {
        NativeUpdaterStatus::Error { message } => message.clone(),
        _ => "Updater operation failed.".to_string(),
    }
}
