//! clevos Inbox core — shared by OS binary and WASM custom element.

use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

/// One mailbox message (MCP / relay-ops shape).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct InboxMessage {
    pub id: String,
    #[serde(default)]
    pub subject: String,
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub to: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub unread: bool,
    #[serde(default)]
    pub body: String,
    /// Mailbox / domain / host key used for box chips (`origin` or recipient domain).
    #[serde(default)]
    pub origin: String,
    #[serde(default, rename = "box")]
    pub box_name: String,
    #[serde(default)]
    pub host: String,
}

impl InboxMessage {
    /// Prefer explicit origin / box / host; else recipient domain from `to`.
    pub fn box_key(&self) -> String {
        let o = self.origin.trim();
        if !o.is_empty() {
            return o.to_string();
        }
        let b = self.box_name.trim();
        if !b.is_empty() {
            return b.to_string();
        }
        let h = self.host.trim();
        if !h.is_empty() {
            return h.to_string();
        }
        recipient_domain(&self.to)
    }
}

/// Group recipient-domain (or explicit origin) like relay-ops Fleet Inbox.
pub fn recipient_domain(to: &str) -> String {
    let s = to.trim();
    if let Some(at) = s.rfind('@') {
        let rest = &s[at + 1..];
        let host: String = rest
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
            .collect();
        let host = host.trim_end_matches(['>', ',', ';', ' ', '\t']);
        if host.contains('.') && host.len() >= 3 {
            return host.to_ascii_lowercase();
        }
    }
    "(other)".into()
}

/// Filter for read/unread/all.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StatusFilter {
    All,
    Unread,
    Read,
}

impl StatusFilter {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "unread" => Self::Unread,
            "read" => Self::Read,
            _ => Self::All,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Unread => "unread",
            Self::Read => "read",
        }
    }
}

/// Shared inbox state: messages, filters, selection, dirty flags.
#[derive(Clone, Debug)]
pub struct InboxState {
    messages: Vec<InboxMessage>,
    status_filter: StatusFilter,
    /// `"all"` or a box/origin key.
    box_filter: String,
    selected_id: Option<String>,
    /// List payload changed since last paint/save.
    dirty: bool,
    /// Selected body / reader pane needs refresh.
    reader_dirty: bool,
    host: String,
}

impl Default for InboxState {
    fn default() -> Self {
        Self::new()
    }
}

impl InboxState {
    pub fn new() -> Self {
        Self {
            messages: Vec::new(),
            status_filter: StatusFilter::All,
            box_filter: "all".into(),
            selected_id: None,
            dirty: false,
            reader_dirty: false,
            host: String::new(),
        }
    }

    pub fn host(&self) -> &str {
        &self.host
    }

    pub fn set_host(&mut self, host: impl Into<String>) {
        self.host = host.into();
    }

    pub fn is_dirty(&self) -> bool {
        self.dirty
    }

    pub fn is_reader_dirty(&self) -> bool {
        self.reader_dirty
    }

    pub fn mark_clean(&mut self) {
        self.dirty = false;
        self.reader_dirty = false;
    }

    pub fn status_filter(&self) -> StatusFilter {
        self.status_filter
    }

    pub fn set_status_filter(&mut self, filter: StatusFilter) {
        if self.status_filter != filter {
            self.status_filter = filter;
            self.dirty = true;
        }
    }

    pub fn box_filter(&self) -> &str {
        &self.box_filter
    }

    pub fn set_box_filter(&mut self, box_id: impl Into<String>) {
        let box_id = box_id.into();
        if self.box_filter != box_id {
            self.box_filter = box_id;
            self.dirty = true;
        }
    }

    pub fn selected_id(&self) -> Option<&str> {
        self.selected_id.as_deref()
    }

    pub fn set_selected_id(&mut self, id: Option<String>) {
        if self.selected_id != id {
            self.selected_id = id;
            self.reader_dirty = true;
            self.dirty = true;
        }
    }

    pub fn messages(&self) -> &[InboxMessage] {
        &self.messages
    }

    pub fn set_messages(&mut self, messages: Vec<InboxMessage>) {
        self.messages = messages;
        if let Some(sel) = self.selected_id.clone() {
            if !self.messages.iter().any(|m| m.id == sel) {
                self.selected_id = None;
                self.reader_dirty = true;
            }
        }
        self.dirty = true;
    }

    pub fn replace_from_json(&mut self, json: &str) -> Result<(), String> {
        let parsed: serde_json::Value =
            serde_json::from_str(json).map_err(|e| format!("json: {e}"))?;
        let (msgs, host) = parse_mail_payload(&parsed)?;
        if let Some(h) = host {
            self.host = h;
        }
        self.set_messages(msgs);
        Ok(())
    }

