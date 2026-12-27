//! Native LSP lifecycle, document sync, requests, and workspace edit application.
//!
//! Coordinates crossing the IPC boundary with Mio's renderer are 1-based
//! (`line`, `column` in UTF-16 code units) to match CodeMirror `doc.line(n)`.
//! LSP wire JSON uses 0-based coordinates, converted at this boundary.

mod diagnostics;
pub(crate) mod resources;
use crate::code_lsp_convert::{
    parse_completion_response, parse_document_symbols_response, parse_hover_response,
    parse_locations_response, parse_prepare_rename_response, parse_signature_help_response,
    parse_workspace_edit_response, CodeCompletionItem, CodeDiagnostic, CodeDocumentSymbol,
    CodeFileEdits, CodeHover, CodeNavigationResult, CodePrepareRename, CodeSignatureHelp,
    CodeTextEdit, CodeWorkspaceEdit,
};
use crate::code_lsp_servers::{
    build_spawn_env_with_tools, canonical_language_id, collect_server_statuses,
    detect_project_root, install_server, resolve_server_binary, select_server_for_language,
    spec_by_id, LspServerSpec, LspServerStatusDto,
};
use crate::code_lsp_uri::{normalize_path_key, path_to_uri_string};
use crate::code_nav_fallback::{
    extract_identifier_at, fallback_definition, fallback_document_symbols, fallback_references,
};
use diagnostics::{Diagnostics, Reports};
use ide_jsonrpc::{codes, Handler, Peer};
use resources::ServiceMode;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;

pub const EVENT_LSP_DIAGNOSTICS: &str = "lsp:diagnostics";
pub const EVENT_LSP_STATUS: &str = "lsp:status";

