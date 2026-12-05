//! clevos Notepad core — shared by OS binary and WASM custom element.

use wasm_bindgen::prelude::*;

/// Simple text buffer with light undo (last N snapshots).
#[derive(Clone, Debug)]
pub struct NotepadBuffer {
    text: String,
    undo: Vec<String>,
    redo: Vec<String>,
    dirty: bool,
}

impl Default for NotepadBuffer {
    fn default() -> Self {
        Self::new()
    }
}

impl NotepadBuffer {
    pub fn new() -> Self {
        Self {
            text: String::new(),
            undo: Vec::new(),
            redo: Vec::new(),
            dirty: false,
        }
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn is_dirty(&self) -> bool {
        self.dirty
    }

    pub fn set_text(&mut self, value: impl Into<String>) {
        let value = value.into();
        if value == self.text {
            return;
        }
        self.undo.push(self.text.clone());
        if self.undo.len() > 64 {
            self.undo.remove(0);
        }
        self.redo.clear();
        self.text = value;
        self.dirty = true;
    }

    pub fn clear(&mut self) {
        self.set_text(String::new());
    }

    pub fn undo(&mut self) -> bool {
        match self.undo.pop() {
            Some(prev) => {
                self.redo.push(self.text.clone());
                self.text = prev;
                self.dirty = true;
                true
            }
            None => false,
        }
    }

    pub fn redo(&mut self) -> bool {
        match self.redo.pop() {
            Some(next) => {
                self.undo.push(self.text.clone());
                self.text = next;
                self.dirty = true;
                true
            }
            None => false,
        }
    }

    pub fn mark_saved(&mut self) {
        self.dirty = false;
    }

    pub fn char_count(&self) -> usize {
        self.text.chars().count()
    }

    pub fn line_count(&self) -> usize {
        if self.text.is_empty() {
            1
        } else {
            self.text.lines().count().max(1)
        }
    }
}

/// WASM / JS surface for `<clevos-notepad>`.
#[wasm_bindgen]
pub struct NotepadWasm {
    inner: NotepadBuffer,
}

#[wasm_bindgen]
impl NotepadWasm {
    #[wasm_bindgen(constructor)]
    pub fn new() -> NotepadWasm {
        #[cfg(target_arch = "wasm32")]
        console_error_panic_hook::set_once();
        NotepadWasm {
            inner: NotepadBuffer::new(),
        }
    }

    #[wasm_bindgen(js_name = getText)]
    pub fn get_text(&self) -> String {
        self.inner.text().to_string()
    }

    #[wasm_bindgen(js_name = setText)]
    pub fn set_text(&mut self, value: String) {
        self.inner.set_text(value);
    }

    pub fn clear(&mut self) {
        self.inner.clear();
    }

    pub fn undo(&mut self) -> bool {
        self.inner.undo()
    }

    pub fn redo(&mut self) -> bool {
        self.inner.redo()
    }

    #[wasm_bindgen(js_name = isDirty)]
    pub fn is_dirty(&self) -> bool {
        self.inner.is_dirty()
    }

    #[wasm_bindgen(js_name = markSaved)]
    pub fn mark_saved(&mut self) {
        self.inner.mark_saved();
    }

    #[wasm_bindgen(js_name = charCount)]
    pub fn char_count(&self) -> usize {
        self.inner.char_count()
    }

    #[wasm_bindgen(js_name = lineCount)]
    pub fn line_count(&self) -> usize {
        self.inner.line_count()
    }

    #[wasm_bindgen(js_name = statusLine)]
    pub fn status_line(&self) -> String {
        format!(
            "{} · {} chars · {} lines{}",
            if self.inner.is_dirty() {
                "Edited"
            } else {
                "Ready"
            },
            self.inner.char_count(),
            self.inner.line_count(),
            ""
        )
    }
}

impl Default for NotepadWasm {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn undo_redo() {
        let mut b = NotepadBuffer::new();
        b.set_text("a");
        b.set_text("ab");
        assert!(b.undo());
        assert_eq!(b.text(), "a");
        assert!(b.redo());
        assert_eq!(b.text(), "ab");
    }
}
