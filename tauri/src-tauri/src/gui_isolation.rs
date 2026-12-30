use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Config, Manager};

pub const GUI_ISOLATION_IDENTIFIER: &str = "com.arookieofc.mio.gui-test";
const PRODUCTION_IDENTIFIER: &str = "com.arookieofc.mio";
const MODE_ENV: &str = "MIO_GUI_ISOLATION_MODE";
const ROOT_ENV: &str = "MIO_GUI_ISOLATION_ROOT";
const IDENTIFIER_ENV: &str = "MIO_GUI_ISOLATION_IDENTIFIER";
const PREFLIGHT_ENV: &str = "MIO_GUI_ISOLATION_PREFLIGHT";
const PROTECTED_ROOTS_ENV: &str = "MIO_GUI_PROTECTED_ROOTS";
const BUILD_IDENTITY_ENV: &str = "MIO_GUI_ISOLATION_BUILD_IDENTITY";
const TAURI_APP_DATA_ROOT_ENV: &str = "MIO_GUI_TAURI_APP_DATA_ROOT";
const TAURI_APP_LOCAL_DATA_ROOT_ENV: &str = "MIO_GUI_TAURI_APP_LOCAL_DATA_ROOT";
const WEBVIEW2_USER_DATA_FOLDER_ENV: &str = "WEBVIEW2_USER_DATA_FOLDER";
const GUI_ISOLATION_BUILD_IDENTITY: &str = "gui-isolation";
const PRODUCTION_BUILD_IDENTITY: &str = "production";

pub fn compiled_isolation() -> bool {
    cfg!(feature = "gui-isolation")
}

fn reject_browser_cookie_access_for(compiled: bool) -> Result<(), String> {
    if compiled {
        return Err("gui_isolation_browser_cookie_access_disabled".to_string());
    }
    Ok(())
}

pub fn reject_browser_cookie_access() -> Result<(), String> {
    reject_browser_cookie_access_for(compiled_isolation())
}

pub fn requested() -> bool {
    env::var(MODE_ENV).as_deref() == Ok("1")
}

fn has_isolation_environment() -> bool {
    [
        MODE_ENV,
        ROOT_ENV,
        IDENTIFIER_ENV,
        "MIO_GUI_CREDENTIAL_ROOT",
        PREFLIGHT_ENV,
        PROTECTED_ROOTS_ENV,
        BUILD_IDENTITY_ENV,
        TAURI_APP_DATA_ROOT_ENV,
        TAURI_APP_LOCAL_DATA_ROOT_ENV,
    ]
    .iter()
    .any(|name| env::var_os(name).is_some())
}

fn validate_mode_contract(compiled: bool, mode: Option<&str>, has_isolation_fields: bool) -> Result<(), String> {
    if !compiled {
        if has_isolation_fields || mode.is_some() {
            return Err("gui_isolation_requested_by_production_binary".to_string());
        }
        return Ok(());
    }
    if mode != Some("1") {
        return Err("gui_isolation_compiled_build_requires_mode".to_string());
    }
    Ok(())
}

fn validate_build_identity(compiled: bool, identity: Option<&str>) -> Result<(), String> {
    let expected = if compiled {
        GUI_ISOLATION_BUILD_IDENTITY
    } else {
        PRODUCTION_BUILD_IDENTITY
    };
    match identity {
        Some(value) if value == expected => Ok(()),
        Some(_) => Err("gui_isolation_build_identity_mismatch".to_string()),
        None if compiled => Err("gui_isolation_build_identity_missing".to_string()),
        None => Ok(()),
    }
}

fn required_absolute(name: &str) -> Result<PathBuf, String> {
    let value = env::var_os(name).ok_or_else(|| format!("gui_isolation_missing:{name}"))?;
    let path = PathBuf::from(value);
    if !path.is_absolute() {
        return Err(format!("gui_isolation_not_absolute:{name}"));
    }
    Ok(path)
}

fn canonical(path: &Path, name: &str) -> Result<PathBuf, String> {
    fs::canonicalize(path).map_err(|error| format!("gui_isolation_unresolvable:{name}:{error}"))
}

