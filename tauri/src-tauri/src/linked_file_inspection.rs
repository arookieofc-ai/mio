use serde::Serialize;
use std::fs;
use std::path::PathBuf;

const HEAD_BYTES: usize = 4096;
const MAX_SYMLINK_HOPS: usize = 32;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkedFileFactsDto {
    pub names: Vec<String>,
    pub is_file: bool,
    pub is_directory: bool,
    pub mode: u32,
    pub head_base64: String,
    pub windows_path_ext: Option<String>,
}

fn file_mode(metadata: &fs::Metadata) -> u32 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode()
    }
    #[cfg(not(unix))]
    {
        let _ = metadata;
        0
    }
}

fn symlink_chain(path_value: &str) -> Result<Vec<String>, String> {
    let mut names = vec![path_value.to_string()];
    let mut current = PathBuf::from(path_value);
    for _ in 0..MAX_SYMLINK_HOPS {
        let metadata = fs::symlink_metadata(&current).map_err(|error| error.to_string())?;
        if !metadata.file_type().is_symlink() {
            return Ok(names);
        }
        let target = fs::read_link(&current).map_err(|error| error.to_string())?;
        current = if target.is_absolute() {
            target
        } else {
            current
                .parent()
                .map(|parent| parent.join(&target))
                .unwrap_or(target)
        };
        names.push(current.to_string_lossy().into_owned());
    }
    Err("The link has too many symlink hops.".to_string())
}

fn read_head(path: &std::path::Path) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
    let mut head = vec![0u8; HEAD_BYTES];
    let read = file.read(&mut head).map_err(|error| error.to_string())?;
    head.truncate(read);
    Ok(head)
}

fn inspect_linked_file(path_value: &str) -> Result<LinkedFileFactsDto, String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    let mut names = symlink_chain(path_value)?;
    // Some Windows volumes refuse canonicalize; the walked chain still names the target.
    let resolved = fs::canonicalize(path_value)
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_else(|_| {
            names
                .last()
                .cloned()
                .unwrap_or_else(|| path_value.to_string())
        });
    names.push(resolved.clone());
    let metadata = fs::metadata(&resolved).map_err(|error| error.to_string())?;
    let head = if metadata.is_file() {
        read_head(std::path::Path::new(&resolved))?
    } else {
        Vec::new()
    };
    Ok(LinkedFileFactsDto {
        names,
        is_file: metadata.is_file(),
        is_directory: metadata.is_dir(),
        mode: file_mode(&metadata),
        head_base64: BASE64.encode(head),
        windows_path_ext: std::env::var("PATHEXT").ok(),
    })
}

#[tauri::command]
pub async fn mio_inspect_linked_file(path: String) -> Result<LinkedFileFactsDto, String> {
    tokio::task::spawn_blocking(move || inspect_linked_file(&path))
        .await
        .map_err(|error| format!("linked file inspection failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn follows_relative_symlink_hops_and_reads_the_target_head() {
        use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
        use std::os::unix::fs::symlink;
        let root = std::env::temp_dir().join(format!("mio-link-inspect-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("target.txt"), b"hello").unwrap();
        symlink("../target.txt", root.join("sub/link.txt")).unwrap();

        let facts = inspect_linked_file(root.join("sub/link.txt").to_str().unwrap()).unwrap();

        assert!(facts.is_file);
        assert!(!facts.is_directory);
        assert!(facts.names.len() >= 3);
        assert!(facts
            .names
            .iter()
            .any(|name| name.ends_with("sub/link.txt")));
        assert!(facts.names.iter().any(|name| name.ends_with("target.txt")));
        assert_eq!(
            BASE64.decode(&facts.head_base64).unwrap(),
            b"hello".to_vec()
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn missing_files_fail_closed() {
        let missing = std::env::temp_dir().join("mio-link-inspect-missing-file");
        assert!(inspect_linked_file(missing.to_str().unwrap()).is_err());
    }
}
