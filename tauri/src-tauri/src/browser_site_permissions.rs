//! Persistent per-profile site permission decisions for embedded Tauri browser pages.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

const PERMISSIONS_FILE_NAME: &str = "browser-site-permissions.json";
const MAX_PROFILES: usize = 128;
const MAX_ORIGINS_PER_PROFILE: usize = 512;

const KNOWN_SITE_PERMISSIONS: &[&str] = &[
    "camera",
    "microphone",
    "location",
    "notifications",
    "clipboard",
    "midi",
    "window-management",
    "idle-detection",
    "local-network",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSitePermissionEntry {
    pub origin: String,
    pub decisions: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct PersistedSitePermissions {
    #[serde(default)]
    profiles: BTreeMap<String, BTreeMap<String, BTreeMap<String, String>>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSitePermissionsListArgs {
    pub profile_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSitePermissionsSetArgs {
    pub profile_id: String,
    pub origin: String,
    pub permission: String,
    pub decision: Option<String>,
}

#[derive(Debug)]
pub struct BrowserSitePermissionsState {
    file_path: Option<PathBuf>,
    state: Mutex<PersistedSitePermissions>,
}

impl BrowserSitePermissionsState {
    pub fn from_app(app: &AppHandle) -> Self {
        let file_path = app
            .path()
            .app_data_dir()
            .ok()
            .map(|dir| dir.join(PERMISSIONS_FILE_NAME));
        Self::new(file_path)
    }

    pub fn new(file_path: Option<PathBuf>) -> Self {
        let loaded = file_path
            .as_deref()
            .and_then(|path| fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice::<PersistedSitePermissions>(&bytes).ok())
            .unwrap_or_default();
        Self {
            file_path,
            state: Mutex::new(loaded),
        }
    }

    pub fn list(&self, profile_id: &str) -> Vec<BrowserSitePermissionEntry> {
        let profile = normalize_profile_id(profile_id);
        let guard = self.state.lock().unwrap_or_else(|err| err.into_inner());
        let Some(origins) = guard.profiles.get(&profile) else {
            return Vec::new();
        };
        origins
            .iter()
            .filter(|(_, decisions)| !decisions.is_empty())
            .map(|(origin, decisions)| BrowserSitePermissionEntry {
                origin: origin.clone(),
                decisions: decisions.clone(),
            })
            .collect()
    }

    pub fn lookup(&self, profile_id: &str, origin: &str, permission: &str) -> Option<String> {
        let profile = normalize_profile_id(profile_id);
        let normalized_origin = normalize_origin(origin)?;
        let normalized_perm = normalize_permission_key(permission)?;
        let guard = self.state.lock().unwrap_or_else(|err| err.into_inner());
        guard
            .profiles
            .get(&profile)?
            .get(&normalized_origin)?
            .get(&normalized_perm)
            .cloned()
    }

    pub fn set(
        &self,
        profile_id: &str,
        origin: &str,
        permission: &str,
        decision: Option<&str>,
    ) -> Result<Vec<BrowserSitePermissionEntry>, String> {
        let profile = normalize_profile_id(profile_id);
        let normalized_origin =
            normalize_origin(origin).ok_or_else(|| "invalid site permission origin".to_string())?;
        let normalized_perm = normalize_permission_key(permission)
            .ok_or_else(|| "invalid site permission key".to_string())?;
        let is_external_app = normalized_perm.starts_with("external-app:");
        let normalized_decision = match decision {
            None => None,
            Some("allow") => Some("allow".to_string()),
            Some("block") if !is_external_app => Some("block".to_string()),
            Some(_) => return Err("invalid site permission decision".to_string()),
        };

        let mut guard = self.state.lock().unwrap_or_else(|err| err.into_inner());
        let mut next = guard.clone();
        if !next.profiles.contains_key(&profile) && next.profiles.len() >= MAX_PROFILES {
            return Err("too many browser permission profiles".to_string());
        }
        let origins = next.profiles.entry(profile.clone()).or_default();
        if let Some(decision_value) = normalized_decision {
            if !origins.contains_key(&normalized_origin) && origins.len() >= MAX_ORIGINS_PER_PROFILE
            {
                return Err("too many site permission entries".to_string());
            }
            origins
                .entry(normalized_origin)
                .or_default()
                .insert(normalized_perm, decision_value);
        } else if let Some(decisions) = origins.get_mut(&normalized_origin) {
            decisions.remove(&normalized_perm);
            if decisions.is_empty() {
                origins.remove(&normalized_origin);
            }
        }
        if origins.is_empty() {
            next.profiles.remove(&profile);
        }

        if let Some(path) = self.file_path.as_ref() {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let tmp = path.with_extension("json.tmp");
            let bytes = serde_json::to_vec_pretty(&next).map_err(|error| error.to_string())?;
            fs::write(&tmp, bytes).map_err(|error| error.to_string())?;
            fs::rename(&tmp, path).map_err(|error| error.to_string())?;
        }
        *guard = next;
        let entries = guard
            .profiles
            .get(&profile)
            .map(|origins| {
                origins
                    .iter()
                    .filter(|(_, decisions)| !decisions.is_empty())
                    .map(|(origin, decisions)| BrowserSitePermissionEntry {
                        origin: origin.clone(),
                        decisions: decisions.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(entries)
    }
}

fn normalize_profile_id(profile_id: &str) -> String {
    let trimmed = profile_id.trim();
    if trimmed.is_empty() {
        "default".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn normalize_origin(origin: &str) -> Option<String> {
    let trimmed = origin.trim();
    if trimmed == "file://" {
        return Some("file://".to_string());
    }
    let parsed = url::Url::parse(trimmed).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    Some(parsed.origin().ascii_serialization())
}

pub fn normalize_permission_key(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if KNOWN_SITE_PERMISSIONS.contains(&trimmed) {
        return Some(trimmed.to_string());
    }
    if let Some(scheme) = trimmed.strip_prefix("external-app:") {
        let valid_scheme = !scheme.is_empty()
            && scheme.len() <= 64
            && scheme
                .bytes()
                .next()
                .is_some_and(|first| first.is_ascii_lowercase())
            && scheme.bytes().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'+' | b'.' | b'-')
            });
        if valid_scheme {
            return Some(trimmed.to_string());
        }
        return None;
    }
    // Map WebView / WRY permission debug names to the shared permission vocabulary.
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("camera") {
        return Some("camera".to_string());
    }
    if lower.contains("microphone") || lower.contains("audio") {
        return Some("microphone".to_string());
    }
    if lower.contains("geolocation") || lower.contains("location") {
        return Some("location".to_string());
    }
    if lower.contains("notification") {
        return Some("notifications".to_string());
    }
    if lower.contains("clipboard") {
        return Some("clipboard".to_string());
    }
    if lower.contains("midi") {
        return Some("midi".to_string());
    }
    if lower.contains("windowmanagement") || lower.contains("window-management") {
        return Some("window-management".to_string());
    }
    if lower.contains("idle") {
        return Some("idle-detection".to_string());
    }
    if lower.contains("localnetwork") || lower.contains("local-network") {
        return Some("local-network".to_string());
    }
    None
}

#[tauri::command]
pub fn mio_browser_site_permissions_list(
    state: State<BrowserSitePermissionsState>,
    args: BrowserSitePermissionsListArgs,
) -> Vec<BrowserSitePermissionEntry> {
    state.list(&args.profile_id)
}

#[tauri::command]
pub fn mio_browser_site_permissions_set(
    state: State<BrowserSitePermissionsState>,
    args: BrowserSitePermissionsSetArgs,
) -> Result<Vec<BrowserSitePermissionEntry>, String> {
    state.set(
        &args.profile_id,
        &args.origin,
        &args.permission,
        args.decision.as_deref(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_sets_and_clears_site_permissions_by_profile() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join(PERMISSIONS_FILE_NAME);
        let state = BrowserSitePermissionsState::new(Some(path.clone()));

        let entries = state
            .set(
                "default",
                "https://meet.example.com/room/123",
                "camera",
                Some("allow"),
            )
            .expect("set allow");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].origin, "https://meet.example.com");
        assert_eq!(
            entries[0].decisions.get("camera").map(String::as_str),
            Some("allow")
        );

        let reloaded = BrowserSitePermissionsState::new(Some(path));
        assert_eq!(
            reloaded.lookup("default", "https://meet.example.com/other", "Camera"),
            Some("allow".to_string())
        );

        let after_clear = reloaded
            .set("default", "https://meet.example.com", "camera", None)
            .expect("clear decision");
        assert!(after_clear.is_empty());
        assert_eq!(
            reloaded.lookup("default", "https://meet.example.com", "camera"),
            None
        );
    }

    #[test]
    fn rejects_blocking_external_app_schemes_and_normalizes_keys() {
        let state = BrowserSitePermissionsState::new(None);
        assert!(state
            .set("default", "https://example.com", "external-app:slack", Some("block"))
            .is_err());
        let allowed = state
            .set("default", "https://example.com", "external-app:slack", Some("allow"))
            .expect("external app allow");
        assert_eq!(
            allowed[0].decisions.get("external-app:slack").map(String::as_str),
            Some("allow")
        );
        assert_eq!(
            normalize_permission_key("Geolocation"),
            Some("location".to_string())
        );
    }
}