fn canonical_or_resolved(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn compare_key(path: &Path) -> String {
    let value = path.to_string_lossy().replace('\\', "/");
    if cfg!(windows) {
        value.to_ascii_lowercase()
    } else {
        value
    }
}

fn is_same_or_inside(path: &Path, root: &Path) -> bool {
    let path = compare_key(path);
    let root = compare_key(root).trim_end_matches('/').to_owned();
    path == root || path.strip_prefix(&format!("{root}/")).is_some()
}

fn assert_no_link_components(path: &Path) -> Result<(), String> {
    let mut current = path.to_path_buf();
    let mut components = Vec::new();
    loop {
        components.push(current.clone());
        let parent = current
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| current.clone());
        if parent == current {
            break;
        }
        current = parent;
    }
    for component in components.into_iter().rev() {
        if let Ok(metadata) = fs::symlink_metadata(&component) {
            if metadata.file_type().is_symlink() {
                return Err(format!("gui_isolation_linked_path:{}", component.display()));
            }
        }
    }
    Ok(())
}

fn protected_roots() -> Result<Vec<PathBuf>, String> {
    let value = env::var(PROTECTED_ROOTS_ENV)
        .map_err(|_| "gui_isolation_protected_root_missing".to_string())?;
    value
        .split(';')
        .map(|raw| {
            let path = PathBuf::from(raw);
            if !path.is_absolute() {
                return Err("gui_isolation_protected_root_not_absolute".to_string());
            }
            Ok(path)
        })
        .collect()
}

fn assert_no_overlap(path: &Path, protected: &[PathBuf]) -> Result<(), String> {
    let canonical_path = canonical_or_resolved(path);
    for protected_root in protected {
        let canonical_protected = canonical_or_resolved(protected_root);
        if is_same_or_inside(&canonical_path, &canonical_protected)
            || is_same_or_inside(&canonical_protected, &canonical_path)
        {
            return Err(format!(
                "gui_isolation_overlaps_protected_root:{}",
                protected_root.display()
            ));
        }
    }
    Ok(())
}

