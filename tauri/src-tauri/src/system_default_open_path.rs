use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tauri::AppHandle;

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const LINUX_OPEN_SETTLE_BOUND: Duration = Duration::from_millis(1_500);

#[derive(Debug, PartialEq, Eq)]
struct Launcher {
    program: String,
    args: Vec<String>,
}

async fn validate_target(target: &str) -> Result<(), String> {
    if target.is_empty() || target.contains('\0') {
        return Err("The path is invalid.".to_string());
    }
    if !Path::new(target).is_absolute() {
        return Err("The path must be absolute.".to_string());
    }
    tokio::fs::metadata(target)
        .await
        .map_err(|_| "The path does not exist.".to_string())?;
    Ok(())
}

pub async fn open_path(app: &AppHandle, target: &str) -> Result<(), String> {
    if crate::gui_isolation::compiled_isolation() {
        return Err("gui_isolation_external_open_disabled".to_string());
    }
    validate_target(target).await?;
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        open_launchers(linux_launchers(target), LINUX_OPEN_SETTLE_BOUND).await
    }
    #[cfg(not(target_os = "linux"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_path(target, None::<&str>)
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub async fn mio_open_path(app: AppHandle, path: String) -> Result<(), String> {
    open_path(&app, &path).await
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn linux_launchers(target: &str) -> Vec<Launcher> {
    vec![
        Launcher {
            program: "xdg-open".to_string(),
            args: vec![target.to_string()],
        },
        Launcher {
            program: "gio".to_string(),
            args: vec!["open".to_string(), target.to_string()],
        },
        Launcher {
            program: "gnome-open".to_string(),
            args: vec![target.to_string()],
        },
        Launcher {
            program: "kde-open".to_string(),
            args: vec!["--".to_string(), target.to_string()],
        },
    ]
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
async fn open_launchers(launchers: Vec<Launcher>, settle_bound: Duration) -> Result<(), String> {
    let mut last_error = None;
    for launcher in launchers {
        match spawn_launcher(&launcher) {
            Ok(child) => return observe_launcher(child, settle_bound).await,
            Err(error) => last_error = Some(error.to_string()),
        }
    }
    Err(last_error.unwrap_or_else(|| "No system application launcher is available.".to_string()))
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn spawn_launcher(launcher: &Launcher) -> std::io::Result<tokio::process::Child> {
    let mut command = tokio::process::Command::new(&launcher.program);
    command
        .args(&launcher.args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        command.creation_flags(0x0800_0000);
    }
    command.spawn()
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
async fn observe_launcher(
    mut child: tokio::process::Child,
    settle_bound: Duration,
) -> Result<(), String> {
    match tokio::time::timeout(settle_bound, child.wait()).await {
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(Ok(status)) => Err(format!(
            "The system default application could not open this path ({status})."
        )),
        Ok(Err(error)) => Err(error.to_string()),
        Err(_) => {
            // Why: a slow opener may be opening the application itself; do not
            // kill it, but keep waiting so the child cannot become a zombie.
            tokio::spawn(async move {
                let _ = child.wait().await;
            });
            Err(
                "The system opener did not confirm the file was opened. It may still open."
                    .to_string(),
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    fn fake_launcher(script: &str) -> Launcher {
        Launcher {
            program: "cmd.exe".to_string(),
            args: vec!["/C".to_string(), script.to_string()],
        }
    }

    #[cfg(unix)]
    fn fake_launcher(script: &str) -> Launcher {
        Launcher {
            program: "sh".to_string(),
            args: vec!["-c".to_string(), script.to_string()],
        }
    }

    #[test]
    fn builds_default_launchers_without_shell_quoting() {
        let target = "/tmp/review file's;name.ndjson";
        let launchers = linux_launchers(target);

        assert_eq!(
            launchers[0],
            Launcher {
                program: "xdg-open".to_string(),
                args: vec![target.to_string()],
            }
        );
        assert_eq!(
            launchers[1],
            Launcher {
                program: "gio".to_string(),
                args: vec!["open".to_string(), target.to_string()],
            }
        );
        assert_eq!(
            launchers[3],
            Launcher {
                program: "kde-open".to_string(),
                args: vec!["--".to_string(), target.to_string()],
            }
        );
    }

    #[tokio::test]
    async fn validates_absolute_existing_targets() {
        let executable = std::env::current_exe().expect("test executable path");
        assert_eq!(
            validate_target(executable.to_str().expect("utf-8 path")).await,
            Ok(())
        );
    }

    #[tokio::test]
    async fn rejects_relative_and_nul_targets() {
        assert_eq!(
            validate_target("review.ndjson").await,
            Err("The path must be absolute.".to_string())
        );
        assert_eq!(
            validate_target("review\0.ndjson").await,
            Err("The path is invalid.".to_string())
        );
    }

    #[tokio::test]
    async fn reports_fake_launcher_success() {
        assert_eq!(
            open_launchers(vec![fake_launcher("exit 0")], Duration::from_millis(500)).await,
            Ok(())
        );
    }

    #[tokio::test]
    async fn reports_fake_launcher_nonzero_exit() {
        let error = open_launchers(vec![fake_launcher("exit 7")], Duration::from_millis(500))
            .await
            .expect_err("non-zero open must fail");
        assert!(error.contains('7'), "unexpected error: {error}");
    }

    #[tokio::test]
    async fn tries_the_next_launcher_after_a_spawn_failure() {
        let missing = Launcher {
            program: "mio-fake-launcher-does-not-exist".to_string(),
            args: Vec::new(),
        };
        assert_eq!(
            open_launchers(
                vec![missing, fake_launcher("exit 0")],
                Duration::from_millis(500)
            )
            .await,
            Ok(())
        );
    }
}
