//! Desktop tip session: contained failures, live-reload last-good, and render-cost invariants.

use relay_runtime::containment::{contained_errors, ERROR_BANNER_ATTR};
use relay_runtime::host::{HostHandle, MockHost};
use relay_runtime::run_state::{consume_render_requested, invoke_handler};
use relay_runtime::vdom::{PropValue, VNode};
use relay_runtime_desktop::tip_session::{RELOAD_FAILED_TITLE, START_FAILED_TITLE};
use relay_runtime_desktop::{ReloadOutcome, TipBundle, TipSession};
use std::collections::HashMap;

const THEME: &str = "themes:\n  light:\n    selectors: {}\ncurrent_theme: light\n";

const COUNTER: &str = r#"
import { useState } from 'react'
export default function Shell() {
  const [n, setN] = useState(0)
  return (
    <div>
      <h1>clevos shell</h1>
      <button onClick={() => setN(n + 1)}>count {n}</button>
    </div>
  )
}
"#;

fn bundle(hook: &str, modules: &[(&str, &str)]) -> TipBundle {
    TipBundle {
        hook_source: hook.to_string(),
        theme_yaml: THEME.to_string(),
        modules: modules
            .iter()
            .map(|(p, s)| (p.to_string(), s.to_string()))
            .collect::<HashMap<_, _>>(),
    }
}

fn session(hook: &str, modules: &[(&str, &str)]) -> TipSession {
    TipSession::new(bundle(hook, modules), MockHost::new() as HostHandle)
}

fn text(s: &TipSession) -> String {
    s.view().expect("session always has something to show").text_content()
}

/// Host-level error panels (desktop style resolution drops `className`, so match the data attr).
fn count_panels(v: &VNode) -> usize {
    match v {
        VNode::Element { props, children, .. } => {
            let own = (props.contains_key("data-error-message") && !props.contains_key("data-error-boundary")) as usize;
            own + children.iter().map(count_panels).sum::<usize>()
        }
        _ => 0,
    }
}

fn has_banner(v: &VNode) -> bool {
    matches!(v, VNode::Element { props, .. } if props.contains_key(ERROR_BANNER_ATTR))
}

fn first_handler(v: &VNode) -> Option<u32> {
    match v {
        VNode::Element { props, children, .. } => props
            .get("onClick")
            .and_then(|p| if let PropValue::HandlerId(id) = p { Some(*id) } else { None })
            .or_else(|| children.iter().find_map(first_handler)),
        _ => None,
    }
}

fn click(s: &mut TipSession) {
    let id = first_handler(s.view().unwrap()).expect("button handler");
    invoke_handler(id).expect("handler runs");
    if consume_render_requested() {
        s.rerender();
    }
}

#[test]
fn start_parse_error_shows_readable_panel_instead_of_blank_window() {
    let mut s = session("export default function Shell() {\n  return <div>{</div>\n}\n", &[]);
    s.start();
    let t = text(&s);
    assert!(t.contains(START_FAILED_TITLE), "{t}");
    assert!(t.contains("Parse error: "), "{t}");
    assert!(t.contains('^'), "caret line under the bad column: {t}");
    assert_eq!(count_panels(s.view().unwrap()), 1);
    assert_eq!(s.stats().hook_runs, 0, "unparseable hook must not run");
}

#[test]
fn start_runtime_error_in_entry_shows_panel() {
    let mut s = session("export default function Shell() {\n  const f = 1\n  return f()\n}\n", &[]);
    s.start();
    let t = text(&s);
    assert!(t.contains(START_FAILED_TITLE) && t.contains("Not a function"), "{t}");
    assert!(s.error().is_some());
}

#[test]
fn broken_chrome_module_is_contained_in_its_slot() {
    let shell = r#"
import Dock from 'hooks/client/chrome/Dock.jsx'
export default function Shell() {
  return <div><h1>clevos shell</h1><Dock /><p>desktop</p></div>
}
"#;
    let mut s = session(
        shell,
        &[("hooks/client/chrome/Dock.jsx", "export default function Dock() {\n  return <nav>{</nav>\n}\n")],
    );
    s.start();
    let t = text(&s);
    assert!(t.contains("clevos shell") && t.contains("desktop"), "{t}");
    assert!(s.error().is_none(), "the shell rendered; only the Dock slot failed");
    let contained = s.contained();
    assert_eq!(contained.len(), 1, "{contained:?}");
    assert_eq!(contained[0].component, "Dock");
    assert!(contained[0].message.contains("hooks/client/chrome/Dock.jsx"), "{}", contained[0].message);
}

