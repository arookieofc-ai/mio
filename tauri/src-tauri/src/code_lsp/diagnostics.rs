use super::{
    CodeDiagnostic, LspDiagnosticsEvent, RunningServer, EVENT_LSP_DIAGNOSTICS, QUERY_TIMEOUT,
};
use crate::code_lsp_convert::parse_diagnostics_params;
use crate::code_lsp_uri::normalize_path_key;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Default)]
struct FileReports {
    version: i32,
    providers: BTreeMap<String, (u64, Vec<CodeDiagnostic>)>,
}

#[derive(Default)]
pub(super) struct Reports(Mutex<HashMap<String, FileReports>>);

impl Reports {
    pub fn begin(&self, key: String, version: i32) {
        self.0.lock().unwrap().insert(
            key,
            FileReports {
                version,
                ..Default::default()
            },
        );
    }

    pub fn close(&self, key: &str) {
        self.0.lock().unwrap().remove(key);
    }

    pub fn bind(&self, key: &str, version: i32, name: &str, generation: u64) {
        if let Some(file) = self.0.lock().unwrap().get_mut(key) {
            if file.version == version {
                file.providers
                    .insert(name.to_owned(), (generation, Vec::new()));
            }
        }
    }

    fn update(&self, name: &str, generation: u64, params: &Value) -> Option<LspDiagnosticsEvent> {
        let (file_path, items) = parse_diagnostics_params(params)?;
        let file_key = normalize_path_key(&file_path);
        let mut files = self.0.lock().unwrap();
        let file = files.get_mut(&file_key)?;
        let (owner, current) = file.providers.get_mut(name)?;
        if *owner != generation
            || params["version"]
                .as_i64()
                .is_some_and(|v| v != i64::from(file.version))
        {
            return None;
        }
        *current = items;
        let mut seen = HashSet::new();
        let diagnostics = file
            .providers
            .values()
            .flat_map(|(_, items)| items)
            .filter(|item| seen.insert(*item))
            .cloned()
            .collect();
        Some(LspDiagnosticsEvent {
            file_path,
            file_key,
            diagnostics,
        })
    }
}

#[derive(Default)]
struct PullQueue {
    running: bool,
    pending: BTreeMap<String, i32>,
}

pub(super) struct Diagnostics {
    app: AppHandle,
    reports: Arc<Reports>,
    name: String,
    generation: u64,
    provider: Option<Value>,
    pulls: Mutex<PullQueue>,
}

impl Diagnostics {
    pub fn new(app: AppHandle, reports: Arc<Reports>, name: String, init: &Value) -> Self {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let provider = &init["capabilities"]["diagnosticProvider"];
        Self {
            app,
            reports,
            name,
            generation: NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
            provider: (provider.is_object() || provider == true).then(|| provider.clone()),
            pulls: Mutex::default(),
        }
    }

    pub fn bind(&self, key: &str, version: i32) {
        self.reports.bind(key, version, &self.name, self.generation);
    }

    pub fn push(&self, params: &Value) {
        if self.provider.is_none() {
            self.publish(params);
        }
    }

    fn publish(&self, params: &Value) {
        if let Some(event) = self.reports.update(&self.name, self.generation, params) {
            let _ = self.app.emit(EVENT_LSP_DIAGNOSTICS, event);
        }
    }
}

impl RunningServer {
    pub(super) fn queue_diagnostics(
        self: &Arc<Self>,
        docs: impl IntoIterator<Item = (String, i32)>,
    ) {
        if self.diagnostics.provider.is_none() {
            return;
        }
        let mut queue = self.diagnostics.pulls.lock().unwrap();
        for (uri, version) in docs {
            queue
                .pending
                .entry(uri)
                .and_modify(|pending| *pending = (*pending).max(version))
                .or_insert(version);
        }
        if queue.running || queue.pending.is_empty() {
            return;
        }
        queue.running = true;
        let server = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let (uri, version) = {
                    let mut queue = server.diagnostics.pulls.lock().unwrap();
                    let Some(next) = queue.pending.pop_first() else {
                        queue.running = false;
                        return;
                    };
                    next
                };
                if server.opened_uris.lock().await.get(&uri) != Some(&version) {
                    continue;
                }
                let mut params = json!({"textDocument": {"uri": uri}});
                if let Some(id) = server
                    .diagnostics
                    .provider
                    .as_ref()
                    .and_then(|p| p["identifier"].as_str())
                {
                    params["identifier"] = json!(id);
                }
                let request =
                    server
                        .peer
                        .request::<_, Value>("textDocument/diagnostic", params, None);
                if let Ok(Ok(report)) = tokio::time::timeout(QUERY_TIMEOUT, request).await {
                    if let Some(items) = report["items"].as_array() {
                        server.diagnostics.publish(&json!({
                            "uri": uri, "version": version, "diagnostics": items
                        }));
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::code_lsp_uri::path_to_uri_string;

    #[test]
    fn only_combines_current_generations_and_versions() {
        let path = std::env::temp_dir().join("mio-lsp.py");
        let uri = path_to_uri_string(&path);
        let key = normalize_path_key(&path.to_string_lossy());
        let reports = Reports::default();
        let report = |version, message: &str| {
            json!({
                "uri": uri, "version": version, "diagnostics": [{
                    "message": message,
                    "range": {"start": {"line": 0, "character": 0}, "end": {"line": 0, "character": 1}}
                }]
            })
        };
        reports.begin(key.clone(), 2);
        reports.bind(&key, 2, "ty", 4);
        reports.bind(&key, 2, "ruff", 5);
        assert!(reports.update("ty", 4, &report(1, "stale")).is_none());
        assert!(reports.update("ty", 3, &report(2, "old server")).is_none());
        reports.update("ty", 4, &report(2, "type")).unwrap();
        let event = reports.update("ruff", 5, &report(2, "lint")).unwrap();
        assert_eq!(event.diagnostics.len(), 2);
        reports.close(&key);
        assert!(reports.update("ty", 4, &report(2, "closed")).is_none());
    }
}
