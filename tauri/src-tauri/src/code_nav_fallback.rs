//! Fast zero-LSP navigation, references, and document outline fallback.
//!
//! Operates purely on the active editor buffer + workspace files via `ignore` and
//! `grep_searcher` so `Ctrl+B` / `Ctrl+Click` / `Shift+F12` / `Ctrl+F12` work
//! immediately even when no external language server is installed or running.

use crate::code_lsp_convert::{CodeDocumentSymbol, CodeLocation};
use crate::code_lsp_uri::normalize_path_key;
use grep_matcher::Matcher;
use grep_regex::RegexMatcherBuilder;
use grep_searcher::sinks::UTF8;
use grep_searcher::{BinaryDetection, SearcherBuilder};
use ignore::WalkBuilder;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_DECL_RESULTS: usize = 40;
const MAX_REF_RESULTS: usize = 160;
const MAX_FILES_TO_SCAN: usize = 2500;
const MAX_REEXPORT_STATEMENT_CHARS: usize = 4096;

const JS_EXTENSIONS: &[&str] = &[
    "ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "vue", "svelte",
];
const EXT_FAMILIES: &[&[&str]] = &[
    JS_EXTENSIONS,
    &["rs"],
    &["py", "pyi", "pyw"],
    &["go"],
    &["c", "h", "cc", "cpp", "cxx", "hpp", "hh", "hxx"],
    &["java", "kt", "kts", "scala", "groovy"],
    &["rb", "rake"],
];

fn is_ident_char(ch: char) -> bool {
    ch.is_alphanumeric() || ch == '_' || ch == '$'
}

fn is_keyword(ident: &str) -> bool {
    matches!(
        ident,
        "import"
            | "export"
            | "from"
            | "default"
            | "const"
            | "let"
            | "var"
            | "function"
            | "class"
            | "interface"
            | "type"
            | "enum"
            | "return"
            | "if"
            | "else"
            | "for"
            | "while"
            | "switch"
            | "case"
            | "break"
            | "continue"
            | "try"
            | "catch"
            | "finally"
            | "throw"
            | "new"
            | "await"
            | "async"
            | "true"
            | "false"
            | "null"
            | "undefined"
            | "this"
            | "super"
            | "fn"
            | "pub"
            | "mod"
            | "use"
            | "crate"
            | "struct"
            | "trait"
            | "impl"
            | "match"
            | "def"
            | "elif"
            | "pass"
            | "None"
            | "True"
            | "False"
            | "func"
            | "package"
            | "self"
            | "Self"
    )
}

pub fn extract_identifier_at(text: &str, line1: u32, col1: u32) -> Option<(String, u32, u32)> {
    let line_text = text.lines().nth(line1.saturating_sub(1) as usize)?;
    let target_utf16 = col1.saturating_sub(1) as usize;
    let chars: Vec<(usize, char, usize)> = {
        let mut v = Vec::new();
        let mut u16_pos = 0usize;
        for (byte_idx, ch) in line_text.char_indices() {
            v.push((byte_idx, ch, u16_pos));
            u16_pos += ch.len_utf16();
        }
        v
    };
    if chars.is_empty() {
        return None;
    }
    let mut idx = chars
        .iter()
        .position(|(_, _, u16p)| *u16p >= target_utf16)
        .unwrap_or(chars.len());
    if idx == chars.len() || !is_ident_char(chars[idx].1) {
        if idx > 0 && is_ident_char(chars[idx - 1].1) {
            idx -= 1;
        } else {
            return None;
        }
    }
    let mut start = idx;
    while start > 0 && is_ident_char(chars[start - 1].1) {
        start -= 1;
    }
    let mut end = idx + 1;
    while end < chars.len() && is_ident_char(chars[end].1) {
        end += 1;
    }
    let start_byte = chars[start].0;
    let end_byte = if end < chars.len() {
        chars[end].0
    } else {
        line_text.len()
    };
    let word = &line_text[start_byte..end_byte];
    if word.is_empty() || word.chars().next().is_some_and(|c| c.is_ascii_digit()) || is_keyword(word)
    {
        return None;
    }
    let start_col1 = (chars[start].2 + 1) as u32;
    let end_u16 = if end < chars.len() {
        chars[end].2
    } else {
        chars.last().map(|c| c.2 + c.1.len_utf16()).unwrap_or(0)
    };
    let end_col1 = (end_u16 + 1) as u32;
    Some((word.to_string(), start_col1, end_col1))
}

fn string_literal_at(line_text: &str, col1: u32) -> Option<String> {
    let target_utf16 = col1.saturating_sub(1) as usize;
    let mut u16_pos = 0usize;
    let mut active_quote: Option<(char, usize, usize)> = None;
    for (byte_idx, ch) in line_text.char_indices() {
        let ch_u16_end = u16_pos + ch.len_utf16();
        if let Some((q, start_byte, start_u16)) = active_quote {
            if ch == q {
                if target_utf16 >= start_u16 && target_utf16 <= ch_u16_end {
                    return Some(line_text[start_byte..byte_idx].to_string());
                }
                active_quote = None;
            }
        } else if ch == '\'' || ch == '"' || ch == '`' {
            active_quote = Some((ch, byte_idx + ch.len_utf8(), u16_pos));
        }
        u16_pos = ch_u16_end;
    }
    None
}

fn utf16_col1(line_text: &str, byte_offset: usize) -> u32 {
    let prefix = line_text.get(..byte_offset).unwrap_or(line_text);
    (prefix.encode_utf16().count() + 1) as u32
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn is_compatible_extension(from_ext: &str, target_ext: &str) -> bool {
    if from_ext.is_empty() || from_ext == target_ext {
        return true;
    }
    for family in EXT_FAMILIES {
        if family.contains(&from_ext) {
            return family.contains(&target_ext);
        }
    }
    false
}

fn lexical_clean_path(path: &Path) -> PathBuf {
    use std::path::Component;
    let mut stack: Vec<std::ffi::OsString> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if stack
                    .last()
                    .is_some_and(|s| s != ".." && !s.to_string_lossy().ends_with(':'))
                {
                    stack.pop();
                } else {
                    stack.push(comp.as_os_str().to_os_string());
                }
            }
            _ => stack.push(comp.as_os_str().to_os_string()),
        }
    }
    let mut out = PathBuf::new();
    for part in stack {
        out.push(part);
    }
    out
}

fn push_if_file(candidates: &mut Vec<PathBuf>, candidate: PathBuf) {
    if candidate.is_file() {
        let cleaned = lexical_clean_path(&candidate);
        if !candidates.contains(&cleaned) {
            candidates.push(cleaned);
        }
    }
}

const ECMASCRIPT_IMPORT_SUFFIXES: &[&str] = &[
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mts",
    ".cts",
    ".mjs",
    ".cjs",
    ".d.ts",
    "/index.ts",
    "/index.tsx",
    "/index.js",
    "/index.jsx",
    "/index.d.ts",
    "",
];
const PYTHON_IMPORT_SUFFIXES: &[&str] = &[".py", ".pyi", "/__init__.py", ""];

fn append_path_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(suffix);
    PathBuf::from(value)
}

fn is_python_path(path: &Path) -> bool {
    matches!(extension_of(path).as_str(), "py" | "pyi" | "pyw")
}

fn python_relative_base(from_file: &Path, spec: &str) -> Option<PathBuf> {
    let base_dir = from_file.parent()?;
    let dots = spec.bytes().take_while(|byte| *byte == b'.').count();
    if dots == 0 {
        return None;
    }
    let mut path = base_dir.to_path_buf();
    for _ in 1..dots {
        if !path.pop() {
            return None;
        }
    }
    for segment in spec[dots..]
        .split('.')
        .filter(|segment| !segment.is_empty())
    {
        path.push(segment);
    }
    Some(lexical_clean_path(&path))
}

