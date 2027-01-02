use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::io::Write;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, Mutex,
};
use tokio::sync::oneshot;

const MAX_PENDING_REQUESTS: usize = 8;
const MAX_REQUEST_BYTES: usize = 32 * 1024;
type Reply = Result<Value, String>;

#[derive(Default)]
pub struct PairingPipe {
    next_id: AtomicU64,
    pending: Mutex<HashMap<u64, oneshot::Sender<Reply>>>,
}

pub struct PendingPairingRequest {
    pipe: Arc<PairingPipe>,
    id: u64,
    receiver: oneshot::Receiver<Reply>,
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum Frame {
    #[serde(rename = "mio_desktop_pairing_reply")]
    Reply {
        id: u64,
        ok: bool,
        value: Option<Value>,
    },
    #[serde(rename = "mio_desktop_mobile_devices_changed")]
    DevicesChanged,
    #[serde(rename = "mio_desktop_relay_status")]
    RelayStatus { detail: Value },
    #[serde(rename = "mio_desktop_auth_progress")]
    AuthProgress { progress: Value },
    #[serde(rename = "mio_desktop_auth_changed")]
    AuthChanged,
    #[serde(rename = "mio_desktop_owner_notice")]
    OwnerNotice { notice: Value },
    #[serde(rename = "mio_desktop_open_window_in_background")]
    OpenWindowInBackground,
}

impl PairingPipe {
    pub fn send(
        self: &Arc<Self>,
        input: &mut impl Write,
        request: Value,
    ) -> Result<PendingPairingRequest, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let mut frame = serde_json::to_vec(&serde_json::json!({
            "type": "mio_desktop_pairing_request",
            "id": id,
            "request": request
        }))
        .map_err(|error| error.to_string())?;
        if frame.len() >= MAX_REQUEST_BYTES {
            return Err("Mobile pairing request is too large.".into());
        }
        frame.push(b'\n');
        let (sender, receiver) = oneshot::channel();
        {
            let mut pending = self
                .pending
                .lock()
                .map_err(|_| "Pairing pipe unavailable.")?;
            if pending.len() >= MAX_PENDING_REQUESTS {
                return Err("Too many mobile pairing requests.".into());
            }
            pending.insert(id, sender);
        }
        let request = PendingPairingRequest {
            pipe: self.clone(),
            id,
            receiver,
        };
        input
            .write_all(&frame)
            .map_err(|_| "Runtime input closed.")?;
        Ok(request)
    }

    pub fn receive(
        &self,
        line: &[u8],
        on_devices_changed: &impl Fn(),
        on_owner_notice: &impl Fn(&Value),
        on_main_event: &impl Fn(&str, &Value),
        on_open_window_in_background: &impl Fn(),
    ) {
        match serde_json::from_slice::<Frame>(line) {
            Ok(Frame::Reply { id, ok, value }) => {
                if let Ok(mut pending) = self.pending.lock() {
                    if let Some(sender) = pending.remove(&id) {
                        let reply = if ok {
                            Ok(value.unwrap_or(Value::Null))
                        } else {
                            Err("Mobile pairing request failed.".into())
                        };
                        let _ = sender.send(reply);
                    }
                }
            }
            Ok(Frame::DevicesChanged) => on_devices_changed(),
            Ok(Frame::RelayStatus { detail }) => on_main_event("mio:relay-status", &detail),
            Ok(Frame::AuthProgress { progress }) => on_main_event("mio:auth-progress", &progress),
            Ok(Frame::AuthChanged) => on_main_event("mio:auth-changed", &Value::Null),
            Ok(Frame::OwnerNotice { notice }) => on_owner_notice(&notice),
            Ok(Frame::OpenWindowInBackground) => on_open_window_in_background(),
            Err(_) => {}
        }
    }

    pub fn close(&self) {
        if let Ok(mut pending) = self.pending.lock() {
            pending.clear();
        }
    }
}

impl PendingPairingRequest {
    pub async fn receive(mut self, timeout: std::time::Duration) -> Reply {
        tokio::time::timeout(timeout, &mut self.receiver)
            .await
            .map_err(|_| "Mobile pairing request timed out.")?
            .map_err(|_| "Runtime output closed.")?
    }
}

impl Drop for PendingPairingRequest {
    fn drop(&mut self) {
        if let Ok(mut pending) = self.pipe.pending.lock() {
            pending.remove(&self.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn dispatches_open_window_in_background_frame() {
        let pipe = PairingPipe::default();
        let opened = AtomicUsize::new(0);
        pipe.receive(
            br#"{"type":"mio_desktop_open_window_in_background"}"#,
            &|| {},
            &|_| {},
            &|_, _| {},
            &|| {
                opened.fetch_add(1, Ordering::Relaxed);
            },
        );
        assert_eq!(opened.load(Ordering::Relaxed), 1);
    }
}