#[test]
fn live_reload_parse_error_keeps_last_good_without_rerunning_or_losing_state() {
    let mut s = session(COUNTER, &[]);
    s.start();
    click(&mut s);
    assert!(text(&s).contains("count 1"));
    let before = s.stats();

    let outcome = s.reload(bundle("export default function Shell( {\n", &[]));
    assert_eq!(outcome, ReloadOutcome::KeptLastGood);
    assert_eq!(s.stats(), before, "an unparseable edit must not run or reset the hook");
    let v = s.view().unwrap();
    assert!(has_banner(v));
    let t = v.text_content();
    assert!(t.contains(RELOAD_FAILED_TITLE) && t.contains("count 1"), "{t}");

    // The last-good tree stays interactive with its state.
    click(&mut s);
    let t = text(&s);
    assert!(t.contains("count 2"), "{t}");
    assert!(t.contains(RELOAD_FAILED_TITLE), "banner survives state re-renders: {t}");
}

#[test]
fn repeated_failed_reloads_replace_the_banner_instead_of_stacking() {
    let mut s = session(COUNTER, &[]);
    s.start();
    for i in 0..3 {
        s.reload(bundle(&format!("export default function Shell( {{ // edit {i}\n"), &[]));
    }
    let v = s.view().unwrap();
    assert_eq!(count_panels(v), 1);
    assert_eq!(v.text_content().matches(RELOAD_FAILED_TITLE).count(), 1);
}

#[test]
fn live_reload_runtime_error_restores_last_good_with_one_extra_run() {
    let mut s = session(COUNTER, &[]);
    s.start();
    let before = s.stats();

    let outcome = s.reload(bundle("export default function Shell() {\n  const f = 1\n  return f()\n}\n", &[]));
    assert_eq!(outcome, ReloadOutcome::KeptLastGood);
    let after = s.stats();
    assert_eq!(after.hook_runs - before.hook_runs, 2, "failed attempt + one last-good restore");
    let t = text(&s);
    assert!(t.contains("clevos shell") && t.contains(RELOAD_FAILED_TITLE) && t.contains("Not a function"), "{t}");

    click(&mut s);
    assert!(text(&s).contains("count 1"), "restored tree must be clickable");
}

#[test]
fn successful_reload_clears_banner_and_applies_new_tip() {
    let mut s = session(COUNTER, &[]);
    s.start();
    s.reload(bundle("export default function Shell( {\n", &[]));
    assert!(s.error().is_some());

    let fixed = COUNTER.replace("clevos shell", "clevos shell v2");
    assert_eq!(s.reload(bundle(&fixed, &[])), ReloadOutcome::Applied);
    let v = s.view().unwrap();
    assert!(!has_banner(v));
    assert!(v.text_content().contains("clevos shell v2"));
    assert!(s.error().is_none());
    assert!(contained_errors(v).is_empty());
}

#[test]
fn reload_recovers_from_a_failed_start() {
    let mut s = session("export default function Shell( {\n", &[]);
    s.start();
    assert!(text(&s).contains(START_FAILED_TITLE));
    assert_eq!(s.reload(bundle(COUNTER, &[])), ReloadOutcome::Applied);
    assert!(text(&s).contains("count 0"));
}

#[test]
fn state_rerenders_never_reset_the_session() {
    let mut s = session(COUNTER, &[]);
    s.start();
    for _ in 0..5 {
        click(&mut s);
    }
    assert!(text(&s).contains("count 5"));
    let stats = s.stats();
    assert_eq!(stats.session_resets, 1, "only start resets: {stats:?}");
    assert_eq!(stats.hook_runs, 6, "one run per state change: {stats:?}");
}

#[test]
fn error_panel_paints_visible_text_on_the_desktop_surface() {
    use relay_runtime_desktop::layout::build_layout;
    use relay_runtime_desktop::paint::Painter;
    use taffy::prelude::Size;

    let mut s = session("export default function Shell() {\n  return <div>{</div>\n}\n", &[]);
    s.start();
    let layout = build_layout(s.view().unwrap().clone(), Size { width: 800.0, height: 600.0 });
    let mut pixmap = tiny_skia::Pixmap::new(800, 600).unwrap();
    Painter::default().paint_layout(&mut pixmap, &layout);

    let px = pixmap.pixels();
    let panel_bg = px.iter().filter(|p| (p.red(), p.green(), p.blue()) == (0x2a, 0x0f, 0x0f)).count();
    // Panel text is light red/pink on the dark panel: high red, clearly brighter than the background.
    let glyph = px.iter().filter(|p| p.red() > 0xc0 && p.green() > 0x70 && p.green() < 0xe0 && p.blue() < 0xe0).count();
    assert!(panel_bg > 2_000, "panel background must be painted, got {panel_bg}");
    assert!(glyph > 200, "panel text must be painted, got {glyph} glyph pixels");
}

#[test]
fn verify_reports_contained_slots() {
    let shell = "import Dock from 'Dock.jsx'\nexport default function Shell() {\n  return <div>shell<Dock /></div>\n}\n";
    let modules = HashMap::from([("Dock.jsx".to_string(), "export default function Dock( {\n".to_string())]);
    let r = relay_runtime_desktop::verify_hook_render(shell, THEME, modules, MockHost::new() as HostHandle)
        .expect("render succeeds around the broken slot");
    assert!(r.text.contains("shell"));
    assert_eq!(r.contained.len(), 1);
    assert_eq!(r.contained[0].component, "Dock");
}