fn within_workspace_root(candidates: Vec<PathBuf>, workspace_root: Option<&Path>) -> Vec<PathBuf> {
    let Some(root) = workspace_root else {
        return candidates;
    };
    if !root.is_absolute() {
        return candidates;
    }
    let root_key = normalize_path_key(&root.to_string_lossy());
    let root_prefix = format!("{}/", root_key.trim_end_matches('/'));
    candidates
        .into_iter()
        .filter(|candidate| {
            let key = normalize_path_key(&candidate.to_string_lossy());
            key == root_key || key.starts_with(&root_prefix)
        })
        .collect()
}

fn resolve_module_specifier_paths(
    from_file: &Path,
    workspace_root: Option<&Path>,
    spec: &str,
) -> Vec<PathBuf> {
    let python = is_python_path(from_file);
    let raw = if python {
        let Some(base) = python_relative_base(from_file, spec) else {
            return Vec::new();
        };
        base
    } else {
        if !spec.starts_with('.') {
            return Vec::new();
        }
        let Some(base_dir) = from_file.parent() else {
            return Vec::new();
        };
        lexical_clean_path(&base_dir.join(spec))
    };
    let mapped: &[&str] = match extension_of(&raw).as_str() {
        "mjs" => &["mts", "d.mts"],
        "cjs" => &["cts", "d.cts"],
        "js" => &["ts", "tsx", "d.ts"],
        "jsx" => &["tsx", "ts", "d.ts"],
        _ => &[],
    };
    let mut source_twins = Vec::new();
    let norm = raw.to_string_lossy().replace('\\', "/");
    if !python && norm.contains("/dist/") {
        let replaced = PathBuf::from(norm.replacen("/dist/", "/", 1));
        let extensions = if mapped.is_empty() {
            &["ts", "tsx", "mts", "cts"][..]
        } else {
            mapped
        };
        for ext in extensions {
            push_if_file(&mut source_twins, replaced.with_extension(ext));
        }
    }
    if !source_twins.is_empty() {
        return within_workspace_root(source_twins, workspace_root);
    }

    let mut candidates = Vec::new();
    if raw.extension().is_some() {
        push_if_file(&mut candidates, raw.clone());
        for mapped_ext in mapped {
            push_if_file(&mut candidates, raw.with_extension(mapped_ext));
        }
    }
    if mapped.is_empty() {
        let suffixes = if python {
            PYTHON_IMPORT_SUFFIXES
        } else {
            ECMASCRIPT_IMPORT_SUFFIXES
        };
        for suffix in suffixes {
            let candidate = if suffix.is_empty() {
                raw.clone()
            } else {
                append_path_suffix(&raw, suffix)
            };
            push_if_file(&mut candidates, candidate);
        }
    }
    within_workspace_root(candidates, workspace_root)
}

fn find_python_from_import_binding(text: &str, local_ident: &str) -> Option<(String, String)> {
    let mut lines = text.lines();
    while let Some(line) = lines.next() {
        let trimmed = line.trim_start();
        let Some(after_from) = trimmed.strip_prefix("from") else {
            continue;
        };
        if !after_from.starts_with(|ch: char| ch.is_whitespace()) {
            continue;
        }
        let after_from = after_from.trim_start();
        let dots = after_from.bytes().take_while(|byte| *byte == b'.').count();
        if dots == 0 {
            continue;
        }
        let module_end = after_from[dots..]
            .find(|ch: char| !(ch.is_alphanumeric() || ch == '_' || ch == '.'))
            .map(|index| index + dots)
            .unwrap_or(after_from.len());
        let spec = &after_from[..module_end];
        let after_spec = after_from[module_end..].trim_start();
        let Some(names_part) = after_spec.strip_prefix("import") else {
            continue;
        };
        if !names_part.is_empty()
            && !names_part.starts_with(|ch: char| ch.is_whitespace() || ch == '(')
        {
            continue;
        }
        let names = collect_python_import_names(names_part.trim_start(), &mut lines);
        if let Some(imported) = match_python_import_names(&names, local_ident) {
            return Some((spec.to_string(), imported));
        }
    }
    None
}

fn collect_python_import_names(first: &str, lines: &mut std::str::Lines<'_>) -> String {
    let mut names = String::new();
    let mut depth = 0i32;
    let mut chunk = first;
    loop {
        for ch in chunk.chars() {
            match ch {
                '#' => break,
                '(' => depth += 1,
                ')' => {
                    depth -= 1;
                    if depth <= 0 {
                        return names;
                    }
                }
                _ => names.push(ch),
            }
        }
        let mut continued = depth > 0;
        if !continued && chunk.trim_end().ends_with('\\') {
            let trimmed_len = names.trim_end().len();
            if names[..trimmed_len].ends_with('\\') {
                names.truncate(trimmed_len - 1);
                continued = true;
            }
        }
        if !continued {
            return names;
        }
        let Some(next) = lines.next() else {
            return names;
        };
        chunk = next;
    }
}

fn match_python_import_names(names: &str, local_ident: &str) -> Option<String> {
    for part in names.split(',') {
        let item = part.trim();
        if item.is_empty() {
            continue;
        }
        if item == "*" {
            return Some(String::new());
        }
        let mut tokens = item.split_whitespace();
        let original = tokens.next()?;
        match tokens.next() {
            Some("as") if tokens.next() == Some(local_ident) => return Some(original.to_string()),
            None if original == local_ident => return Some(original.to_string()),
            _ => {}
        }
    }
    None
}

// Preserve offsets so module names, UTF-16 columns and previews come from the original text.
fn mask_noncode(text: &str, python: bool) -> String {
    let bytes = text.as_bytes();
    let mut out = bytes.to_vec();
    let mut template = false;
    let mut interpolations = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        let ch = bytes[i];
        let next = bytes.get(i + 1).copied();
        if template {
            match (ch, next) {
                (b'\\', Some(_)) => i += 2,
                (b'$', Some(b'{')) => {
                    interpolations.push(0usize);
                    template = false;
                    i += 2;
                }
                (b'`', _) => {
                    template = false;
                    i += 1;
                }
                _ => i += 1,
            }
        } else if (python && ch == b'#') || (!python && ch == b'/' && next == Some(b'/')) {
            i += bytes[i..]
                .iter()
                .position(|&b| b == b'\n')
                .unwrap_or(bytes.len() - i);
        } else if !python && ch == b'/' && next == Some(b'*') {
            i += 2;
            while i < bytes.len() && !bytes[i..].starts_with(b"*/") {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
        } else if matches!(ch, b'\'' | b'"') {
            let triple = python && next == Some(ch) && bytes.get(i + 2) == Some(&ch);
            let width = if triple { 3 } else { 1 };
            i += width;
            while i < bytes.len() {
                if bytes[i] == b'\\' {
                    i = (i + 2).min(bytes.len());
                } else if bytes[i..].starts_with(&bytes[start..start + width]) {
                    i += width;
                    break;
                } else if !triple && bytes[i] == b'\n' {
                    break;
                } else {
                    i += 1;
                }
            }
        } else if !python && ch == b'`' {
            template = true;
            i += 1;
        } else {
            i += 1;
            if let Some(depth) = interpolations.last_mut() {
                match ch {
                    b'{' => *depth += 1,
                    b'}' if *depth == 0 => {
                        interpolations.pop();
                        template = true;
                    }
                    b'}' => *depth -= 1,
                    _ => {}
                }
            }
            if !template {
                continue;
            }
        }
        for byte in &mut out[start..i] {
            if !matches!(*byte, b'\n' | b'\r') {
                *byte = b' ';
            }
        }
        if !python && matches!(ch, b'\'' | b'"') && bytes[i - 1] == ch && i > start + 1 && !template
        {
            out[start] = ch;
            out[i - 1] = ch;
        }
    }
    String::from_utf8(out).unwrap_or_default()
}

