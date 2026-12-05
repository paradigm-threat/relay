//! Cold-start render of the clevos shell tip (`relay-os/tips/clevos-home`): hook → layout → paint.

use relay_runtime::host::{host_fetch_object, Host, HostHandle};
use relay_runtime::value::Value;
use relay_runtime_desktop::layout::build_layout;
use relay_runtime_desktop::paint::Painter;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use taffy::prelude::Size;
use tiny_skia::Pixmap;

/// Serves tip files the way the embedded gateway does for `fetch('/apps.json')` / theme `src`.
struct TipDirHost(PathBuf);

impl Host for TipDirHost {
    fn fetch(&self, url: &str, _options: Option<&Value>) -> Result<Value, String> {
        Ok(match std::fs::read_to_string(self.0.join(url.trim_start_matches('/'))) {
            Ok(text) => host_fetch_object(true, 200.0, text, None),
            Err(_) => host_fetch_object(false, 404.0, "", None),
        })
    }

    fn navigate(&self, _path: &str) -> Result<(), String> {
        Ok(())
    }

    fn create_element(&self, tag: &str, props: &Value, children: &[Value]) -> Result<Value, String> {
        Ok(Value::Object(
            [
                ("type".to_string(), Value::String("element".into())),
                ("tag".to_string(), Value::String(tag.into())),
                ("props".to_string(), props.clone()),
                ("children".to_string(), Value::Array(children.to_vec())),
            ]
            .into_iter()
            .collect(),
        ))
    }

    fn load_module(&self, path: &str) -> Result<Value, String> {
        Err(format!("Module not found: {path}"))
    }
}

fn tip() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../relay-os/tips/clevos-home")
}

#[test]
fn clevos_home_hook_renders_and_paints_light_text_on_dark_shell() {
    let tip = tip();
    let read = |p: &str| std::fs::read_to_string(tip.join(p)).unwrap();
    let modules: HashMap<String, String> = ["Status", "Dock", "Wallpaper"]
        .iter()
        .map(|m| {
            let p = format!("hooks/client/chrome/{m}.jsx");
            (p.clone(), read(&p))
        })
        .collect();
    let host = Rc::new(RefCell::new(TipDirHost(tip.clone()))) as HostHandle;

    let r = relay_runtime_desktop::verify_hook_render(
        &read("hooks/client/get.jsx"),
        &read("hooks/client/theme.yaml"),
        modules,
        host,
    )
    .expect("clevos-home hook runs on the desktop runtime");
    relay_runtime_desktop::assert_text_contains(
        &r.text,
        &["CleverScript OS", "Notepad", "Movies", "Chat", "Finder", "Settings", "UTC"],
    )
    .unwrap_or_else(|e| panic!("{e}; got {:?}", r.text));
    assert!(!r.text.contains("Theme error") && !r.text.contains("[StyleContext]"), "{}", r.text);

    let layout = build_layout(r.vnode, Size { width: 1024.0, height: 768.0 });
    let mut pixmap = Pixmap::new(1024, 768).unwrap();
    Painter::default().paint_layout(&mut pixmap, &layout);
    if let Ok(dir) = std::env::var("CLEVOS_RENDER_PNG_DIR") {
        pixmap.save_png(PathBuf::from(dir).join("clevos-home-desktop.png")).unwrap();
    }

    let px = pixmap.pixel(1020, 760).unwrap();
    assert_eq!((px.red(), px.green(), px.blue()), (0x02, 0x06, 0x17), "slate-950 shell background fills the window");
    let light = pixmap
        .pixels()
        .iter()
        .filter(|p| p.red() > 200 && p.green() > 200 && p.blue() > 200)
        .count();
    assert!(light > 500, "expected light glyph pixels on the dark shell, got {light}");
}
