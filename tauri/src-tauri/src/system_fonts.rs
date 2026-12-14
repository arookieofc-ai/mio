//! Cached system font suggestions for Settings, using GDI on Windows and AppKit on macOS.

use tokio::sync::OnceCell;

static CACHED_FONTS: OnceCell<Vec<String>> = OnceCell::const_new();

fn fallback_fonts() -> Vec<String> {
    [
        "Cascadia Mono",
        "Consolas",
        "Lucida Console",
        "JetBrains Mono",
        "Fira Code",
    ]
    .iter()
    .map(|name| name.to_string())
    .collect()
}

fn unique_sorted(values: Vec<String>) -> Vec<String> {
    let mut cleaned: Vec<String> = values
        .into_iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty() && !value.starts_with('.'))
        .collect();
    cleaned.sort();
    cleaned.dedup();
    cleaned
}

#[cfg(target_os = "macos")]
const MAC_APPKIT_FONT_LIST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

#[cfg(target_os = "macos")]
const MAC_APPKIT_FONT_FAMILIES_SCRIPT: &str = "ObjC.import(\"AppKit\"); JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))";

#[cfg(any(target_os = "macos", test))]
fn parse_font_families_output(output: &str) -> Vec<String> {
    serde_json::from_str(output).unwrap_or_default()
}

#[cfg(windows)]
fn enumerate_windows_fonts() -> Vec<String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::LPARAM;
    use windows_sys::Win32::Graphics::Gdi::{
        EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, TEXTMETRICW,
    };

    unsafe extern "system" fn push_family(
        font: *const LOGFONTW,
        _metrics: *const TEXTMETRICW,
        _kind: u32,
        lparam: LPARAM,
    ) -> i32 {
        if font.is_null() || lparam == 0 {
            return 1;
        }
        let face = (*font).lfFaceName;
        let len = face
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(face.len());
        let name = OsString::from_wide(&face[..len])
            .to_string_lossy()
            .into_owned();
        // Why: GDI reports one row per style, so dedupe at the callback and
        // keep the final sort stable and cheap.
        let out = &mut *(lparam as *mut Vec<String>);
        if !out.contains(&name) {
            out.push(name);
        }
        1
    }

    let mut names: Vec<String> = Vec::new();
    unsafe {
        let dc = GetDC(std::ptr::null_mut());
        if dc.is_null() {
            return Vec::new();
        }
        let mut probe: LOGFONTW = std::mem::zeroed();
        probe.lfCharSet = DEFAULT_CHARSET as u8;
        EnumFontFamiliesExW(
            dc,
            &probe,
            Some(push_family),
            &mut names as *mut Vec<String> as LPARAM,
            0,
        );
        ReleaseDC(std::ptr::null_mut(), dc);
    }
    names
}

#[cfg(target_os = "macos")]
async fn enumerate_system_fonts() -> Vec<String> {
    use std::process::Stdio;
    use tokio::process::Command;

    let mut command = Command::new("/usr/bin/osascript");
    command
        .args(["-l", "JavaScript", "-e", MAC_APPKIT_FONT_FAMILIES_SCRIPT])
        .stdin(Stdio::null())
        .kill_on_drop(true);
    match tokio::time::timeout(MAC_APPKIT_FONT_LIST_TIMEOUT, command.output()).await {
        Ok(Ok(output)) if output.status.success() => {
            parse_font_families_output(&String::from_utf8_lossy(&output.stdout))
        }
        _ => Vec::new(),
    }
}

#[cfg(windows)]
async fn enumerate_system_fonts() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(enumerate_windows_fonts)
        .await
        .unwrap_or_default()
}

#[cfg(not(any(windows, target_os = "macos")))]
async fn enumerate_system_fonts() -> Vec<String> {
    Vec::new()
}

#[tauri::command]
pub(crate) async fn mio_list_system_fonts() -> Vec<String> {
    CACHED_FONTS
        .get_or_init(|| async {
            let fonts = unique_sorted(enumerate_system_fonts().await);
            if fonts.is_empty() {
                fallback_fonts()
            } else {
                fonts
            }
        })
        .await
        .clone()
}

#[cfg(test)]
mod tests {
    use super::{fallback_fonts, parse_font_families_output, unique_sorted};

    #[test]
    fn drops_blank_and_leading_dot_names_then_sorts_unique() {
        let fonts = unique_sorted(vec![
            "Consolas".to_string(),
            "  ".to_string(),
            ".Keyboard".to_string(),
            "Arial".to_string(),
            "Consolas".to_string(),
        ]);
        assert_eq!(fonts, vec!["Arial".to_string(), "Consolas".to_string()]);
    }

    #[test]
    fn parses_only_an_all_string_family_array() {
        assert_eq!(
            parse_font_families_output(r#"["Helvetica Neue","Arial"]"#),
            vec!["Helvetica Neue".to_string(), "Arial".to_string()]
        );
        assert!(parse_font_families_output(r#"["Arial",42]"#).is_empty());
        assert!(parse_font_families_output(r#"{"family":"Arial"}"#).is_empty());
        assert!(parse_font_families_output("not json").is_empty());
    }

    #[test]
    fn fallback_covers_the_expected_windows_families() {
        let fonts = fallback_fonts();
        assert!(fonts.contains(&"Consolas".to_string()));
        assert!(fonts.contains(&"Cascadia Mono".to_string()));
        assert!(!fonts.is_empty());
    }
}