fn js_clause_start(line: &str) -> Option<&str> {
    if let Some(after) = line.strip_prefix("import") {
        if after.starts_with(is_ident_char) {
            return None;
        }
        let after = after.trim_start();
        if after.starts_with(|ch: char| {
            ch.is_alphanumeric() || ch == '_' || ch == '$' || ch == '{' || ch == '*'
        }) {
            return Some(after);
        }
    }
    None
}

fn js_export_clause_start(line: &str) -> Option<&str> {
    let after = line.strip_prefix("export")?.trim_start();
    let after = after
        .strip_prefix("type")
        .map(|rest| rest.trim_start())
        .unwrap_or(after);
    (after.starts_with('{') || after.starts_with('*')).then_some(after)
}

// Find `from` inside one import/export clause, stopping at the statement boundary.
fn js_from_index(block: &str) -> Option<usize> {
    let bytes = block.as_bytes();
    let mut depth = 0i32;
    let mut i = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'{' | b'(' | b'[' => depth += 1,
            b'}' | b')' | b']' => depth = (depth - 1).max(0),
            b'\'' | b'"' => {
                let quote = bytes[i];
                i += 1;
                while i < bytes.len() {
                    if bytes[i] == b'\\' {
                        i += 2;
                    } else if bytes[i] == quote {
                        break;
                    } else {
                        i += 1;
                    }
                }
            }
            b';' if depth == 0 => return None,
            b'\n' if depth == 0 => {
                let before = block[..i].trim_end();
                let continues = before.ends_with(',')
                    || before.ends_with('{')
                    || before.ends_with('*')
                    || before.ends_with("import")
                    || before.ends_with("export")
                    || before.ends_with("type")
                    || before.ends_with("as");
                if !continues {
                    return None;
                }
            }
            b'f' if depth == 0
                && block[i..].starts_with("from")
                && block[..i]
                    .chars()
                    .next_back()
                    .is_none_or(|ch| !is_ident_char(ch))
                && block[i + 4..]
                    .chars()
                    .next()
                    .is_some_and(|ch| ch.is_whitespace() || ch == '\'' || ch == '"') =>
            {
                return Some(i);
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn find_js_import(source: &str, text: &str, local_ident: &str) -> Option<(String, String)> {
    let bytes = text.as_bytes();
    let mut pos = 0usize;
    while pos < bytes.len() {
        let rest = &text[pos..];
        let stmt_end_rel = rest.find([';', '\n']).unwrap_or(rest.len());
        let line_trim = rest[..stmt_end_rel].trim_start();
        let mut advanced = false;
        if js_clause_start(line_trim).is_some() {
            let mut block_limit = rest.len().min(800);
            while !rest.is_char_boundary(block_limit) {
                block_limit -= 1;
            }
            let block = &rest[..block_limit];
            if let Some(from_idx) = js_from_index(block) {
                let after_from = &block[from_idx + 4..];
                if let Some(q1) = after_from.find(['\'', '"']) {
                    let quote_char = after_from.as_bytes()[q1] as char;
                    let spec_start = q1 + 1;
                    if let Some(q2_rel) = after_from[spec_start..].find(quote_char) {
                        let offset = pos + from_idx + 4 + spec_start;
                        let spec = &source[offset..offset + q2_rel];
                        let clause = &block[..from_idx];
                        if let Some(exported) = match_js_import_clause(clause, local_ident) {
                            return Some((spec.to_string(), exported));
                        }
                        pos += from_idx + 4 + spec_start + q2_rel + 1;
                        advanced = true;
                    }
                }
            }
        }
        if !advanced && line_trim.contains("require(") {
            let original = &source[pos..pos + stmt_end_rel];
            if let Some((spec, exported)) =
                parse_require_binding(&rest[..stmt_end_rel], original, local_ident)
            {
                return Some((spec, exported));
            }
        }
        if !advanced {
            pos += stmt_end_rel + 1;
        }
    }
    None
}

fn match_js_import_clause(clause: &str, local_ident: &str) -> Option<String> {
    let clause = clause.trim();
    let clause = clause
        .strip_prefix("import")
        .or_else(|| clause.strip_prefix("export"))?
        .trim();
    let trimmed = clause.strip_prefix("type ").unwrap_or(clause).trim();
    if let Some(brace_start) = trimmed.find('{') {
        if let Some(brace_end) = trimmed[brace_start + 1..].find('}') {
            let inside = &trimmed[brace_start + 1..brace_start + 1 + brace_end];
            for item in inside.split(',') {
                let part = item
                    .trim()
                    .strip_prefix("type ")
                    .unwrap_or_else(|| item.trim())
                    .trim();
                if part.is_empty() {
                    continue;
                }
                if let Some((orig, alias)) = part.split_once(" as ") {
                    if alias.trim() == local_ident {
                        return Some(orig.trim().to_string());
                    }
                } else if part == local_ident {
                    return Some(part.to_string());
                }
            }
        }
    }
    let before_brace = trimmed.split(['{', '*']).next().unwrap_or("").trim();
    let default_name = before_brace.trim_end_matches(',').trim();
    if default_name == local_ident && !default_name.is_empty() {
        return Some("default".to_string());
    }
    if let Some(star_idx) = trimmed.find("* as ") {
        let ns = trimmed[star_idx + 5..].trim();
        if ns == local_ident {
            return Some(String::new());
        }
    }
    None
}

fn cursor_byte_offset(text: &str, line1: u32, col1: u32) -> Option<usize> {
    let mut start = 0usize;
    for _ in 1..line1 {
        start += text[start..].find('\n')? + 1;
    }
    let line = &text[start..];
    let line_end = line.find('\n').unwrap_or(line.len());
    let line = &line[..line_end];
    let target = col1.saturating_sub(1) as usize;
    let mut u16_pos = 0usize;
    for (byte_idx, ch) in line.char_indices() {
        if u16_pos >= target {
            return Some(start + byte_idx);
        }
        u16_pos += ch.len_utf16();
    }
    Some(start + line_end)
}

/// Finds the export-from binding of `local_ident` in the statement spanning the cursor.
fn find_reexport_at_cursor(
    source: &str,
    text: &str,
    line1: u32,
    col1: u32,
    local_ident: &str,
) -> Option<(String, String)> {
    let cursor = cursor_byte_offset(source, line1, col1)?;
    let mut search_from = cursor.saturating_sub(MAX_REEXPORT_STATEMENT_CHARS);
    while !text.is_char_boundary(search_from) {
        search_from -= 1;
    }
    let window_start = if search_from == 0 {
        0
    } else {
        text[..search_from].rfind('\n').map(|i| i + 1).unwrap_or(0)
    };
    let mut pos = window_start;
    while pos <= cursor && pos < text.len() {
        let rest = &text[pos..];
        let line_end = rest.find('\n').unwrap_or(rest.len());
        if js_export_clause_start(rest[..line_end].trim_start()).is_none() {
            pos += line_end + 1;
            continue;
        }
        let mut block_limit = rest.len().min(MAX_REEXPORT_STATEMENT_CHARS);
        while !rest.is_char_boundary(block_limit) {
            block_limit -= 1;
        }
        let block = &rest[..block_limit];
        let Some(from_idx) = js_from_index(block) else {
            pos += line_end + 1;
            continue;
        };
        let after_from = &block[from_idx + 4..];
        let Some(q1) = after_from.find(['\'', '"']) else {
            pos += line_end + 1;
            continue;
        };
        let quote_char = after_from.as_bytes()[q1] as char;
        let spec_start = q1 + 1;
        let Some(q2_rel) = after_from[spec_start..].find(quote_char) else {
            pos += line_end + 1;
            continue;
        };
        let spec_abs = pos + from_idx + 4 + spec_start;
        let statement_end = spec_abs + q2_rel + 1;
        // The word's right edge counts as inside the statement, as in Monaco.
        if cursor <= statement_end {
            let spec = &source[spec_abs..spec_abs + q2_rel];
            return match_js_import_clause(&block[..from_idx], local_ident)
                .map(|exported| (spec.to_string(), exported));
        }
        pos = statement_end;
    }
    None
}

fn parse_require_binding(
    line: &str,
    original: &str,
    local_ident: &str,
) -> Option<(String, String)> {
    let req_idx = line.find("require(")?;
    let after = &line[req_idx + 8..];
    let q_char = after.trim_start().chars().next()?;
    if q_char != '\'' && q_char != '"' {
        return None;
    }
    let q1 = after.find(q_char)?;
    let q2_rel = after[q1 + 1..].find(q_char)?;
    let offset = req_idx + 8 + q1 + 1;
    let spec = &original[offset..offset + q2_rel];
    let lhs = line[..req_idx].trim_end().strip_suffix('=')?.trim();
    if let Some(brace_s) = lhs.find('{') {
        if let Some(brace_e) = lhs[brace_s + 1..].find('}') {
            let inner = &lhs[brace_s + 1..brace_s + 1 + brace_e];
            for part in inner.split(',') {
                let p = part.trim();
                if let Some((orig, alias)) = p.split_once(':') {
                    if alias.trim() == local_ident {
                        return Some((spec.to_string(), orig.trim().to_string()));
                    }
                } else if p == local_ident {
                    return Some((spec.to_string(), p.to_string()));
                }
            }
        }
        return None;
    }
    if lhs
        .split([' ', '=', ':'])
        .filter(|s| !s.is_empty())
        .any(|tok| tok == local_ident)
    {
        return Some((spec.to_string(), local_ident.to_string()));
    }
    None
}

fn build_decl_pattern(name: &str, language_id: &str) -> String {
    let esc = regex_escape(name);
    match language_id {
        "rust" => format!(
            r"(?m)(?:^|\s)(?:async\s+|unsafe\s+|const\s+|extern\s+)?(?:fn|struct|enum|trait|type|const|static|mod|macro_rules!)\s+{esc}\b"
        ),
        "python" => {
            format!(r"(?m)^\s*(?:async\s+)?(?:def|class)\s+{esc}\b|^\s*{esc}\s*(?::[^=\n]+)?=")
        }
        "go" => format!(r"(?m)^\s*(?:func\s+(?:\([^)]+\)\s+)?|type\s+|const\s+|var\s+){esc}\b"),
        _ => format!(
            r"(?m)(?:(?:function\*?|class|interface|type|enum|const|let|var|def|fn|struct|trait|mod)\s+{esc}\b|^\s*(?:public\s+|private\s+|protected\s+|static\s+|async\s+|readonly\s+|get\s+|set\s+|export\s+)+(?:function\s+)?{esc}\s*(?:<[^>]*>)?\s*\(|^\s*{esc}\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^{{;]+)?\{{)"
        ),
    }
}

fn regex_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        if "\\.^$|?*+()[]{}".contains(ch) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn find_declarations_in_text(
    file_path: &Path,
    text: &str,
    code: &str,
    name: &str,
    language_id: &str,
) -> Vec<CodeLocation> {
    let pattern = build_decl_pattern(name, language_id);
    let matcher = RegexMatcherBuilder::new().build(&pattern).ok();
    let javascript = JS_EXTENSIONS.contains(&extension_of(file_path).as_str());
    let mut locs = Vec::new();
    for (idx, (line, original)) in code.lines().zip(text.lines()).enumerate() {
        if !line.contains(name)
            || (javascript && parse_require_binding(line, original, name).is_some())
        {
            continue;
        }
        let regex_hit = matcher
            .as_ref()
            .and_then(|m| m.find(line.as_bytes()).ok().flatten());
        let destructure_hit = javascript
            .then(|| destructured_binding_col(line, name))
            .flatten();
        let regex_cols = regex_hit.map(|m| {
            let matched = &line[m.start()..m.end()];
            matched
                .strip_suffix('{')
                .and_then(|s| s.split_once('('))
                .map_or(matched, |(head, _)| head)
                .rfind(name)
                .map(|rel| m.start() + rel)
                .unwrap_or(m.start())
        });
        let mut hits: Vec<usize> = regex_cols.into_iter().chain(destructure_hit).collect();
        hits.sort_unstable();
        hits.dedup();
        for name_col_byte in hits {
            let col1 = utf16_col1(original, name_col_byte);
            let end_col1 = col1 + name.encode_utf16().count() as u32;
            let line1 = (idx + 1) as u32;
            locs.push(CodeLocation {
                file_path: file_path.to_string_lossy().into_owned(),
                line: line1,
                column: col1,
                end_line: line1,
                end_column: end_col1,
                preview: Some(original.trim().chars().take(180).collect()),
                symbol_name: Some(name.to_string()),
            });
            if locs.len() >= MAX_DECL_RESULTS {
                return locs;
            }
        }
    }
    locs
}

fn destructured_binding_col(line: &str, name: &str) -> Option<usize> {
    let start = line.find(['{', '['])?;
    let prefix = line[..start].trim();
    let declaration = prefix
        .strip_prefix("export ")
        .unwrap_or(prefix)
        .trim_start();
    if !matches!(declaration, "const" | "let" | "var") {
        return None;
    }

    let mut depth = 0usize;
    let mut binding_start = start;
    let mut initializer_depth = None;
    let mut quote = None;
    let mut escaped = false;
    for (offset, ch) in line[start..].char_indices() {
        let pos = start + offset;
        if let Some(delimiter) = quote {
            if !escaped && ch == delimiter {
                quote = None;
            }
            escaped = !escaped && ch == '\\';
            continue;
        }
        if matches!(ch, '\'' | '"' | '`') {
            quote = Some(ch);
            continue;
        }
        // Ignore identifiers and nested commas in a default value.
        if initializer_depth == Some(depth) && matches!(ch, ',' | '}' | ']') {
            initializer_depth = None;
            binding_start = pos;
        }
        if initializer_depth.is_none() && matches!(ch, '=' | ',' | '}' | ']') {
            let binding = line[binding_start..pos]
                .trim()
                .trim_start_matches("...")
                .trim();
            if binding == name {
                return Some(
                    binding_start + line[binding_start..pos].trim_end().len() - binding.len(),
                );
            }
        }
        match ch {
            '[' | '{' | '(' => {
                depth += 1;
                binding_start = pos + 1;
            }
            ']' | '}' | ')' => {
                depth = depth.checked_sub(1)?;
                if depth == 0 {
                    break;
                }
                binding_start = pos + 1;
            }
            '=' if initializer_depth.is_none() => initializer_depth = Some(depth),
            ':' | ',' => binding_start = pos + 1,
            _ => {}
        }
    }
    None
}

#[derive(Clone, Copy)]
struct ScopeSpan {
    open: u32,
    close: u32,
}

struct ScopedDeclarations {
    visible: Vec<CodeLocation>,
    out_of_scope: Vec<CodeLocation>,
}

fn js_scope_spans(code: &str) -> Vec<ScopeSpan> {
    let mut spans = Vec::new();
    let mut stack = Vec::new();
    let mut line = 1;
    for byte in code.bytes() {
        match byte {
            b'\n' => line += 1,
            b'{' => stack.push(line),
            b'}' => {
                if let Some(open) = stack.pop() {
                    spans.push(ScopeSpan { open, close: line });
                }
            }
            _ => {}
        }
    }
    spans
}

fn python_scope_spans(code: &str) -> Vec<ScopeSpan> {
    let lines: Vec<&str> = code.lines().collect();
    let mut spans = Vec::new();
    let mut i = 0usize;
    while i < lines.len() {
        let trimmed = lines[i].trim_start();
        let is_header = trimmed.starts_with("def ")
            || trimmed.starts_with("async def ")
            || trimmed.starts_with("class ");
        if !is_header {
            i += 1;
            continue;
        }
        let indent = lines[i].len() - trimmed.len();
        let mut depth = 0i32;
        let mut body = lines.len();
        for (index, line) in lines.iter().enumerate().skip(i) {
            for ch in line.chars() {
                match ch {
                    '(' | '[' | '{' => depth += 1,
                    ')' | ']' | '}' => depth -= 1,
                    _ => {}
                }
            }
            if depth <= 0 {
                body = index + 1;
                break;
            }
        }
        if !lines[body - 1].trim_end().ends_with(':') {
            i = body;
            continue;
        }
        let mut close = lines.len() as u32;
        for (index, line) in lines.iter().enumerate().skip(body) {
            let inner = line.trim_start();
            if inner.is_empty() {
                continue;
            }
            if line.len() - inner.len() <= indent {
                close = index as u32;
                break;
            }
        }
        spans.push(ScopeSpan {
            open: i as u32 + 1,
            close,
        });
        i = body.max(i + 1);
    }
    spans
}

fn enclosing_scope(scopes: &[ScopeSpan], line: u32) -> Option<ScopeSpan> {
    scopes
        .iter()
        .filter(|span| span.open < line && line <= span.close)
        .max_by_key(|span| span.open)
        .copied()
}

// Function-local definitions outside the cursor's scope stay reachable last.
fn classify_declarations(
    decls: Vec<CodeLocation>,
    scopes: &[ScopeSpan],
    cursor_line: u32,
) -> ScopedDeclarations {
    let mut visible = Vec::new();
    let mut out_of_scope = Vec::new();
    let mut best_rank = 0u32;
    for loc in decls {
        let rank = match enclosing_scope(scopes, loc.line) {
            Some(span) if span.open <= cursor_line && cursor_line <= span.close => span.open,
            Some(_) => {
                out_of_scope.push(loc);
                continue;
            }
            None => 0,
        };
        if rank > best_rank {
            visible.clear();
            best_rank = rank;
        }
        if rank == best_rank {
            visible.push(loc);
        }
    }
    ScopedDeclarations {
        visible,
        out_of_scope,
    }
}

fn is_member_access(line_text: &str, start_col1: u32) -> bool {
    let target = start_col1.saturating_sub(1) as usize;
    let mut u16_pos = 0usize;
    for (byte_idx, ch) in line_text.char_indices() {
        if u16_pos == target {
            let mut before = line_text[..byte_idx].chars().rev();
            return before.next() == Some('.') && before.next() != Some('.');
        }
        u16_pos += ch.len_utf16();
    }
    false
}

/// Locate `export default` sites, covering anonymous (`export default function ()`)
/// and named default exports alike.
fn find_default_export_locations(file_path: &Path, text: &str) -> Vec<CodeLocation> {
    let mut locs = Vec::new();
    let code = mask_noncode(text, false);
    for (idx, (line, original)) in code.lines().zip(text.lines()).enumerate() {
        let Some(pos) = line.find("export default") else {
            continue;
        };
        let before = line[..pos].trim();
        if !before.is_empty() {
            continue;
        }
        let line1 = (idx + 1) as u32;
        let col1 = utf16_col1(original, pos + "export ".len());
        let end_col1 = col1 + "default".len() as u32;
        locs.push(CodeLocation {
            file_path: file_path.to_string_lossy().into_owned(),
            line: line1,
            column: col1,
            end_line: line1,
            end_column: end_col1,
            preview: Some(original.trim().chars().take(180).collect()),
            symbol_name: Some("default".to_string()),
        });
    }
    locs
}

fn dedupe_locations(locs: Vec<CodeLocation>) -> Vec<CodeLocation> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(locs.len());
    for loc in locs {
        let key = format!(
            "{}:{}:{}",
            normalize_path_key(&loc.file_path),
            loc.line,
            loc.column
        );
        if seen.insert(key) {
            out.push(loc);
        }
    }
    out
}

pub fn fallback_definition(
    file_path: &Path,
    workspace_root: Option<&Path>,
    language_id: &str,
    text: &str,
    line1: u32,
    col1: u32,
) -> Vec<CodeLocation> {
    let line_text = text
        .lines()
        .nth(line1.saturating_sub(1) as usize)
        .unwrap_or("");
    if let Some(spec) = string_literal_at(line_text, col1) {
        if line_text.contains("import")
            || line_text.contains("from")
            || line_text.contains("require(")
            || line_text.contains("#include")
        {
            let files = resolve_module_specifier_paths(file_path, workspace_root, &spec);
            if !files.is_empty() {
                return files
                    .into_iter()
                    .map(|target| CodeLocation {
                        file_path: target.to_string_lossy().into_owned(),
                        line: 1,
                        column: 1,
                        end_line: 1,
                        end_column: 1,
                        preview: Some(format!("module: {spec}")),
                        symbol_name: None,
                    })
                    .collect();
            }
        }
    }

    let Some((ident, ident_start_col1, _)) = extract_identifier_at(text, line1, col1) else {
        return Vec::new();
    };

    let python = is_python_path(file_path);
    let javascript = JS_EXTENSIONS.contains(&extension_of(file_path).as_str());
    let masked = (python || javascript).then(|| mask_noncode(text, python));
    let code = masked.as_deref().unwrap_or(text);
    let reexport_at_cursor = javascript
        .then(|| find_reexport_at_cursor(text, code, line1, col1, &ident))
        .flatten();
    let import_binding = if python {
        find_python_from_import_binding(code, &ident)
    } else if javascript {
        reexport_at_cursor
            .clone()
            .or_else(|| find_js_import(text, code, &ident))
    } else {
        None
    };
    let cursor_on_import_line = reexport_at_cursor.is_some()
        || line_text.trim_start().starts_with("import")
        || line_text.trim_start().starts_with("export {")
        || line_text.trim_start().starts_with("export{");

    let local_decls = find_declarations_in_text(file_path, text, code, &ident, language_id);
    let scopes = if python {
        python_scope_spans(code)
    } else if javascript {
        js_scope_spans(code)
    } else {
        Vec::new()
    };
    let scoped = classify_declarations(local_decls, &scopes, line1);
    let member_access = is_member_access(line_text, ident_start_col1);

    // Same-file bindings win over the import they may shadow, unless the cursor
    // sits on the import statement itself. Member access keeps methods first.
    if !cursor_on_import_line || import_binding.is_none() {
        let preferred = if member_access {
            dedupe_locations(
                scoped
                    .visible
                    .iter()
                    .chain(scoped.out_of_scope.iter())
                    .cloned()
                    .collect(),
            )
        } else {
            dedupe_locations(scoped.visible.clone())
        };
        if !preferred.is_empty() {
            return preferred;
        }
    }

    if let Some((spec, exported_name)) = import_binding {
        let resolved_files = resolve_module_specifier_paths(file_path, workspace_root, &spec);
        let mut import_targets = Vec::new();
        for target in &resolved_files {
            if exported_name == "default" && !python {
                if let Ok(target_text) = fs::read_to_string(target) {
                    import_targets.extend(find_default_export_locations(target, &target_text));
                }
                continue;
            }
            if exported_name.is_empty() {
                import_targets.push(CodeLocation {
                    file_path: target.to_string_lossy().into_owned(),
                    line: 1,
                    column: 1,
                    end_line: 1,
                    end_column: 1,
                    preview: Some(format!("module: {spec}")),
                    symbol_name: Some(ident.clone()),
                });
                continue;
            }
            if let Ok(target_text) = fs::read_to_string(target) {
                let target_lang = crate::code_lsp_servers::canonical_language_id("", target);
                let target_code = mask_noncode(&target_text, python);
                let decls = find_declarations_in_text(
                    target,
                    &target_text,
                    &target_code,
                    &exported_name,
                    &target_lang,
                );
                import_targets.extend(decls);
            }
        }
        if !import_targets.is_empty() {
            return dedupe_locations(import_targets);
        }
        if let Some(first) = resolved_files.into_iter().next() {
            return vec![CodeLocation {
                file_path: first.to_string_lossy().into_owned(),
                line: 1,
                column: 1,
                end_line: 1,
                end_column: 1,
                preview: Some(format!("module: {spec}")),
                symbol_name: Some(ident),
            }];
        }
    }

    let Some(root) = workspace_root else {
        return dedupe_locations(scoped.out_of_scope);
    };
    let from_ext = extension_of(file_path);
    let current_key = normalize_path_key(&file_path.to_string_lossy());
    let pattern = build_decl_pattern(&ident, language_id);
    let Ok(matcher) = RegexMatcherBuilder::new().build(&pattern) else {
        return dedupe_locations(scoped.out_of_scope);
    };
    let mut searcher = SearcherBuilder::new()
        .binary_detection(BinaryDetection::quit(b'\x00'))
        .line_number(true)
        .build();
    let mut found = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(true)
        .git_ignore(true)
        .filter_entry(|entry| {
            let name = entry.file_name().to_str().unwrap_or("");
            !matches!(
                name,
                ".git" | "node_modules" | "target" | ".next" | ".cache" | "coverage"
            )
        })
        .build();

    let mut scanned = 0usize;
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        scanned += 1;
        if scanned > MAX_FILES_TO_SCAN {
            break;
        }
        let path = entry.path();
        if normalize_path_key(&path.to_string_lossy()) == current_key {
            continue;
        }
        let ext = extension_of(path);
        if !is_compatible_extension(&from_ext, &ext) {
            continue;
        }
        let path_owned = path.to_path_buf();
        let ident_clone = ident.clone();
        let _ = searcher.search_path(
            &matcher,
            path,
            UTF8(|line_num, line_str| {
                let col_byte = line_str.find(&ident_clone).unwrap_or(0);
                let col1 = utf16_col1(line_str, col_byte);
                found.push(CodeLocation {
                    file_path: path_owned.to_string_lossy().into_owned(),
                    line: line_num as u32,
                    column: col1,
                    end_line: line_num as u32,
                    end_column: col1 + ident_clone.encode_utf16().count() as u32,
                    preview: Some(line_str.trim().chars().take(180).collect()),
                    symbol_name: Some(ident_clone.clone()),
                });
                Ok(found.len() < MAX_DECL_RESULTS)
            }),
        );
        if found.len() >= MAX_DECL_RESULTS {
            break;
        }
    }
    found.sort_by_key(|loc| {
        let norm = loc.file_path.replace('\\', "/");
        let is_dist = norm.contains("/dist/") || norm.contains("/build/");
        (is_dist, norm, loc.line)
    });
    if found.is_empty() {
        return dedupe_locations(scoped.out_of_scope);
    }
    dedupe_locations(found)
}

