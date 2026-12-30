use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::browser_cookie_import::{clear_default_cookies, import_cookies_from_file};
use crate::browser_cookie_source_import::import_cookies_from_browser;
use crate::browser_session_detection::{detect_installed_browsers, DetectedBrowser};

const DEFAULT_PARTITION: &str = "persist:mio-browser";
const SESSION_PARTITION_PREFIX: &str = "persist:mio-browser-session-";
const METADATA_FILE_NAME: &str = "browser-session-meta.json";

static NEXT_PROFILE_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionProfileSource {
    pub browser_family: String,
    pub profile_name: Option<String>,
    pub imported_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionProfile {
    pub id: String,
    pub scope: String,
    pub partition: String,
    pub label: String,
    pub source: Option<BrowserSessionProfileSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<ManagedProfileOwner>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ManagedProfileOwner {
    Repo { id: String },
    Worktree { id: String },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedBrowserSessionState {
    #[serde(default)]
    profiles: Vec<BrowserSessionProfile>,
    #[serde(default)]
    default_profile_id: Option<String>,
    #[serde(skip)]
    default_source: Option<BrowserSessionProfileSource>,
}

#[derive(Debug)]
pub struct BrowserSessionState {
    metadata_path: Option<PathBuf>,
    state: Mutex<PersistedBrowserSessionState>,
}

impl BrowserSessionState {
    pub fn from_app(app: &AppHandle) -> Self {
        let metadata_path = app
            .path()
            .app_data_dir()
            .ok()
            .map(|directory| directory.join(METADATA_FILE_NAME));
        Self::new(metadata_path)
    }

    pub fn new(metadata_path: Option<PathBuf>) -> Self {
        Self {
            state: Mutex::new(load_state(metadata_path.as_deref())),
            metadata_path,
        }
    }

    fn snapshot(&self) -> PersistedBrowserSessionState {
        self.state
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone()
    }

    // Commit profiles and their default together, and publish only after the rename succeeds.
    fn update<T>(
        &self,
        change: impl FnOnce(&mut PersistedBrowserSessionState) -> Option<T>,
    ) -> std::io::Result<Option<T>> {
        let mut current = self.state.lock().unwrap_or_else(|err| err.into_inner());
        let mut next = current.clone();
        let Some(result) = change(&mut next) else {
            return Ok(None);
        };
        if *current == next {
            return Ok(Some(result));
        }
        if let Some(path) = self.metadata_path.as_ref() {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)?;
            }
            let temporary_path = path.with_extension("json.tmp");
            fs::write(
                &temporary_path,
                serde_json::to_vec_pretty(&next).map_err(std::io::Error::other)?,
            )?;
            fs::rename(temporary_path, path)?;
        }
        *current = next;
        Ok(Some(result))
    }

    fn listing(&self) -> PersistedBrowserSessionState {
        let mut snapshot = self.snapshot();
        let mut builtin = default_profile();
        builtin.source = snapshot.default_source.take();
        snapshot.profiles.insert(0, builtin);
        snapshot
    }

    pub fn list(&self) -> Vec<BrowserSessionProfile> {
        self.listing().profiles
    }

    pub fn create(&self, scope: String, label: String) -> Option<BrowserSessionProfile> {
        self.create_profile(scope, label, None)
    }

    fn create_profile(
        &self,
        scope: String,
        label: String,
        owner: Option<ManagedProfileOwner>,
    ) -> Option<BrowserSessionProfile> {
        if scope != "isolated" && scope != "imported" {
            return None;
        }
        let label = label.trim();
        let label = if owner.is_some() && label.len() > 200 {
            let mut limit = 200;
            while !label.is_char_boundary(limit) {
                limit -= 1;
            }
            &label[..limit]
        } else {
            label
        };
        if label.is_empty() || label.len() > 200 {
            return None;
        }
        self.update(|state| {
            if owner.is_some() {
                if let Some(existing) = state.profiles.iter().find(|profile| profile.owner == owner)
                {
                    return Some(existing.clone());
                }
            }
            let id = new_profile_id();
            let profile = BrowserSessionProfile {
                partition: format!("{SESSION_PARTITION_PREFIX}{id}"),
                id,
                scope,
                label: label.to_owned(),
                source: None,
                owner,
            };
            state.profiles.push(profile.clone());
            Some(profile)
        })
        .ok()
        .flatten()
    }

    pub fn delete(&self, profile_id: &str) -> bool {
        self.update(|state| {
            let index = state
                .profiles
                .iter()
                .position(|profile| profile.id == profile_id)?;
            state.profiles.remove(index);
            if state.default_profile_id.as_deref() == Some(profile_id) {
                state.default_profile_id = None;
            }
            Some(())
        })
        .ok()
        .flatten()
        .is_some()
    }

    pub fn default_profile_id(&self) -> Option<String> {
        self.state
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .default_profile_id
            .clone()
    }

    pub fn set_default_profile(
        &self,
        profile_id: Option<&str>,
    ) -> std::io::Result<Option<BrowserSessionProfile>> {
        self.update(|state| {
            let id = profile_id.filter(|id| *id != "default");
            let profile = match id {
                Some(id) => state
                    .profiles
                    .iter()
                    .find(|profile| profile.id == id)?
                    .clone(),
                None => default_profile(),
            };
            state.default_profile_id = id.map(str::to_owned);
            Some(profile)
        })
    }

    pub fn resolve_partition(&self, profile_id: Option<&str>) -> String {
        let profiles = self.list();
        profile_id
            .and_then(|id| profiles.iter().find(|profile| profile.id == id))
            .map(|profile| profile.partition.clone())
            .unwrap_or_else(|| DEFAULT_PARTITION.to_owned())
    }

    pub fn profile_partition(&self, profile_id: &str) -> Option<String> {
        self.list()
            .into_iter()
            .find(|profile| profile.id == profile_id)
            .map(|profile| profile.partition)
    }

    pub fn update_source(&self, profile_id: &str, source: BrowserSessionProfileSource) -> bool {
        if profile_id == "default" {
            self.state
                .lock()
                .unwrap_or_else(|err| err.into_inner())
                .default_source = Some(source);
            return true;
        }
        self.update(|state| {
            let profile = state
                .profiles
                .iter_mut()
                .find(|profile| profile.id == profile_id)?;
            profile.source = Some(source);
            Some(())
        })
        .ok()
        .flatten()
        .is_some()
    }
}

fn default_profile() -> BrowserSessionProfile {
    BrowserSessionProfile {
        id: "default".to_owned(),
        scope: "default".to_owned(),
        partition: DEFAULT_PARTITION.to_owned(),
        label: "Default".to_owned(),
        source: None,
        owner: None,
    }
}

fn load_state(path: Option<&std::path::Path>) -> PersistedBrowserSessionState {
    let mut profiles = Vec::<BrowserSessionProfile>::new();
    let Some(path) = path else {
        return PersistedBrowserSessionState::default();
    };
    let Ok(contents) = fs::read(path) else {
        return PersistedBrowserSessionState::default();
    };
    let Ok(state) = serde_json::from_slice::<PersistedBrowserSessionState>(&contents) else {
        return PersistedBrowserSessionState::default();
    };
    for profile in state.profiles {
        if profile.id != "default"
            && (profile.scope == "isolated" || profile.scope == "imported")
            && profile.partition.starts_with(SESSION_PARTITION_PREFIX)
            && !profiles.iter().any(|existing| existing.id == profile.id)
        {
            profiles.push(profile);
        }
    }
    let default_profile_id = state
        .default_profile_id
        .filter(|id| profiles.iter().any(|profile| profile.id == *id));
    PersistedBrowserSessionState {
        profiles,
        default_profile_id,
        default_source: None,
    }
}

fn new_profile_id() -> String {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let counter = NEXT_PROFILE_ID.fetch_add(1, Ordering::Relaxed);
    format!("{timestamp:032x}-{counter:016x}")
}

// Desktop CLI requests use the same state and serialized writes as native Settings.
#[derive(Deserialize)]
#[serde(tag = "type")]
pub enum DesktopProfileRequest {
    #[serde(rename = "mio_desktop_browser_profile_request")]
    Request {
        id: String,
        request: ProfileOperation,
    },
}

#[derive(Deserialize)]
#[serde(tag = "method", content = "params")]
pub enum ProfileOperation {
    #[serde(rename = "browserProfileList")]
    List,
    #[serde(rename = "browserProfileCreate")]
    Create(BrowserSessionCreateArgs),
    #[serde(rename = "browserProfileEnsureManaged")]
    EnsureManaged {
        owner: ManagedProfileOwner,
        label: String,
    },
    #[serde(rename = "browserProfileDelete")]
    Delete(BrowserSessionProfileIdArgs),
    #[serde(rename = "browserProfileSetDefault")]
    SetDefault(BrowserSessionResolveArgs),
}

impl DesktopProfileRequest {
    pub fn parse(line: &[u8]) -> Option<Self> {
        serde_json::from_slice(line).ok()
    }

    pub fn reply(self, app: &AppHandle) -> Vec<u8> {
        use serde_json::json;
        let Self::Request { id, request } = self;
        let state = app.state::<BrowserSessionState>();
        let (result, changed) = match request {
            ProfileOperation::List => (json!(state.listing()), false),
            ProfileOperation::EnsureManaged { owner, label } => {
                let profile = state.create_profile("isolated".to_owned(), label, Some(owner));
                (json!({ "profile": profile }), profile.is_some())
            }
            ProfileOperation::Create(args) => {
                let profile = state.create(args.scope, args.label);
                (json!({ "profile": profile }), profile.is_some())
            }
            ProfileOperation::Delete(args) => {
                let deleted = state.delete(&args.profile_id);
                (
                    json!({ "deleted": deleted, "profileId": args.profile_id }),
                    deleted,
                )
            }
            ProfileOperation::SetDefault(args) => {
                match state.set_default_profile(args.profile_id.as_deref()) {
                    Ok(Some(profile)) => (
                        json!({
                            "defaultProfileId": (profile.id != "default").then_some(&profile.id),
                            "profileId": profile.id,
                            "profileLabel": profile.label,
                        }),
                        true,
                    ),
                    Ok(None) => (json!({ "error": "invalid_argument" }), false),
                    Err(_) => (json!({ "error": "browser_error" }), false),
                }
            }
        };
        if changed {
            let _ = app.emit_to("main", "browser:session-profiles-changed", ());
        }
        let mut frame = json!({
            "type": "mio_desktop_browser_profile_reply", "id": id, "result": result
        })
        .to_string()
        .into_bytes();
        frame.push(b'\n');
        frame
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionCreateArgs {
    pub scope: String,
    pub label: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionProfileIdArgs {
    pub profile_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionResolveArgs {
    pub profile_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionImportArgs {
    pub profile_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSessionImportFromBrowserArgs {
    pub profile_id: String,
    pub browser_family: String,
    pub browser_profile: Option<String>,
}

#[tauri::command]
pub fn mio_browser_session_list_profiles(
    state: State<BrowserSessionState>,
) -> Vec<BrowserSessionProfile> {
    state.list()
}

#[tauri::command]
pub fn mio_browser_session_create_profile(
    state: State<BrowserSessionState>,
    args: BrowserSessionCreateArgs,
) -> Option<BrowserSessionProfile> {
    state.create(args.scope, args.label)
}

#[tauri::command]
pub fn mio_browser_session_delete_profile(
    state: State<BrowserSessionState>,
    args: BrowserSessionProfileIdArgs,
) -> bool {
    state.delete(&args.profile_id)
}

#[tauri::command]
pub fn mio_browser_session_get_default_profile(
    state: State<BrowserSessionState>,
) -> Option<String> {
    state.default_profile_id()
}

#[tauri::command]
pub fn mio_browser_session_set_default_profile(
    state: State<BrowserSessionState>,
    args: BrowserSessionResolveArgs,
) -> Result<Option<BrowserSessionProfile>, String> {
    state
        .set_default_profile(args.profile_id.as_deref())
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn mio_browser_session_ensure_managed_profile(
    state: State<BrowserSessionState>,
    owner: ManagedProfileOwner,
    label: String,
) -> Result<BrowserSessionProfile, String> {
    state
        .create_profile("isolated".to_owned(), label, Some(owner))
        .ok_or_else(|| "Could not save the managed browser profile".to_owned())
}

#[tauri::command]
pub fn mio_browser_session_resolve_partition(
    state: State<BrowserSessionState>,
    args: BrowserSessionResolveArgs,
) -> String {
    state.resolve_partition(args.profile_id.as_deref())
}

#[tauri::command]
pub fn mio_browser_session_detect_browsers() -> Vec<DetectedBrowser> {
    if crate::gui_isolation::compiled_isolation() {
        return Vec::new();
    }
    detect_installed_browsers()
}

#[tauri::command]
pub async fn mio_browser_session_import_cookies(
    app: AppHandle,
    state: State<'_, BrowserSessionState>,
    args: BrowserSessionImportArgs,
) -> Result<serde_json::Value, String> {
    crate::gui_isolation::reject_browser_cookie_access()?;
    let Some(partition) = state.profile_partition(&args.profile_id) else {
        return Ok(serde_json::json!({
            "ok": false,
            "reason": "Session profile not found.",
            "reasonCode": "profileNotFound"
        }));
    };
    let Some(path) = app
        .dialog()
        .file()
        .set_title("Import Cookies")
        .add_filter("Cookie Files", &["json"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file()
    else {
        return Ok(serde_json::json!({ "ok": false, "reason": "canceled" }));
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    let mut result = import_cookies_from_file(&app, &partition, &path).await?;
    if result.get("ok").and_then(serde_json::Value::as_bool) == Some(true) {
        let _ = state.update_source(
            &args.profile_id,
            BrowserSessionProfileSource {
                browser_family: "manual".to_owned(),
                profile_name: None,
                imported_at: now_ms(),
            },
        );
        if let Some(object) = result.as_object_mut() {
            object.insert(
                "profileId".to_owned(),
                serde_json::Value::String(args.profile_id),
            );
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn mio_browser_session_import_from_browser(
    app: AppHandle,
    state: State<'_, BrowserSessionState>,
    args: BrowserSessionImportFromBrowserArgs,
) -> Result<serde_json::Value, String> {
    crate::gui_isolation::reject_browser_cookie_access()?;
    let Some(partition) = state.profile_partition(&args.profile_id) else {
        return Ok(serde_json::json!({
            "ok": false,
            "reason": "Session profile not found.",
            "reasonCode": "profileNotFound"
        }));
    };
    let browser = detect_installed_browsers()
        .into_iter()
        .find(|browser| browser.family == args.browser_family);
    let Some(browser) = browser else {
        return Ok(serde_json::json!({
            "ok": false,
            "reason": "Browser not found on this system.",
            "reasonCode": "browserNotFound"
        }));
    };
    if let Some(profile) = args.browser_profile.as_deref() {
        if !browser
            .profiles
            .iter()
            .any(|candidate| candidate.directory == profile)
        {
            return Ok(serde_json::json!({
                "ok": false,
                "reason": format!("No cookies database found for profile \"{profile}\"."),
                "reasonCode": "browserProfileDatabaseMissing",
                "reasonParams": { "profile": profile }
            }));
        }
    }
    let mut result =
        import_cookies_from_browser(&app, &partition, &browser, args.browser_profile.as_deref())
            .await?;
    if result.get("ok").and_then(serde_json::Value::as_bool) == Some(true) {
        let _ = state.update_source(
            &args.profile_id,
            BrowserSessionProfileSource {
                browser_family: browser.family,
                profile_name: args.browser_profile,
                imported_at: now_ms(),
            },
        );
        if let Some(object) = result.as_object_mut() {
            object.insert(
                "profileId".to_owned(),
                serde_json::Value::String(args.profile_id),
            );
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn mio_browser_session_clear_default_cookies(app: AppHandle) -> Result<bool, String> {
    crate::gui_isolation::reject_browser_cookie_access()?;
    clear_default_cookies(&app, DEFAULT_PARTITION).await
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{BrowserSessionState, DEFAULT_PARTITION};
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temporary_metadata_path() -> std::path::PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        std::env::temp_dir().join(format!("mio-tauri-browser-session-{suffix}.json"))
    }

    #[test]
    fn creates_and_reloads_isolated_profiles() {
        let path = temporary_metadata_path();
        let state = BrowserSessionState::new(Some(path.clone()));
        let profile = state
            .create("isolated".to_owned(), "Work".to_owned())
            .expect("profile should be created");
        assert_eq!(
            state.resolve_partition(Some(&profile.id)),
            profile.partition
        );

        let reloaded = BrowserSessionState::new(Some(path.clone()));
        assert_eq!(reloaded.list().len(), 2);
        assert_eq!(reloaded.list()[1], profile);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn upgrades_legacy_profiles_and_reuses_the_managed_workspace_profile() {
        let path = temporary_metadata_path();
        fs::write(&path, br#"{"profiles":[{"id":"work","scope":"isolated","partition":"persist:mio-browser-session-work","source":null,"label":"Work"}]}"#).unwrap();
        let state = BrowserSessionState::new(Some(path.clone()));
        assert_eq!(state.default_profile_id(), None);
        state.set_default_profile(Some("work")).unwrap().unwrap();
        let owner = super::ManagedProfileOwner::Worktree {
            id: "repo::path".to_owned(),
        };
        let managed = state
            .create_profile(
                "isolated".to_owned(),
                "Workspace".to_owned(),
                Some(owner.clone()),
            )
            .unwrap();
        let reloaded = BrowserSessionState::new(Some(path.clone()));
        assert_eq!(reloaded.default_profile_id().as_deref(), Some("work"));
        assert_eq!(
            reloaded
                .create_profile("isolated".to_owned(), "Renamed".to_owned(), Some(owner))
                .unwrap()
                .id,
            managed.id
        );
        assert_eq!(reloaded.list().len(), 3);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn persists_default_profile_and_clears_it_when_deleted() {
        let path = temporary_metadata_path();
        let state = BrowserSessionState::new(Some(path.clone()));
        let profile = state
            .create("isolated".to_owned(), "Work".to_owned())
            .expect("profile should be created");
        assert_eq!(
            state.set_default_profile(Some(&profile.id)).unwrap(),
            Some(profile.clone())
        );
        assert!(state
            .set_default_profile(Some("missing"))
            .unwrap()
            .is_none());
        assert_eq!(state.default_profile_id(), Some(profile.id.clone()));

        let reloaded = BrowserSessionState::new(Some(path.clone()));
        assert_eq!(reloaded.default_profile_id(), Some(profile.id.clone()));
        assert!(reloaded
            .set_default_profile(Some("default"))
            .unwrap()
            .is_some());
        assert_eq!(
            BrowserSessionState::new(Some(path.clone())).default_profile_id(),
            None
        );
        reloaded
            .set_default_profile(Some(&profile.id))
            .unwrap()
            .unwrap();
        assert!(reloaded.delete(&profile.id));
        assert_eq!(reloaded.default_profile_id(), None);

        let cleared = BrowserSessionState::new(Some(path.clone()));
        assert_eq!(cleared.default_profile_id(), None);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn rejects_invalid_scopes_and_cannot_delete_default() {
        let state = BrowserSessionState::new(None);
        assert!(state
            .create("default".to_owned(), "Nope".to_owned())
            .is_none());
        assert!(!state.delete("default"));
        assert_eq!(state.resolve_partition(Some("missing")), DEFAULT_PARTITION);
    }
}