fn validate_roots() -> Result<(PathBuf, PathBuf, PathBuf), String> {
    if env::var(PREFLIGHT_ENV).as_deref() != Ok("1") {
        return Err("gui_isolation_preflight_missing".to_string());
    }
    if env::var(IDENTIFIER_ENV).as_deref() != Ok(GUI_ISOLATION_IDENTIFIER) {
        return Err("gui_isolation_identifier_missing_or_invalid".to_string());
    }

    let root = required_absolute(ROOT_ENV)?;
    let user_data = required_absolute("MIO_USER_DATA")?;
    let user_data_path = required_absolute("MIO_USER_DATA_PATH")?;
    let runtime_profile = required_absolute("MIO_TAURI_RUNTIME_PROFILE")?;
    let credentials = required_absolute("MIO_GUI_CREDENTIAL_ROOT")?;
    let app_data_base = required_absolute("APPDATA")?;
    let local_app_data_base = required_absolute("LOCALAPPDATA")?;
    let home = required_absolute("HOME")?;
    let user_profile = required_absolute("USERPROFILE")?;
    let tauri_app_data_root = required_absolute(TAURI_APP_DATA_ROOT_ENV)?;
    let tauri_app_local_data_root = required_absolute(TAURI_APP_LOCAL_DATA_ROOT_ENV)?;
    let paths = [
        (&root, ROOT_ENV),
        (&user_data, "MIO_USER_DATA"),
        (&user_data_path, "MIO_USER_DATA_PATH"),
        (&runtime_profile, "MIO_TAURI_RUNTIME_PROFILE"),
        (&credentials, "MIO_GUI_CREDENTIAL_ROOT"),
        (&app_data_base, "APPDATA"),
        (&local_app_data_base, "LOCALAPPDATA"),
        (&home, "HOME"),
        (&user_profile, "USERPROFILE"),
    ];
    if paths.iter().any(|(path, _)| !path.is_dir()) {
        return Err("gui_isolation_root_missing".to_string());
    }

    assert_no_link_components(&root)?;
    let canonical_root = canonical(&root, ROOT_ENV)?;
    let protected = protected_roots()?;
    assert_no_overlap(&canonical_root, &protected)?;
    for (path, name, child) in [
        (&user_data, "MIO_USER_DATA", "miod"),
        (&user_data_path, "MIO_USER_DATA_PATH", "miod"),
        (&runtime_profile, "MIO_TAURI_RUNTIME_PROFILE", "runtime-profile"),
        (&credentials, "MIO_GUI_CREDENTIAL_ROOT", "credentials"),
        (&app_data_base, "APPDATA", "app-data"),
        (&local_app_data_base, "LOCALAPPDATA", "local-app-data"),
        (&home, "HOME", "home"),
        (&user_profile, "USERPROFILE", "home"),
    ] {
        assert_no_link_components(path)?;
        let canonical_path = canonical(path, name)?;
        let expected = canonical_root.join(child);
        if !is_same_or_inside(&canonical_path, &canonical_root)
            || compare_key(&canonical_path) != compare_key(&expected)
        {
            return Err(format!("gui_isolation_path_mismatch:{name}"));
        }
        assert_no_overlap(&canonical_path, &protected)?;
    }
    for (path, name, expected) in [
        (
            &tauri_app_data_root,
            TAURI_APP_DATA_ROOT_ENV,
            app_data_base.join(GUI_ISOLATION_IDENTIFIER),
        ),
        (
            &tauri_app_local_data_root,
            TAURI_APP_LOCAL_DATA_ROOT_ENV,
            local_app_data_base.join(GUI_ISOLATION_IDENTIFIER),
        ),
    ] {
        if compare_key(&canonical_or_resolved(path)) != compare_key(&canonical_or_resolved(&expected)) {
            return Err(format!("gui_isolation_path_mismatch:{name}"));
        }
        assert_no_link_components(path)?;
    }
    Ok((root, app_data_base, local_app_data_base))
}

fn validate_fresh_native_roots(
    config: &Config,
    app_data_base: &Path,
    local_app_data_base: &Path,
) -> Result<(), String> {
    if config.identifier != PRODUCTION_IDENTIFIER && config.identifier != GUI_ISOLATION_IDENTIFIER {
        return Err(format!(
            "gui_isolation_config_identifier_mismatch:{}",
            config.identifier
        ));
    }
    for (path, name) in [
        (app_data_base.join(GUI_ISOLATION_IDENTIFIER), "app-data"),
        (
            local_app_data_base.join(GUI_ISOLATION_IDENTIFIER),
            "app-local-data",
        ),
    ] {
        if path.exists() {
            return Err(format!("gui_isolation_native_root_already_exists:{name}"));
        }
        assert_no_link_components(&path)?;
    }
    for (path, name) in [
        (&app_data_base, "app-data-base"),
        (&local_app_data_base, "local-app-data-base"),
    ] {
        if fs::read_dir(path)
            .map_err(|error| format!("gui_isolation_root_unreadable:{name}:{error}"))?
            .next()
            .is_some()
        {
            return Err(format!("gui_isolation_root_not_fresh:{name}"));
        }
    }
    Ok(())
}

pub fn expected_webview_data_dir(local_app_data_base: &Path) -> PathBuf {
    local_app_data_base.join(GUI_ISOLATION_IDENTIFIER)
}

fn prepare_webview_environment(local_app_data_base: &Path) -> Result<(), String> {
    if !cfg!(windows) {
        return Ok(());
    }
    let expected = expected_webview_data_dir(local_app_data_base);
    if let Some(existing) = env::var_os(WEBVIEW2_USER_DATA_FOLDER_ENV) {
        if compare_key(Path::new(&existing)) != compare_key(&expected) {
            return Err("gui_isolation_webview_root_inherited_or_mismatched".to_string());
        }
    } else {
        env::set_var(WEBVIEW2_USER_DATA_FOLDER_ENV, &expected);
    }
    Ok(())
}