pub fn fallback_references(
    file_path: &Path,
    workspace_root: Option<&Path>,
    text: &str,
    line1: u32,
    col1: u32,
) -> Vec<CodeLocation> {
    let Some((ident, _, _)) = extract_identifier_at(text, line1, col1) else {
        return Vec::new();
    };
    let esc = regex_escape(&ident);
    let pattern = format!(r"\b{esc}\b");
    let Ok(matcher) = RegexMatcherBuilder::new().build(&pattern) else {
        return Vec::new();
    };
    let mut results = Vec::new();
    let ident_len = ident.encode_utf16().count() as u32;

    for (idx, line) in text.lines().enumerate() {
        let mut offset = 0usize;
        while offset <= line.len() {
            let Ok(Some(m)) = matcher.find(&line.as_bytes()[offset..]) else {
                break;
            };
            let abs_byte = offset + m.start();
            let col = utf16_col1(line, abs_byte);
            let line_num = (idx + 1) as u32;
            results.push(CodeLocation {
                file_path: file_path.to_string_lossy().into_owned(),
                line: line_num,
                column: col,
                end_line: line_num,
                end_column: col + ident_len,
                preview: Some(line.trim().chars().take(180).collect()),
                symbol_name: Some(ident.clone()),
            });
            offset += m.end().max(1);
            if results.len() >= MAX_REF_RESULTS {
                return dedupe_locations(results);
            }
        }
    }

    let Some(root) = workspace_root else {
        return dedupe_locations(results);
    };
    let from_ext = extension_of(file_path);
    let current_key = normalize_path_key(&file_path.to_string_lossy());
    let include_dist = current_key.contains("/dist/");
    let mut searcher = SearcherBuilder::new()
        .binary_detection(BinaryDetection::quit(b'\x00'))
        .line_number(true)
        .build();
    let walker = WalkBuilder::new(root)
        .hidden(true)
        .git_ignore(true)
        .filter_entry(move |entry| {
            let name = entry.file_name().to_str().unwrap_or("");
            if matches!(
                name,
                ".git" | "node_modules" | "target" | ".next" | ".cache" | "coverage"
            ) {
                return false;
            }
            if !include_dist && name == "dist" {
                return false;
            }
            true
        })
        .build();

    let mut scanned = 0usize;
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        scanned += 1;
        if scanned > MAX_FILES_TO_SCAN || results.len() >= MAX_REF_RESULTS {
            break;
        }
        let path = entry.path();
        if normalize_path_key(&path.to_string_lossy()) == current_key {
            continue;
        }
        if !is_compatible_extension(&from_ext, &extension_of(path)) {
            continue;
        }
        let path_owned = path.to_path_buf();
        let ident_clone = ident.clone();
        let _ = searcher.search_path(
            &matcher,
            path,
            UTF8(|line_num, line_str| {
                if let Ok(Some(m)) = matcher.find(line_str.as_bytes()) {
                    let col = utf16_col1(line_str, m.start());
                    results.push(CodeLocation {
                        file_path: path_owned.to_string_lossy().into_owned(),
                        line: line_num as u32,
                        column: col,
                        end_line: line_num as u32,
                        end_column: col + ident_len,
                        preview: Some(line_str.trim().chars().take(180).collect()),
                        symbol_name: Some(ident_clone.clone()),
                    });
                }
                Ok(results.len() < MAX_REF_RESULTS)
            }),
        );
    }
    dedupe_locations(results)
}