    pub fn filtered(&self) -> Vec<&InboxMessage> {
        self.messages
            .iter()
            .filter(|m| match self.status_filter {
                StatusFilter::All => true,
                StatusFilter::Unread => m.unread,
                StatusFilter::Read => !m.unread,
            })
            .filter(|m| {
                self.box_filter == "all" || m.box_key() == self.box_filter
            })
            .collect()
    }

    pub fn unread_count(&self) -> usize {
        self.messages.iter().filter(|m| m.unread).count()
    }

    /// Unique box keys present in the current list (sorted).
    pub fn box_keys(&self) -> Vec<String> {
        let mut keys: Vec<String> = self
            .messages
            .iter()
            .map(|m| m.box_key())
            .filter(|k| !k.is_empty())
            .collect();
        keys.sort();
        keys.dedup();
        keys
    }

    pub fn mark_read_local(&mut self, id: &str) -> bool {
        let mut found = false;
        for m in &mut self.messages {
            if m.id == id {
                if m.unread {
                    m.unread = false;
                    self.dirty = true;
                }
                found = true;
                break;
            }
        }
        found
    }

    pub fn mark_all_read_local(&mut self) {
        let mut any = false;
        for m in &mut self.messages {
            if m.unread {
                m.unread = false;
                any = true;
            }
        }
        if any {
            self.dirty = true;
        }
    }

    pub fn selected_message(&self) -> Option<&InboxMessage> {
        let id = self.selected_id.as_deref()?;
        self.messages.iter().find(|m| m.id == id)
    }

    pub fn set_selected_body(&mut self, body: impl Into<String>) {
        let Some(id) = self.selected_id.clone() else {
            return;
        };
        if let Some(m) = self.messages.iter_mut().find(|m| m.id == id) {
            m.body = body.into();
            self.reader_dirty = true;
            self.dirty = true;
        }
    }

    pub fn status_line(&self) -> String {
        let n = self.messages.len();
        let u = self.unread_count();
        let filt = self.filtered().len();
        format!(
            "{} · {} msg · {} unread · showing {}{}",
            if self.dirty { "Updated" } else { "Ready" },
            n,
            u,
            filt,
            if self.host.is_empty() {
                String::new()
            } else {
                format!(" · {}", self.host)
            }
        )
    }
}

