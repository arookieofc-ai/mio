use super::CrashReportRecord;
use serde_json::Value;
use std::sync::LazyLock;

// Keep the native upload and the renderer's preview and clipboard on the same status vocabulary.
static EXIT_NAMES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/shared/crash-reporting/crash-exit-code-names.json"
    ))
    .expect("valid crash exit code names")
});

fn windows_status(code: u32) -> String {
    let hex = format!("0x{code:08x}");
    match EXIT_NAMES["windows"][hex.as_str()].as_str() {
        Some(name) => format!("{hex} {name}"),
        None => hex,
    }
}

fn describe_exit(report: &CrashReportRecord, code: i32) -> Option<String> {
    if code == 0 || report.reason == "launch-failed" {
        return None;
    }
    if report.platform == "win32" {
        return Some(windows_status(code as u32));
    }
    // The supervisor supplies ExitStatus::code(), while Chromium supplies a raw wait status.
    if report.process_type == "node-runtime" || !(0..=0xffff).contains(&code) {
        return None;
    }
    let signal = code & 0x7f;
    match signal {
        0x7f => None,
        0 => Some(format!("exit status {}", code >> 8)),
        _ => {
            let mut name = EXIT_NAMES["posix"][signal.to_string().as_str()]
                .as_str()
                .map_or_else(|| format!("signal {signal}"), str::to_owned);
            if code & 0x80 != 0 {
                name.push_str(", core dumped");
            }
            Some(name)
        }
    }
}

pub(super) fn exit_code(report: &CrashReportRecord) -> String {
    let Some(code) = report.exit_code else {
        return "unknown".into();
    };
    match describe_exit(report, code) {
        Some(description) => format!("{code} ({description})"),
        None => code.to_string(),
    }
}

fn clean_token(value: &str) -> Option<String> {
    let text = value.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

fn parse_exception(value: &str) -> Option<u32> {
    let hex = value
        .strip_prefix("0x")
        .or_else(|| value.strip_prefix("0X"))?;
    if hex.len() > 8 || !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    u32::from_str_radix(hex, 16).ok()
}

pub(super) fn format(report: &CrashReportRecord) -> String {
    let detail = |key: &str| report.details.get(key)?.as_str().and_then(clean_token);
    let mut parts = vec![clean_token(&report.reason).unwrap_or_else(|| "unknown".into())];
    let dump = detail("minidumpExceptionCode");
    let exception = dump
        .as_deref()
        .filter(|_| report.platform == "win32")
        .and_then(parse_exception);
    if let Some(code) = report.exit_code {
        if let Some(description) = describe_exit(report, code) {
            parts.push(description);
            if let Some(other) = exception.filter(|value| *value != code as u32) {
                parts.push(format!("exception={}", windows_status(other)));
            }
        } else {
            parts.push(format!("exit={code}"));
        }
    } else if let Some(dump) = dump {
        parts.push(exception.map(windows_status).unwrap_or(dump));
    }
    if let Some(file) = detail("minidumpCheckFile") {
        let line = report
            .details
            .get("minidumpCheckLine")
            .and_then(Value::as_u64);
        parts.push(match line {
            Some(line) => format!("{file}:{line}"),
            None => file,
        });
    } else if let Some(module) = detail("minidumpFaultingModule") {
        parts.push(match detail("minidumpFaultingModuleOffset") {
            Some(offset) => format!("{module}+{offset}"),
            None => module,
        });
    }
    if let Some(attribution) = detail("crashAttribution") {
        parts.push(attribution);
    }
    parts.join(" | ")
}