pub fn fallback_document_symbols(text: &str, language_id: &str) -> Vec<CodeDocumentSymbol> {
    let rules: &[(&str, &str)] = match language_id {
        "rust" => &[
            (
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+|unsafe\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)",
                "function",
            ),
            (
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)",
                "struct",
            ),
            (
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)",
                "enum",
            ),
            (
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)",
                "interface",
            ),
            (
                r"^\s*impl(?:<[^>]*>)?\s+(?:[A-Za-z0-9_:]+\s+for\s+)?([A-Za-z_][A-Za-z0-9_]*)",
                "class",
            ),
            (
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)",
                "typeAlias",
            ),
        ],
        "python" => &[
            (r"^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)", "function"),
            (r"^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)", "class"),
        ],
        "go" => &[
            (r"^func\s+(?:\([^)]+\)\s+)?([A-Za-z_][A-Za-z0-9_]*)", "function"),
            (r"^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(?:struct|interface)\b", "struct"),
        ],
        _ => &[
            (
                r"^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\*?\s+([A-Za-z_$][A-Za-z0-9_$]*)",
                "function",
            ),
            (
                r"^\s*(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)",
                "class",
            ),
            (
                r"^\s*(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)",
                "interface",
            ),
            (
                r"^\s*(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<|=)",
                "typeAlias",
            ),
            (
                r"^\s*(?:export\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)",
                "enum",
            ),
            (
                r"^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>",
                "function",
            ),
        ],
    };

    let compiled: Vec<(regex_lite_or_grep::MatcherWrap, &str)> = rules
        .iter()
        .filter_map(|(pat, kind)| {
            regex_lite_or_grep::MatcherWrap::new(pat).map(|m| (m, *kind))
        })
        .collect();

    let mut out = Vec::new();
    for (idx, line) in text.lines().enumerate() {
        for (matcher, kind) in &compiled {
            if let Some((name, byte_pos)) = matcher.find_capture_one(line) {
                let col1 = utf16_col1(line, byte_pos);
                let end_col1 = col1 + name.encode_utf16().count() as u32;
                let line1 = (idx + 1) as u32;
                out.push(CodeDocumentSymbol {
                    name,
                    detail: None,
                    kind: (*kind).to_string(),
                    line: line1,
                    column: col1,
                    end_line: line1,
                    end_column: end_col1,
                    selection_line: line1,
                    selection_column: col1,
                    children: Vec::new(),
                });
                break;
            }
        }
    }
    out
}