fn parse_mail_payload(
    parsed: &serde_json::Value,
) -> Result<(Vec<InboxMessage>, Option<String>), String> {
    let mail = parsed.get("mail").unwrap_or(parsed);
    let host = parsed
        .get("host")
        .or_else(|| parsed.get("mx"))
        .or_else(|| mail.get("host"))
        .or_else(|| mail.get("mx"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let list = mail
        .get("messages")
        .cloned()
        .or_else(|| {
            if mail.is_array() {
                Some(mail.clone())
            } else {
                None
            }
        })
        .or_else(|| parsed.get("messages").cloned())
        .unwrap_or_else(|| serde_json::Value::Array(vec![]));

    let arr = list
        .as_array()
        .ok_or_else(|| "messages must be an array".to_string())?;

    let default_host = host.clone().unwrap_or_default();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let mut msg: InboxMessage =
            serde_json::from_value(item.clone()).map_err(|e| format!("message: {e}"))?;
        if msg.host.is_empty() && !default_host.is_empty() {
            msg.host = default_host.clone();
        }
        if msg.id.is_empty() {
            continue;
        }
        out.push(msg);
    }
    Ok((out, host))
}

/// WASM / JS surface for `<clevos-inbox>`.
#[wasm_bindgen]
pub struct InboxWasm {
    inner: InboxState,
}

#[wasm_bindgen]
impl InboxWasm {
    #[wasm_bindgen(constructor)]
    pub fn new() -> InboxWasm {
        #[cfg(target_arch = "wasm32")]
        console_error_panic_hook::set_once();
        InboxWasm {
            inner: InboxState::new(),
        }
    }

    #[wasm_bindgen(js_name = setMessagesJson)]
    pub fn set_messages_json(&mut self, json: String) -> bool {
        match self.inner.replace_from_json(&json) {
            Ok(()) => true,
            Err(e) => {
                let _ = e;
                false
            }
        }
    }

    #[wasm_bindgen(js_name = getMessagesJson)]
    pub fn get_messages_json(&self) -> String {
        serde_json::to_string(&self.inner.messages()).unwrap_or_else(|_| "[]".into())
    }

    #[wasm_bindgen(js_name = getFilteredJson)]
    pub fn get_filtered_json(&self) -> String {
        let rows: Vec<&InboxMessage> = self.inner.filtered();
        serde_json::to_string(&rows).unwrap_or_else(|_| "[]".into())
    }

    #[wasm_bindgen(js_name = getBoxKeysJson)]
    pub fn get_box_keys_json(&self) -> String {
        serde_json::to_string(&self.inner.box_keys()).unwrap_or_else(|_| "[]".into())
    }

    #[wasm_bindgen(js_name = setStatusFilter)]
    pub fn set_status_filter(&mut self, filter: String) {
        self.inner
            .set_status_filter(StatusFilter::parse(&filter));
    }

    #[wasm_bindgen(js_name = getStatusFilter)]
    pub fn get_status_filter(&self) -> String {
        self.inner.status_filter().as_str().to_string()
    }

    #[wasm_bindgen(js_name = setBoxFilter)]
    pub fn set_box_filter(&mut self, box_id: String) {
        self.inner.set_box_filter(box_id);
    }

    #[wasm_bindgen(js_name = getBoxFilter)]
    pub fn get_box_filter(&self) -> String {
        self.inner.box_filter().to_string()
    }

    #[wasm_bindgen(js_name = setSelectedId)]
    pub fn set_selected_id(&mut self, id: Option<String>) {
        self.inner.set_selected_id(id.filter(|s| !s.is_empty()));
    }

    #[wasm_bindgen(js_name = getSelectedId)]
    pub fn get_selected_id(&self) -> Option<String> {
        self.inner.selected_id().map(|s| s.to_string())
    }

    #[wasm_bindgen(js_name = getSelectedJson)]
    pub fn get_selected_json(&self) -> String {
        match self.inner.selected_message() {
            Some(m) => serde_json::to_string(m).unwrap_or_else(|_| "null".into()),
            None => "null".into(),
        }
    }

    #[wasm_bindgen(js_name = setSelectedBody)]
    pub fn set_selected_body(&mut self, body: String) {
        self.inner.set_selected_body(body);
    }

    #[wasm_bindgen(js_name = markReadLocal)]
    pub fn mark_read_local(&mut self, id: String) -> bool {
        self.inner.mark_read_local(&id)
    }

    #[wasm_bindgen(js_name = markAllReadLocal)]
    pub fn mark_all_read_local(&mut self) {
        self.inner.mark_all_read_local();
    }

    #[wasm_bindgen(js_name = unreadCount)]
    pub fn unread_count(&self) -> usize {
        self.inner.unread_count()
    }

    #[wasm_bindgen(js_name = isDirty)]
    pub fn is_dirty(&self) -> bool {
        self.inner.is_dirty()
    }

    #[wasm_bindgen(js_name = isReaderDirty)]
    pub fn is_reader_dirty(&self) -> bool {
        self.inner.is_reader_dirty()
    }

    #[wasm_bindgen(js_name = markClean)]
    pub fn mark_clean(&mut self) {
        self.inner.mark_clean();
    }

    #[wasm_bindgen(js_name = getHost)]
    pub fn get_host(&self) -> String {
        self.inner.host().to_string()
    }

    #[wasm_bindgen(js_name = setHost)]
    pub fn set_host(&mut self, host: String) {
        self.inner.set_host(host);
    }

    #[wasm_bindgen(js_name = statusLine)]
    pub fn status_line(&self) -> String {
        self.inner.status_line()
    }
}

impl Default for InboxWasm {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_unread_and_box() {
        let mut s = InboxState::new();
        s.set_messages(vec![
            InboxMessage {
                id: "1".into(),
                subject: "a".into(),
                to: "ops@clevertree.net".into(),
                unread: true,
                ..Default::default()
            },
            InboxMessage {
                id: "2".into(),
                subject: "b".into(),
                to: "hi@example.com".into(),
                unread: false,
                ..Default::default()
            },
        ]);
        assert_eq!(s.box_keys(), vec!["clevertree.net", "example.com"]);
        s.set_status_filter(StatusFilter::Unread);
        assert_eq!(s.filtered().len(), 1);
        s.set_box_filter("example.com");
        assert_eq!(s.filtered().len(), 0);
        s.set_status_filter(StatusFilter::All);
        assert_eq!(s.filtered().len(), 1);
    }

    #[test]
    fn replace_from_mail_envelope() {
        let mut s = InboxState::new();
        let ok = s
            .replace_from_json(
                r#"{"ok":true,"mail":{"host":"pub1","messages":[{"id":"x","subject":"hi","unread":true,"to":"a@b.co"}]}}"#,
            )
            .is_ok();
        assert!(ok);
        assert_eq!(s.messages().len(), 1);
        assert_eq!(s.host(), "pub1");
        assert_eq!(s.unread_count(), 1);
    }
}