pub fn prepare_config(config: &mut Config) -> Result<(), String> {
    validate_build_identity(
        compiled_isolation(),
        env::var(BUILD_IDENTITY_ENV).ok().as_deref(),
    )?;
    validate_mode_contract(
        compiled_isolation(),
        env::var(MODE_ENV).ok().as_deref(),
        has_isolation_environment(),
    )?;
    if !compiled_isolation() {
        if config.identifier == GUI_ISOLATION_IDENTIFIER {
            return Err("gui_isolation_test_identifier_requires_feature".to_string());
        }
        return Ok(());
    }

    let (_, app_data_base, local_app_data_base) = validate_roots()?;
    validate_fresh_native_roots(config, &app_data_base, &local_app_data_base)?;
    prepare_webview_environment(&local_app_data_base)?;
    config.identifier = GUI_ISOLATION_IDENTIFIER.to_string();
    Ok(())
}

pub fn validate_app(app: &AppHandle) -> Result<(), String> {
    if !compiled_isolation() {
        return Ok(());
    }
    if !requested() {
        return Err("gui_isolation_runtime_mode_missing".to_string());
    }
    if app.config().identifier != GUI_ISOLATION_IDENTIFIER {
        return Err("gui_isolation_app_identifier_mismatch".to_string());
    }
    let (_, app_data_base, local_app_data_base) = validate_roots()?;
    let expected_app_data = app_data_base.join(GUI_ISOLATION_IDENTIFIER);
    let expected_local_data = local_app_data_base.join(GUI_ISOLATION_IDENTIFIER);
    let actual_app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("gui_isolation_app_data_unavailable:{error}"))?;
    let actual_local_data = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("gui_isolation_app_local_data_unavailable:{error}"))?;
    if compare_key(&actual_app_data) != compare_key(&expected_app_data) {
        return Err("gui_isolation_app_data_root_mismatch".to_string());
    }
    if compare_key(&actual_local_data) != compare_key(&expected_local_data) {
        return Err("gui_isolation_app_local_data_root_mismatch".to_string());
    }
    assert_no_link_components(&actual_app_data)?;
    assert_no_link_components(&actual_local_data)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        expected_webview_data_dir, reject_browser_cookie_access_for, validate_build_identity,
        validate_mode_contract, GUI_ISOLATION_IDENTIFIER,
    };
    use std::path::Path;

    #[test]
    fn compiled_isolation_rejects_missing_or_invalid_mode() {
        assert!(validate_mode_contract(true, None, true).is_err());
        assert!(validate_mode_contract(true, Some("0"), true).is_err());
        assert!(validate_mode_contract(true, Some("typo"), true).is_err());
    }

    #[test]
    fn production_default_accepts_no_isolation_environment() {
        assert!(validate_mode_contract(false, None, false).is_ok());
    }

    #[test]
    fn production_build_rejects_isolation_environment_instead_of_falling_back() {
        assert!(validate_mode_contract(false, Some("1"), true).is_err());
        assert!(validate_mode_contract(false, Some("typo"), true).is_err());
    }

    #[test]
    fn build_identity_is_compile_time_bound_and_fail_closed() {
        assert!(validate_build_identity(true, Some("gui-isolation")).is_ok());
        assert!(validate_build_identity(true, None).is_err());
        assert!(validate_build_identity(true, Some("production")).is_err());
        assert!(validate_build_identity(false, None).is_ok());
        assert!(validate_build_identity(false, Some("gui-isolation")).is_err());
    }

    #[test]
    fn webview_root_is_derived_from_the_isolated_local_app_data_base() {
        assert_eq!(
            expected_webview_data_dir(Path::new("C:/isolated/local-app-data")),
            Path::new("C:/isolated/local-app-data").join(GUI_ISOLATION_IDENTIFIER)
        );
    }

    #[test]
    fn browser_cookie_access_is_blocked_only_in_the_isolated_build() {
        assert_eq!(
            reject_browser_cookie_access_for(true),
            Err("gui_isolation_browser_cookie_access_disabled".to_string())
        );
        assert_eq!(reject_browser_cookie_access_for(false), Ok(()));
    }
}
