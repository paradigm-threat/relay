//! Window-free tip state for the desktop shell: runs the hook, keeps the last-good tree,
//! and turns failures that escape CleverScript's own containment into readable panels.
//!
//! Inside a render the runtime already contains errors per JSX child, per component, and per
//! import (see `relay_runtime::containment`). What reaches this layer is the entry hook failing
//! as a whole: its own parse error, or its default export throwing. Then:
//! - on start, the window shows a `relay-hook-error` panel instead of a blank surface;
//! - on live reload, the last-good tree stays up under a banner. An entry parse error is caught
//!   before the hook runs, so hook state and handlers are untouched;
//! - the banner persists across state re-renders until a reload succeeds.

use crate::app::TipBundle;
use crate::hook::run_hook_to_vnode_stable;
use relay_runtime::containment::{
    contained_errors, hook_error_vnode, readable_error, with_error_banner, ContainedError,
};
use relay_runtime::host::HostHandle;
use relay_runtime::style_resolve::{resolve_vnode_styles, Platform};
use relay_runtime::vdom::VNode;

pub const START_FAILED_TITLE: &str = "Hook error";
pub const RELOAD_FAILED_TITLE: &str = "Live reload failed — showing last good render";
pub const RENDER_FAILED_TITLE: &str = "Render failed — showing last good render";

/// Counters for render-cost regression tests.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RenderStats {
    /// Hook executions (each may include several useEffect/setState passes).
    pub hook_runs: usize,
    /// Runs that discarded hook state (start / reload).
    pub session_resets: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReloadOutcome {
    Applied,
    KeptLastGood,
}

pub struct TipSession {
    bundle: TipBundle,
    host: HostHandle,
    view: Option<VNode>,
    has_good: bool,
    error: Option<String>,
    sticky_banner: Option<VNode>,
    stats: RenderStats,
}

impl TipSession {
    pub fn new(bundle: TipBundle, host: HostHandle) -> Self {
        Self {
            bundle,
            host,
            view: None,
            has_good: false,
            error: None,
            sticky_banner: None,
            stats: RenderStats::default(),
        }
    }

    /// Tree to lay out: the tip, the last-good tip under a banner, or an error panel.
    pub fn view(&self) -> Option<&VNode> {
        self.view.as_ref()
    }

    /// Message of the failure currently on screen, if any.
    pub fn error(&self) -> Option<&str> {
        self.error.as_deref()
    }

    pub fn stats(&self) -> RenderStats {
        self.stats
    }

    /// Component slots the runtime contained in the current view.
    pub fn contained(&self) -> Vec<ContainedError> {
        self.view.as_ref().map(contained_errors).unwrap_or_default()
    }

    /// First render with fresh hook state.
    pub fn start(&mut self) {
        self.sticky_banner = None;
        if let Err(e) = relay_runtime::parse(&self.bundle.hook_source) {
            self.fail(START_FAILED_TITLE, readable_error(&e), false);
            return;
        }
        match self.run(true) {
            Ok(v) => self.show(v),
            Err(e) => self.fail(START_FAILED_TITLE, e, false),
        }
        self.log_contained();
    }

    /// Re-run after a handler or effect requested it; hook state is kept.
    pub fn rerender(&mut self) {
        if !self.has_good {
            return;
        }
        match self.run(false) {
            Ok(v) => {
                let v = match self.sticky_banner.clone() {
                    Some(panel) => with_error_banner(v, panel),
                    None => v,
                };
                self.view = Some(v);
            }
            Err(e) => self.fail(RENDER_FAILED_TITLE, e, true),
        }
    }

    /// Swap in an edited tip. On failure the previous tip keeps running under a banner.
    pub fn reload(&mut self, bundle: TipBundle) -> ReloadOutcome {
        if let Err(e) = relay_runtime::parse(&bundle.hook_source) {
            self.fail_sticky(readable_error(&e));
            return ReloadOutcome::KeptLastGood;
        }
        let last_good = std::mem::replace(&mut self.bundle, bundle);
        match self.run(true) {
            Ok(v) => {
                self.sticky_banner = None;
                self.show(v);
                self.log_contained();
                ReloadOutcome::Applied
            }
            Err(e) => {
                self.bundle = last_good;
                // The failed attempt reset hook state and handler ids; re-run the old tip so the
                // tree on screen is clickable again.
                if self.has_good {
                    match self.run(true) {
                        Ok(v) => self.view = Some(v),
                        Err(_) => self.has_good = false,
                    }
                }
                self.fail_sticky(e);
                ReloadOutcome::KeptLastGood
            }
        }
    }

    fn run(&mut self, reset: bool) -> Result<VNode, String> {
        self.stats.hook_runs += 1;
        if reset {
            self.stats.session_resets += 1;
        }
        run_hook_to_vnode_stable(
            &self.bundle.hook_source,
            self.host.clone(),
            &self.bundle.theme_yaml,
            self.bundle.modules.clone(),
            reset,
        )
        .map(|r| r.vnode)
    }

    fn show(&mut self, v: VNode) {
        self.view = Some(v);
        self.has_good = true;
        self.error = None;
    }

    fn fail_sticky(&mut self, message: String) {
        let panel = self.panel(RELOAD_FAILED_TITLE, &message);
        self.sticky_banner = Some(panel.clone());
        self.show_failure(panel, message, true);
    }

    fn fail(&mut self, title: &str, message: String, keep_last_good: bool) {
        let panel = self.panel(title, &message);
        self.show_failure(panel, message, keep_last_good);
    }

    fn show_failure(&mut self, panel: VNode, message: String, keep_last_good: bool) {
        tracing::warn!("tip failed: {message}");
        self.view = match self.view.take() {
            Some(good) if keep_last_good && self.has_good => Some(with_error_banner(good, panel)),
            _ => Some(panel),
        };
        self.error = Some(message);
    }

    fn panel(&self, title: &str, message: &str) -> VNode {
        resolve_vnode_styles(
            hook_error_vnode(title, message),
            &self.bundle.theme_yaml,
            Platform::Desktop,
            1.0,
            1.0,
            Some("light"),
            false,
        )
        .0
    }

    fn log_contained(&self) {
        for e in self.contained() {
            tracing::warn!(component = %e.component, "contained: {}", e.message);
        }
    }
}