const INIT_TIMEOUT: Duration = Duration::from_secs(20);
const QUERY_TIMEOUT: Duration = Duration::from_secs(6);
const COMPLETION_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspDiagnosticsEvent {
    pub file_path: String,
    pub file_key: String,
    pub diagnostics: Vec<CodeDiagnostic>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspStatusEvent {
    pub server_id: String,
    pub root_path: String,
    pub status: String,
    pub message: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct ServerKey {
    server_id: String,
    root_key: String,
}

struct RunningServer {
    server_id: String,
    peer: Peer,
    opened_uris: Mutex<HashMap<String, i32>>,
    diagnostics: Diagnostics,
    startup_ms: u64,
    activity: std::sync::Mutex<(Instant, ServiceMode)>,
    root: PathBuf,
}

#[derive(Clone)]
struct OpenDocRecord {
    file_path: PathBuf,
    uri: String,
    language_id: String,
    server_id: Option<String>,
    workspace_root: Option<PathBuf>,
    version: i32,
    mode: ServiceMode,
    text: String,
}

struct LspRpcHandler {
    server: Arc<OnceLock<Weak<RunningServer>>>,
    root_uri: String,
    root_name: String,
}

impl Handler for LspRpcHandler {
    fn on_notification(&self, method: &str, params: Value) {
        if method == "textDocument/publishDiagnostics" {
            if let Some(server) = self.server.get().and_then(Weak::upgrade) {
                server.diagnostics.push(&params);
            }
        }
    }

    fn on_request(&self, method: &str, params: Value) -> Result<Value, (i64, String)> {
        match method {
            "workspace/diagnostic/refresh" => {
                if let Some(server) = self.server.get().and_then(Weak::upgrade) {
                    tauri::async_runtime::spawn(async move {
                        let docs = server.opened_uris.lock().await.clone();
                        server.queue_diagnostics(docs);
                    });
                }
                Ok(Value::Null)
            }
            "workspace/configuration" => {
                let count = params
                    .get("items")
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(1);
                Ok(Value::Array(vec![json!({}); count]))
            }
            "workspace/workspaceFolders" => Ok(json!([{
                "uri": self.root_uri,
                "name": self.root_name,
            }])),
            "client/registerCapability"
            | "client/unregisterCapability"
            | "window/workDoneProgress/create" => Ok(Value::Null),
            "workspace/applyEdit" => Ok(json!({ "applied": false })),
            _ => Err((
                codes::METHOD_NOT_FOUND,
                format!("Unhandled method {method}"),
            )),
        }
    }
}

type ServerSlot = Arc<Mutex<Option<Arc<RunningServer>>>>;
type Servers = Arc<Mutex<HashMap<ServerKey, ServerSlot>>>;

pub struct CodeLspState {
    app: AppHandle,
    server_locks: Servers,
    open_docs: Mutex<HashMap<String, OpenDocRecord>>,
    reports: Arc<Reports>,
    next_version: AtomicI32,
}

impl CodeLspState {
    pub fn new(app: AppHandle) -> Self {
        let server_locks = Servers::default();
        resources::watch(Arc::downgrade(&server_locks), app.clone());
        Self {
            app,
            server_locks,
            open_docs: Mutex::new(HashMap::new()),
            reports: Arc::default(),
            next_version: AtomicI32::new(1),
        }
    }

    fn emit_status(
        &self,
        server_id: &str,
        root_path: &Path,
        status: &str,
        message: Option<String>,
    ) {
        let _ = self.app.emit(
            EVENT_LSP_STATUS,
            LspStatusEvent {
                server_id: server_id.to_string(),
                root_path: root_path.to_string_lossy().into_owned(),
                status: status.to_string(),
                message,
            },
        );
    }

    async fn get_server_slot(&self, key: ServerKey) -> ServerSlot {
        let mut map = self.server_locks.lock().await;
        map.entry(key)
            .or_insert_with(|| Arc::new(Mutex::new(None)))
            .clone()
    }

    async fn running_server_ids(&self) -> HashSet<String> {
        let slots: Vec<(String, ServerSlot)> = {
            let map = self.server_locks.lock().await;
            map.iter()
                .map(|(k, slot)| (k.server_id.clone(), slot.clone()))
                .collect()
        };
        let mut ids = HashSet::new();
        for (id, slot) in slots {
            if let Ok(guard) = slot.try_lock() {
                if let Some(srv) = guard.as_ref() {
                    if !srv.peer.is_closed() {
                        ids.insert(id);
                    }
                }
            }
        }
        ids
    }

    async fn ensure_server_for_doc(
        &self,
        file_path: &Path,
        workspace_root: Option<&Path>,
        language_id: &str,
        text: Option<&str>,
        preferred_id: Option<&str>,
    ) -> Option<Arc<RunningServer>> {
        let binary = select_server_for_language(language_id, workspace_root, preferred_id)?;
        self.ensure_provider(file_path, workspace_root, language_id, text, binary, None)
            .await
    }

    async fn ensure_provider(
        &self,
        file_path: &Path,
        workspace_root: Option<&Path>,
        language_id: &str,
        text: Option<&str>,
        (spec, bin_path): (&LspServerSpec, PathBuf),
        sync_version: Option<i32>,
    ) -> Option<Arc<RunningServer>> {
        let ticket =
            sync_version.unwrap_or_else(|| self.next_version.fetch_add(1, Ordering::Relaxed));
        let project_root = detect_project_root(file_path, workspace_root, spec.root_markers);
        let root_key = normalize_path_key(&project_root.to_string_lossy());
        let key = ServerKey {
            server_id: spec.id.to_string(),
            root_key,
        };
        let slot = self.get_server_slot(key).await;
        let mut guard = slot.lock().await;

        let needs_start = match guard.as_ref() {
            Some(existing) => existing.peer.is_closed(),
            None => true,
        };

        if needs_start {
            let start = Instant::now();
            self.emit_status(spec.id, &project_root, "starting", None);
            let root_uri = path_to_uri_string(&project_root);
            let root_name = project_root
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("workspace")
                .to_string();
            let server = Arc::new(OnceLock::new());
            let handler = Arc::new(LspRpcHandler {
                server: server.clone(),
                root_uri: root_uri.clone(),
                root_name: root_name.clone(),
            });
            let args: Vec<String> = spec.args.iter().map(|s| (*s).to_string()).collect();
            let env = build_spawn_env_with_tools();
            let cmd_str = bin_path.to_string_lossy().into_owned();
            let spawned = Peer::spawn(
                &cmd_str,
                &args,
                &project_root,
                &env,
                handler,
                Box::new(|_line| {}),
            );
            let peer = match spawned {
                Ok(p) => p,
                Err(err) => {
                    self.emit_status(spec.id, &project_root, "error", Some(err.to_string()));
                    return None;
                }
            };

            let init_params = json!({
                "processId": std::process::id(),
                "rootUri": root_uri,
                "workspaceFolders": [{ "uri": path_to_uri_string(&project_root), "name": root_name }],
                "capabilities": {
                    "textDocument": {
                        "synchronization": {
                            "dynamicRegistration": false,
                            "didSave": true,
                            "willSave": false,
                            "willSaveWaitUntil": false
                        },
                        "hover": { "contentFormat": ["markdown", "plaintext"] },
                        "completion": {
                            "completionItem": {
                                "snippetSupport": false,
                                "documentationFormat": ["markdown", "plaintext"]
                            }
                        },
                        "signatureHelp": {
                            "signatureInformation": {
                                "documentationFormat": ["markdown", "plaintext"],
                                "parameterInformation": { "labelOffsetSupport": true }
                            }
                        },
                        "definition": { "linkSupport": true },
                        "declaration": { "linkSupport": true },
                        "typeDefinition": { "linkSupport": true },
                        "implementation": { "linkSupport": true },
                        "references": {},
                        "documentSymbol": { "hierarchicalDocumentSymbolSupport": true },
                        "rename": { "prepareSupport": true },
                        "diagnostic": { "dynamicRegistration": false, "relatedDocumentSupport": false },
                        "publishDiagnostics": { "relatedInformation": false, "versionSupport": true }
                    },
                    "workspace": {
                        "diagnostics": { "refreshSupport": true },
                        "workspaceFolders": true,
                        "configuration": true
                    }
                }
            });

            let init_res = tokio::time::timeout(
                INIT_TIMEOUT,
                peer.request::<Value, Value>("initialize", init_params, None),
            )
            .await;
            let init = match init_res {
                Ok(Ok(response)) => {
                    let _ = peer.notify("initialized", json!({}));
                    self.emit_status(spec.id, &project_root, "ready", None);
                    response
                }
                Ok(Err(err)) => {
                    peer.kill();
                    self.emit_status(spec.id, &project_root, "error", Some(err.to_string()));
                    return None;
                }
                Err(_) => {
                    peer.kill();
                    self.emit_status(
                        spec.id,
                        &project_root,
                        "error",
                        Some("Language server initialization timed out".to_string()),
                    );
                    return None;
                }
            };

            let srv = Arc::new(RunningServer {
                server_id: spec.id.to_string(),
                peer,
                opened_uris: Mutex::new(HashMap::new()),
                diagnostics: Diagnostics::new(
                    self.app.clone(),
                    self.reports.clone(),
                    spec.id.to_string(),
                    &init,
                ),
                startup_ms: start.elapsed().as_millis() as u64,
                root: project_root,
                activity: std::sync::Mutex::new((Instant::now(), ServiceMode::Light)),
            });
            let _ = server.set(Arc::downgrade(&srv));
            *guard = Some(srv.clone());
        }

        let srv = guard.clone()?;
        drop(guard);

        let file_key = normalize_path_key(&file_path.to_string_lossy());
        let uri = path_to_uri_string(file_path);
        let mut opened = srv.opened_uris.lock().await;
        let docs = self.open_docs.lock().await;
        let current = docs.get(&file_key);
        let previous = opened.get(&uri).copied();
        if (sync_version.is_some() && current.map(|rec| rec.version) != sync_version)
            || current.is_some_and(|doc| doc.version > ticket)
            || previous.is_some_and(|version| version > ticket)
        {
            return None;
        }
        let mode = current.map_or(ServiceMode::Light, |doc| doc.mode);
        *srv.activity.lock().unwrap() = (Instant::now(), mode);
        let content = text.or_else(|| current.map(|doc| doc.text.as_str()))?;
        let version = current
            .filter(|doc| doc.text == content && previous.is_none_or(|v| v <= doc.version))
            .map_or(ticket, |doc| doc.version);
        if let Some(version) = sync_version {
            srv.diagnostics.bind(&file_key, version);
        }
        opened.insert(uri.clone(), version);
        if previous.is_none() {
            let _ = srv.peer.notify(
                "textDocument/didOpen",
                json!({
                    "textDocument": {
                        "uri": uri, "languageId": language_id, "version": version, "text": content
                    }
                }),
            );
        } else if previous != Some(version) {
            let _ = srv.peer.notify(
                "textDocument/didChange",
                json!({
                    "textDocument": { "uri": uri, "version": version },
                    "contentChanges": [{ "text": content }]
                }),
            );
        }
        drop(docs);
        drop(opened);
        Some(srv)
    }

    async fn synchronize(&self, mut doc: OpenDocRecord, saving: bool) {
        let key = normalize_path_key(&doc.file_path.to_string_lossy());
        {
            let mut docs = self.open_docs.lock().await;
            if saving && docs.get(&key).map(|current| current.version) != Some(doc.version) {
                return;
            }
            doc.version = self.next_version.fetch_add(1, Ordering::Relaxed);
            self.reports.begin(key.clone(), doc.version);
            docs.insert(key, doc.clone());
        }
        let root = doc.workspace_root.as_deref();
        let primary = select_server_for_language(&doc.language_id, root, doc.server_id.as_deref());
        let lint = spec_by_id("ruff")
            .filter(|_| doc.language_id == "python" && doc.server_id.as_deref() != Some("ruff"))
            .and_then(|spec| resolve_server_binary(spec, root).map(|(path, _)| (spec, path)));
        let sync = |provider| async {
            let Some(binary) = provider else { return };
            let Some(server) = self
                .ensure_provider(
                    &doc.file_path,
                    root,
                    &doc.language_id,
                    Some(&doc.text),
                    binary,
                    Some(doc.version),
                )
                .await
            else {
                return;
            };
            if saving {
                let _ = server.peer.notify(
                    "textDocument/didSave",
                    json!({
                        "textDocument": { "uri": doc.uri }, "text": doc.text
                    }),
                );
            }
            server.queue_diagnostics([(doc.uri.clone(), doc.version)]);
        };
        tokio::join!(sync(primary), sync(lint));
    }

    async fn resolve_doc_text(&self, file_path: &Path, provided: Option<String>) -> String {
        if let Some(text) = provided {
            return text;
        }
        let key = normalize_path_key(&file_path.to_string_lossy());
        if let Some(rec) = self.open_docs.lock().await.get(&key) {
            return rec.text.clone();
        }
        read_document_text(file_path)
    }
}

fn read_document_text(file_path: &Path) -> String {
    let mut text = std::fs::read_to_string(file_path).unwrap_or_default();
    if text.starts_with('\u{feff}') {
        text.remove(0);
    }
    text
}

async fn lsp_pos_request(
    server: &RunningServer,
    method: &str,
    file_path: &Path,
    line1: u32,
    col1: u32,
    timeout: Duration,
) -> Result<Value, String> {
    let uri = path_to_uri_string(file_path);
    let params = json!({
        "textDocument": { "uri": uri },
        "position": {
            "line": line1.saturating_sub(1),
            "character": col1.saturating_sub(1),
        }
    });
    tokio::time::timeout(
        timeout,
        server.peer.request::<Value, Value>(method, params, None),
    )
    .await
    .map_err(|_| format!("{method} timed out"))?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn mio_lsp_did_open(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    text: String,
    mode: Option<ServiceMode>,
) -> Result<(), String> {
    let path = PathBuf::from(file_path);
    let doc = OpenDocRecord {
        uri: path_to_uri_string(&path),
        language_id: canonical_language_id(&language, &path),
        server_id,
        file_path: path,
        workspace_root: workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from),
        version: 0,
        text,
        mode: mode.unwrap_or_default(),
    };
    state.synchronize(doc, false).await;
    Ok(())
}

#[tauri::command]
pub async fn mio_lsp_did_change(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    text: String,
    mode: Option<ServiceMode>,
) -> Result<(), String> {
    mio_lsp_did_open(
        state,
        file_path,
        workspace_root,
        language,
        server_id,
        text,
        mode,
    )
    .await
}

#[tauri::command]
pub async fn mio_lsp_did_save(
    state: State<'_, CodeLspState>,
    file_path: String,
    text: Option<String>,
) -> Result<(), String> {
    let key = normalize_path_key(&file_path);
    let current = state.open_docs.lock().await.get(&key).cloned();
    if let Some(mut doc) = current {
        if let Some(saved) = text {
            doc.text = saved;
        }
        state.synchronize(doc, true).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn mio_lsp_did_close(
    state: State<'_, CodeLspState>,
    file_path: String,
    mode: Option<ServiceMode>,
) -> Result<(), String> {
    let key = normalize_path_key(&file_path);
    let (removed, closed_before) = {
        let mut docs = state.open_docs.lock().await;
        state.reports.close(&key);
        (
            docs.remove(&key),
            state.next_version.load(Ordering::Relaxed),
        )
    };
    let Some(rec) = removed else {
        return Ok(());
    };
    let slots: Vec<ServerSlot> = {
        let map = state.server_locks.lock().await;
        map.values().cloned().collect()
    };
    for slot in slots {
        let srv_opt = { slot.lock().await.clone() };
        if let Some(srv) = srv_opt {
            let mut opened = srv.opened_uris.lock().await;
            if opened
                .get(&rec.uri)
                .is_some_and(|version| *version < closed_before)
                && !srv.peer.is_closed()
            {
                opened.remove(&rec.uri);
                if let Some(mode) = mode {
                    srv.activity.lock().unwrap().1 = mode;
                }
                let _ = srv.peer.notify(
                    "textDocument/didClose",
                    json!({ "textDocument": { "uri": rec.uri } }),
                );
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn mio_lsp_definition(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    kind: Option<String>,
    text: Option<String>,
) -> Result<CodeNavigationResult, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;
    let goto_kind = kind.unwrap_or_else(|| "definition".to_string());
    let method = match goto_kind.as_str() {
        "declaration" => "textDocument/declaration",
        "typeDefinition" => "textDocument/typeDefinition",
        "implementation" => "textDocument/implementation",
        _ => "textDocument/definition",
    };

    if let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    {
        if let Ok(val) = lsp_pos_request(&srv, method, &path, line, column, QUERY_TIMEOUT).await {
            let locs = parse_locations_response(val);
            if !locs.is_empty() {
                return Ok(CodeNavigationResult {
                    source: "lsp".to_string(),
                    server_id: Some(srv.server_id.clone()),
                    locations: locs,
                });
            }
        }
    }

    if goto_kind == "definition" || goto_kind == "declaration" {
        let fb = fallback_definition(&path, ws.as_deref(), &lang_id, &live_text, line, column);
        return Ok(CodeNavigationResult {
            source: "fallback".to_string(),
            server_id: None,
            locations: fb,
        });
    }

    Ok(CodeNavigationResult {
        source: "fallback".to_string(),
        server_id: None,
        locations: Vec::new(),
    })
}

#[tauri::command]
pub async fn mio_lsp_references(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    include_declaration: Option<bool>,
    text: Option<String>,
) -> Result<CodeNavigationResult, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;

    if let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    {
        let uri = path_to_uri_string(&path);
        let params = json!({
            "textDocument": { "uri": uri },
            "position": { "line": line.saturating_sub(1), "character": column.saturating_sub(1) },
            "context": { "includeDeclaration": include_declaration.unwrap_or(true) }
        });
        if let Ok(Ok(val)) = tokio::time::timeout(
            QUERY_TIMEOUT,
            srv.peer
                .request::<Value, Value>("textDocument/references", params, None),
        )
        .await
        {
            let locs = parse_locations_response(val);
            if !locs.is_empty() {
                return Ok(CodeNavigationResult {
                    source: "lsp".to_string(),
                    server_id: Some(srv.server_id.clone()),
                    locations: locs,
                });
            }
        }
    }

    let fb = fallback_references(&path, ws.as_deref(), &live_text, line, column);
    Ok(CodeNavigationResult {
        source: "fallback".to_string(),
        server_id: None,
        locations: fb,
    })
}

#[tauri::command]
pub async fn mio_lsp_hover(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    text: Option<String>,
) -> Result<Option<CodeHover>, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;

    let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    else {
        return Ok(None);
    };
    let val = match lsp_pos_request(
        &srv,
        "textDocument/hover",
        &path,
        line,
        column,
        Duration::from_secs(4),
    )
    .await
    {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    Ok(parse_hover_response(val))
}

#[tauri::command]
pub async fn mio_lsp_completion(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    trigger_character: Option<String>,
    text: Option<String>,
) -> Result<Vec<CodeCompletionItem>, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;

    let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    else {
        return Ok(Vec::new());
    };
    let uri = path_to_uri_string(&path);
    let context = if let Some(ch) = trigger_character.filter(|s| !s.is_empty()) {
        json!({ "triggerKind": 2, "triggerCharacter": ch })
    } else {
        json!({ "triggerKind": 1 })
    };
    let params = json!({
        "textDocument": { "uri": uri },
        "position": { "line": line.saturating_sub(1), "character": column.saturating_sub(1) },
        "context": context
    });
    let val = match tokio::time::timeout(
        COMPLETION_TIMEOUT,
        srv.peer
            .request::<Value, Value>("textDocument/completion", params, None),
    )
    .await
    {
        Ok(Ok(v)) => v,
        _ => return Ok(Vec::new()),
    };
    Ok(parse_completion_response(val))
}

#[tauri::command]
pub async fn mio_lsp_signature_help(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    text: Option<String>,
) -> Result<Option<CodeSignatureHelp>, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;

    let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    else {
        return Ok(None);
    };
    let val = match lsp_pos_request(
        &srv,
        "textDocument/signatureHelp",
        &path,
        line,
        column,
        COMPLETION_TIMEOUT,
    )
    .await
    {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    Ok(parse_signature_help_response(val))
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeOutlineResult {
    pub source: String,
    pub symbols: Vec<CodeDocumentSymbol>,
}

#[tauri::command]
pub async fn mio_lsp_document_symbols(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    text: Option<String>,
) -> Result<CodeOutlineResult, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;

    if let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    {
        let uri = path_to_uri_string(&path);
        if let Ok(Ok(val)) = tokio::time::timeout(
            Duration::from_secs(4),
            srv.peer.request::<Value, Value>(
                "textDocument/documentSymbol",
                json!({ "textDocument": { "uri": uri } }),
                None,
            ),
        )
        .await
        {
            let symbols = parse_document_symbols_response(val);
            if !symbols.is_empty() {
                return Ok(CodeOutlineResult {
                    source: "lsp".to_string(),
                    symbols,
                });
            }
        }
    }

    Ok(CodeOutlineResult {
        source: "fallback".to_string(),
        symbols: fallback_document_symbols(&live_text, &lang_id),
    })
}

#[tauri::command]
pub async fn mio_lsp_prepare_rename(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    text: Option<String>,
) -> Result<Option<CodePrepareRename>, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;
    let Some((word, start_col1, end_col1)) = extract_identifier_at(&live_text, line, column) else {
        return Ok(None);
    };

    if let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    {
        if let Ok(val) = lsp_pos_request(
            &srv,
            "textDocument/prepareRename",
            &path,
            line,
            column,
            Duration::from_secs(4),
        )
        .await
        {
            if let Some(prep) = parse_prepare_rename_response(val, &word) {
                return Ok(Some(prep));
            }
        }
        return Ok(Some(CodePrepareRename {
            can_rename: true,
            line,
            column: start_col1,
            end_line: line,
            end_column: end_col1,
            placeholder: word,
            lsp_available: true,
        }));
    }

    Ok(Some(CodePrepareRename {
        can_rename: true,
        line,
        column: start_col1,
        end_line: line,
        end_column: end_col1,
        placeholder: word,
        lsp_available: false,
    }))
}

#[tauri::command]
pub async fn mio_lsp_rename(
    state: State<'_, CodeLspState>,
    file_path: String,
    workspace_root: Option<String>,
    language: String,
    server_id: Option<String>,
    line: u32,
    column: u32,
    new_name: String,
    text: Option<String>,
) -> Result<Option<CodeWorkspaceEdit>, String> {
    let path = PathBuf::from(&file_path);
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let lang_id = canonical_language_id(&language, &path);
    let live_text = state.resolve_doc_text(&path, text).await;

    let Some(srv) = state
        .ensure_server_for_doc(
            &path,
            ws.as_deref(),
            &lang_id,
            Some(&live_text),
            server_id.as_deref(),
        )
        .await
    else {
        return Err("Language server is unavailable for workspace rename.".to_string());
    };
    let uri = path_to_uri_string(&path);
    let params = json!({
        "textDocument": { "uri": uri },
        "position": { "line": line.saturating_sub(1), "character": column.saturating_sub(1) },
        "newName": new_name
    });
    let val = tokio::time::timeout(
        QUERY_TIMEOUT,
        srv.peer
            .request::<Value, Value>("textDocument/rename", params, None),
    )
    .await
    .map_err(|_| "Rename request timed out".to_string())?
    .map_err(|e| e.to_string())?;
    Ok(parse_workspace_edit_response(val))
}

fn line_col_to_byte_offset(text: &str, line1: u32, col1: u32) -> usize {
    let target_line0 = line1.saturating_sub(1) as usize;
    let target_u16 = col1.saturating_sub(1) as usize;
    let mut current_line = 0usize;
    let mut line_start_byte = 0usize;
    for (idx, ch) in text.char_indices() {
        if current_line == target_line0 {
            line_start_byte = idx;
            break;
        }
        if ch == '\n' {
            current_line += 1;
            line_start_byte = idx + 1;
        }
    }
    if current_line < target_line0 {
        return text.len();
    }
    let slice = &text[line_start_byte..];
    let mut seen_u16 = 0usize;
    for (rel_byte, ch) in slice.char_indices() {
        if ch == '\n' || ch == '\r' || seen_u16 >= target_u16 {
            return line_start_byte + rel_byte;
        }
        seen_u16 += ch.len_utf16();
    }
    line_start_byte + slice.len()
}

pub fn apply_edits_to_string(source: &str, edits: &[CodeTextEdit]) -> String {
    let mut sorted = edits.to_vec();
    sorted.sort_by(|a, b| {
        b.start_line
            .cmp(&a.start_line)
            .then_with(|| b.start_column.cmp(&a.start_column))
    });
    let body = source.strip_prefix('\u{feff}');
    let mut result = body.unwrap_or(source).to_string();
    for edit in sorted {
        let start = line_col_to_byte_offset(&result, edit.start_line, edit.start_column);
        let end = line_col_to_byte_offset(&result, edit.end_line, edit.end_column).max(start);
        result.replace_range(start..end, &edit.new_text);
    }
    if body.is_some() && !result.is_empty() {
        result.insert(0, '\u{feff}');
    }
    result
}

#[tauri::command]
pub async fn mio_lsp_apply_workspace_edit(
    files: Vec<CodeFileEdits>,
) -> Result<Vec<String>, String> {
    let mut modified = Vec::new();
    for file in files {
        let path = PathBuf::from(&file.file_path);
        let content = tokio::fs::read_to_string(&path)
            .await
            .map_err(|e| format!("Failed to read '{}': {e}", file.file_path))?;
        let next = apply_edits_to_string(&content, &file.edits);
        if next != content {
            tokio::fs::write(&path, next)
                .await
                .map_err(|e| format!("Failed to write '{}': {e}", file.file_path))?;
            modified.push(file.file_path);
        }
    }
    Ok(modified)
}

#[tauri::command]
pub async fn mio_lsp_server_statuses(
    state: State<'_, CodeLspState>,
    workspace_root: Option<String>,
) -> Result<Vec<LspServerStatusDto>, String> {
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let usage = resources::usage(&state.server_locks, ws.as_deref()).await;
    let running_ids = usage.keys().cloned().collect();
    let mut statuses = collect_server_statuses(ws.as_deref(), &running_ids);
    for status in &mut statuses {
        status.usage = usage.get(&status.id).cloned().unwrap_or_default();
    }
    Ok(statuses)
}

#[tauri::command]
pub async fn mio_lsp_install_server(
    state: State<'_, CodeLspState>,
    server_id: String,
    workspace_root: Option<String>,
) -> Result<LspServerStatusDto, String> {
    let ws = workspace_root.filter(|s| !s.is_empty()).map(PathBuf::from);
    let mut status = install_server(&server_id, ws.as_deref()).await?;
    if state.running_server_ids().await.contains(&server_id) {
        status.status = "running".to_string();
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_multiple_edits_bottom_up_accurately() {
        let src = "\u{feff}const alpha = 1;\nreturn alpha + alpha;\n";
        let edited = apply_edits_to_string(
            src,
            &[
                CodeTextEdit {
                    start_line: 1,
                    start_column: 7,
                    end_line: 1,
                    end_column: 12,
                    new_text: "beta".to_string(),
                },
                CodeTextEdit {
                    start_line: 2,
                    start_column: 8,
                    end_line: 2,
                    end_column: 13,
                    new_text: "beta".to_string(),
                },
                CodeTextEdit {
                    start_line: 2,
                    start_column: 16,
                    end_line: 2,
                    end_column: 21,
                    new_text: "beta".to_string(),
                },
            ],
        );
        assert_eq!(edited, "\u{feff}const beta = 1;\nreturn beta + beta;\n");
    }
}