mod regex_lite_or_grep {
    use grep_matcher::{Captures, Matcher};
    use grep_regex::{RegexCaptures, RegexMatcher, RegexMatcherBuilder};

    pub struct MatcherWrap(RegexMatcher);

    impl MatcherWrap {
        pub fn new(pattern: &str) -> Option<Self> {
            RegexMatcherBuilder::new().build(pattern).ok().map(Self)
        }

        pub fn find_capture_one(&self, line: &str) -> Option<(String, usize)> {
            let mut caps: RegexCaptures = self.0.new_captures().ok()?;
            let matched = self.0.captures(line.as_bytes(), &mut caps).ok()?;
            if !matched {
                return None;
            }
            let span = caps.get(1)?;
            Some((line[span.start()..span.end()].to_string(), span.start()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_identifier_and_skips_keywords() {
        let code = "const result = compactSnapshotResult(raw)";
        assert_eq!(
            extract_identifier_at(code, 1, 20),
            Some(("compactSnapshotResult".to_string(), 16, 37))
        );
        assert_eq!(extract_identifier_at(code, 1, 2), None);
    }

    #[test]
    fn resolves_import_specifier_and_imported_symbol() {
        let dir = std::env::temp_dir().join(format!("mio-nav-fb-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let src_dir = dir.join("src");
        fs::create_dir_all(&src_dir).unwrap();
        let target = src_dir.join("snapshot-result.ts");
        fs::write(
            &target,
            "export interface Item { id: string }\nexport function compactSnapshotResult(x: Item) {\n  return x\n}\n",
        )
        .unwrap();
        let test_file = src_dir.join("snapshot-result.test.mjs");
        let test_code = "import { compactSnapshotResult as compact } from './snapshot-result.js';\ncompact({ id: '1' });\n";
        fs::write(&test_file, test_code).unwrap();

        let locs = fallback_definition(&test_file, Some(&dir), "javascript", test_code, 2, 3);
        assert_eq!(locs.len(), 1);
        assert_eq!(
            normalize_path_key(&locs[0].file_path),
            normalize_path_key(&target.to_string_lossy())
        );
        assert_eq!(locs[0].line, 2);
        assert_eq!(locs[0].symbol_name.as_deref(), Some("compactSnapshotResult"));

        let module_locs =
            fallback_definition(&test_file, Some(&dir), "javascript", test_code, 1, 55);
        assert_eq!(module_locs.len(), 1);
        assert_eq!(
            normalize_path_key(&module_locs[0].file_path),
            normalize_path_key(&target.to_string_lossy())
        );

        let refs = fallback_references(&target, Some(&dir), &fs::read_to_string(&target).unwrap(), 2, 20);
        assert!(!refs.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_document_symbols_across_languages() {
        let ts = "export class Store {\n}\nexport async function runTask() {}\nexport const helper = () => 1\n";
        let syms = fallback_document_symbols(ts, "typescript");
        let names: Vec<&str> = syms.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, vec!["Store", "runTask", "helper"]);

        let rs = "pub struct Engine {}\nimpl Engine {}\npub async fn start() {}\n";
        let rs_syms = fallback_document_symbols(rs, "rust");
        let rs_names: Vec<&str> = rs_syms.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(rs_names, vec!["Engine", "Engine", "start"]);
    }

    #[test]
    fn resolves_relative_imports_with_module_specific_extensions_and_aliases() {
        let dir = std::env::temp_dir().join(format!("mio-nav-imports-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let main = dir.join("main.ts");
        fs::write(dir.join("codec.ts"), "export const run = 0").unwrap();
        fs::write(dir.join("codec.mts"), "\nexport function run() {}").unwrap();
        fs::write(
            dir.join("codec.d.cts"),
            "\nexport declare function run(): void",
        )
        .unwrap();
        fs::write(dir.join("codec.py"), "\ndef run(): pass").unwrap();
        let js = "import { run } from './dist/codec.mjs'\nfunction test() {\n  if (x) {\n    const run = 1\n  } else {\n    run()\n  }\n}\n";
        let padding = "値".repeat(300);
        let source = format!("{js} // {padding}");
        let cjs = "const { run: go } = require('./codec.cjs')\ngo()";
        let py = "from .codec import (\n  run as go, # alias\n)\ngo()";
        let python = dir.join("main.py");
        for (file, lang, text, line, col, target) in [
            (&main, "typescript", source.as_str(), 6, 6, "codec.mts"),
            (&main, "typescript", cjs, 2, 1, "codec.d.cts"),
            (&python, "python", py, 4, 1, "codec.py"),
        ] {
            let locations = fallback_definition(file, Some(&dir), lang, text, line, col);
            assert_eq!(locations.len(), 1, "{target}");
            assert_eq!(Path::new(&locations[0].file_path), dir.join(target));
            assert_eq!(locations[0].line, 2);
        }
        assert!(resolve_module_specifier_paths(&python, Some(&dir), "..codec").is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn local_bindings_shadow_imports_and_destructured_names_resolve() {
        let dir = std::env::temp_dir().join(format!("mio-nav-shadow-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let worker = dir.join("worker.ts");
        fs::write(&worker, "export function run() { return 0 }\n").unwrap();

        let main = dir.join("main.ts");
        let shadowed =
            "import { run } from \"./worker\"\nfunction main() {\n  const run = () => 1\n  run()\n}\nrun()\n";
        fs::write(&main, shadowed).unwrap();

        let inner = fallback_definition(&main, Some(&dir), "typescript", shadowed, 4, 4);
        assert_eq!(inner.len(), 1);
        assert_eq!(
            normalize_path_key(&inner[0].file_path),
            normalize_path_key(&main.to_string_lossy())
        );
        assert_eq!(inner[0].line, 3);

        let outer = fallback_definition(&main, Some(&dir), "typescript", shadowed, 6, 2);
        assert_eq!(outer.len(), 1);
        assert_eq!(
            normalize_path_key(&outer[0].file_path),
            normalize_path_key(&worker.to_string_lossy())
        );

        let dtext =
            "const obj = { key: 1 }\nconst { value } = obj\nconst { key: renamed } = obj\nvalue\n";
        let vfile = dir.join("d.ts");
        fs::write(&vfile, dtext).unwrap();
        let vals = fallback_definition(&vfile, Some(&dir), "typescript", dtext, 4, 2);
        assert_eq!(vals.len(), 1);
        assert_eq!(vals[0].line, 2);
        let keys = find_declarations_in_text(&vfile, dtext, dtext, "key", "typescript");
        assert!(keys.is_empty(), "object keys must not count as bindings");
        let nested = "  const { run: [run = f(1, other)], ...tail } = obj";
        assert_eq!(destructured_binding_col(nested, "run"), Some(16));
        assert_eq!(destructured_binding_col(nested, "other"), None);
        assert_eq!(destructured_binding_col(nested, "tail"), Some(39));

        let worker2 = dir.join("worker2.ts");
        fs::write(
            &worker2,
            "\n\nexport default function () {\n  return 1\n}\n",
        )
        .unwrap();
        let main2 = dir.join("main2.ts");
        let src2 = "import boot from \"./worker2\"\nboot()\n";
        fs::write(&main2, src2).unwrap();
        let dl = fallback_definition(&main2, Some(&dir), "typescript", src2, 2, 2);
        assert_eq!(dl.len(), 1);
        assert_eq!(
            normalize_path_key(&dl[0].file_path),
            normalize_path_key(&worker2.to_string_lossy())
        );
        assert_eq!(dl[0].line, 3);

        let _ = fs::remove_dir_all(&dir);
    }

    fn find_imported_binding(text: &str, name: &str) -> Option<(String, String)> {
        find_js_import(text, &mask_noncode(text, false), name)
    }

    #[test]
    fn import_scan_skips_comments_and_template_text() {
        let src = r#"
/*
import { run } from './fake-comment'
*/
const doc = `
import { run } from './fake-template'
${`import { run } from './fake-nested'`}
${ { inner: { key: `value` } } }
import { run } from './fake-after-interpolation'
`;
const example = "; import { run } from './string';";
important { run } from './keyword-prefix';
import { run } from './real'
run()
"#;
        assert_eq!(
            find_imported_binding(src, "run"),
            Some(("./real".to_string(), "run".to_string()))
        );
    }

    #[test]
    fn import_scan_reads_require_aliases_and_ignores_reexports() {
        assert_eq!(
            find_imported_binding("export { run as exec } from './runner'\n", "exec"),
            None
        );
        assert_eq!(
            find_imported_binding("const { run: exec } = require('./runner')\n", "exec"),
            Some(("./runner".to_string(), "run".to_string()))
        );
        assert_eq!(
            find_imported_binding("export { run }\nimport { other } from './real'\n", "run"),
            None
        );
    }

    #[test]
    fn imports_bind_before_earlier_reexports_and_reexport_lines_still_resolve() {
        let dir = std::env::temp_dir().join(format!("mio-nav-reexport-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let live = dir.join("live.ts");
        let old = dir.join("old.ts");
        fs::write(&live, "export function pay() {\n  return 1\n}\n").unwrap();
        fs::write(&old, "// legacy\nexport function pay() {\n  return 0\n}\n").unwrap();
        let barrel = "export { pay } from './old.js'\nimport { pay } from './live.js'\npay()\n";
        let file = dir.join("index.ts");
        fs::write(&file, barrel).unwrap();

        let call = fallback_definition(&file, Some(&dir), "typescript", barrel, 3, 2);
        assert_eq!(call.len(), 1);
        assert_eq!(
            normalize_path_key(&call[0].file_path),
            normalize_path_key(&live.to_string_lossy())
        );
        assert_eq!(call[0].line, 1);

        let reexport = fallback_definition(&file, Some(&dir), "typescript", barrel, 1, 10);
        assert_eq!(reexport.len(), 1);
        assert_eq!(
            normalize_path_key(&reexport[0].file_path),
            normalize_path_key(&old.to_string_lossy())
        );
        assert_eq!(reexport[0].line, 2);

        let types = dir.join("types.ts");
        fs::write(&types, "export interface Invoice {\n  id: string\n}\n").unwrap();
        let type_only = "export type { Invoice } from './types.js'\n";
        let tfile = dir.join("types-barrel.ts");
        fs::write(&tfile, type_only).unwrap();
        let typed = fallback_definition(&tfile, Some(&dir), "typescript", type_only, 1, 15);
        assert_eq!(
            normalize_path_key(&typed[0].file_path),
            normalize_path_key(&types.to_string_lossy())
        );

        let renamed =
            "export { pay as salary } from './old.js'\nimport { pay } from './live.js'\npay()\n";
        let rfile = dir.join("renamed.ts");
        fs::write(&rfile, renamed).unwrap();
        let alias = fallback_definition(&rfile, Some(&dir), "typescript", renamed, 1, 17);
        assert_eq!(
            normalize_path_key(&alias[0].file_path),
            normalize_path_key(&old.to_string_lossy())
        );

        let multiline =
            "export {\n  pay\n} from './old.js'\nimport { pay } from './live.js'\npay()\n";
        let mfile = dir.join("multi.ts");
        fs::write(&mfile, multiline).unwrap();
        let from_line = fallback_definition(&mfile, Some(&dir), "typescript", multiline, 2, 3);
        assert_eq!(
            normalize_path_key(&from_line[0].file_path),
            normalize_path_key(&old.to_string_lossy())
        );
        let from_call = fallback_definition(&mfile, Some(&dir), "typescript", multiline, 5, 2);
        assert_eq!(
            normalize_path_key(&from_call[0].file_path),
            normalize_path_key(&live.to_string_lossy())
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn nested_definitions_are_scoped_before_imports_and_used_last() {
        let dir = std::env::temp_dir().join(format!("mio-nav-scope-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let worker = dir.join("worker.ts");
        fs::write(&worker, "export function charge() { return 1 }\n").unwrap();

        let main = dir.join("main.ts");
        let src = "import { charge } from './worker'\nfunction billing() {\n  function charge() { return 0 }\n}\ncharge()\n";
        fs::write(&main, src).unwrap();
        let imported = fallback_definition(&main, Some(&dir), "typescript", src, 5, 2);
        assert_eq!(imported.len(), 1);
        assert_eq!(
            normalize_path_key(&imported[0].file_path),
            normalize_path_key(&worker.to_string_lossy())
        );

        let no_import =
            "function billing() {\n  function reconcile() { return 0 }\n}\nreconcile()\n";
        let fallback = dir.join("fallback.ts");
        fs::write(&fallback, no_import).unwrap();
        fs::remove_file(&worker).unwrap();
        let last = fallback_definition(&fallback, Some(&dir), "typescript", no_import, 4, 2);
        assert_eq!(last.len(), 1);
        assert_eq!(
            normalize_path_key(&last[0].file_path),
            normalize_path_key(&fallback.to_string_lossy())
        );
        assert_eq!(last[0].line, 2);

        let member =
            "class Ledger {\n  pay() { return 1 }\n}\nfunction run(ledger) {\n  ledger.pay()\n}\n";
        let member_file = dir.join("member.ts");
        fs::write(&member_file, member).unwrap();
        let method = fallback_definition(&member_file, Some(&dir), "typescript", member, 5, 10);
        assert_eq!(method.len(), 1);
        assert_eq!(method[0].file_path, member_file.to_string_lossy());
        assert_eq!(method[0].line, 2);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn python_nested_definitions_respect_scope_and_imports() {
        let dir = std::env::temp_dir().join(format!("mio-nav-py-scope-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let live = dir.join("live.py");
        fs::write(&live, "def charge():\n    return 1\n").unwrap();
        let prose = "\"\"\"\nfrom .fake import charge\ndef charge(): pass\n\"\"\"\ndef local(): pass\nfrom .live import charge\ncharge()\n";
        let target = fallback_definition(&dir.join("doc.py"), Some(&dir), "python", prose, 7, 1);
        assert_eq!(target.len(), 1);
        assert_eq!(Path::new(&target[0].file_path), live);
        let main = dir.join("main.py");
        let src = "from .live import charge as bill\ndef billing():\n    def charge():\n        return 0\n    charge()\nbill()\n";
        fs::write(&main, src).unwrap();

        let inner = fallback_definition(&main, Some(&dir), "python", src, 5, 5);
        assert_eq!(inner.len(), 1);
        assert_eq!(inner[0].file_path, main.to_string_lossy());
        assert_eq!(inner[0].line, 3);

        let imported = fallback_definition(&main, Some(&dir), "python", src, 6, 1);
        assert_eq!(imported.len(), 1);
        assert_eq!(
            normalize_path_key(&imported[0].file_path),
            normalize_path_key(&live.to_string_lossy())
        );

        let no_import = "def billing():\n    def audit():\n        return 0\naudit()\n";
        let fallback = dir.join("fallback.py");
        fs::write(&fallback, no_import).unwrap();
        fs::remove_file(&live).unwrap();
        let last = fallback_definition(&fallback, Some(&dir), "python", no_import, 4, 1);
        assert_eq!(last.len(), 1);
        assert_eq!(last[0].file_path, fallback.to_string_lossy());
        assert_eq!(last[0].line, 2);

        let _ = fs::remove_dir_all(&dir);
    }
}
