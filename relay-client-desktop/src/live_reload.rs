//! Phase 12 live reload: watch the checkout working tree and re-run the tip in the open window.
//!
//! The embedded gateway serves committed HEAD only, so live edits are read straight from disk.
//! Polls mtimes (no inotify dependency); a change is debounced, rebuilt into a [`TipBundle`],
//! and sent to the window, which keeps the last-good tip if the new one fails.

use relay_runtime_desktop::{TipBundle, TipReloader};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const POLL: Duration = Duration::from_millis(400);
const DEBOUNCE: Duration = Duration::from_millis(120);

pub fn spawn(checkout: PathBuf, hook_path: String, fallback_theme: String, reloader: TipReloader) {
    let mut watch = vec![checkout.join("hooks")];
    if let Ok(overlay) = std::env::var("CLEVOS_SHELL_OVERLAY") {
        watch.push(PathBuf::from(overlay));
    }
    std::thread::Builder::new()
        .name("clevos-live-reload".into())
        .spawn(move || {
            tracing::info!(?watch, "live reload: watching tip working tree");
            let mut last = fingerprint(&watch);
            loop {
                std::thread::sleep(POLL);
                let now = fingerprint(&watch);
                if now == last {
                    continue;
                }
                std::thread::sleep(DEBOUNCE);
                last = fingerprint(&watch);
                match bundle_from_disk(&checkout, &hook_path, &fallback_theme) {
                    Ok(bundle) => {
                        tracing::info!(modules = bundle.modules.len(), "live reload: tip changed");
                        if !reloader.reload(bundle) {
                            return;
                        }
                    }
                    Err(e) => tracing::warn!("live reload: {e}"),
                }
            }
        })
        .expect("spawn live reload thread");
}

pub fn bundle_from_disk(checkout: &Path, hook_path: &str, fallback_theme: &str) -> anyhow::Result<TipBundle> {
    let read = |p: &str| std::fs::read_to_string(checkout.join(p.trim_start_matches("./").trim_start_matches('/')));
    let hook_source = read(hook_path)?;
    let theme_yaml = read("hooks/client/theme.yaml").unwrap_or_else(|_| fallback_theme.to_string());
    let modules = crate::collect_modules(&hook_source, |p| read(p).ok());
    Ok(TipBundle { hook_source, theme_yaml, modules })
}

fn fingerprint(roots: &[PathBuf]) -> Vec<(PathBuf, SystemTime, u64)> {
    let mut out = Vec::new();
    let mut stack: Vec<PathBuf> = roots.iter().filter(|p| p.exists()).cloned().collect();
    while let Some(p) = stack.pop() {
        let Ok(meta) = std::fs::metadata(&p) else { continue };
        if meta.is_dir() {
            if let Ok(rd) = std::fs::read_dir(&p) {
                stack.extend(rd.flatten().map(|e| e.path()));
            }
        } else {
            out.push((p, meta.modified().unwrap_or(SystemTime::UNIX_EPOCH), meta.len()));
        }
    }
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundle_follows_root_relative_imports_from_disk() {
        let dir = std::env::temp_dir().join(format!("clevos-live-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("hooks/client/chrome")).unwrap();
        std::fs::write(
            dir.join("hooks/client/get.jsx"),
            "import React from 'react'\nimport Dock from 'hooks/client/chrome/Dock.jsx'\n",
        )
        .unwrap();
        std::fs::write(dir.join("hooks/client/chrome/Dock.jsx"), "export default () => null\n").unwrap();

        let b = bundle_from_disk(&dir, "hooks/client/get.jsx", "fallback").unwrap();
        assert!(b.hook_source.contains("Dock"));
        assert_eq!(b.theme_yaml, "fallback");
        assert!(b.modules.contains_key("hooks/client/chrome/Dock.jsx"));

        let before = fingerprint(&[dir.join("hooks")]);
        std::fs::write(dir.join("hooks/client/chrome/Dock.jsx"), "export default () => 'changed'\n").unwrap();
        assert_ne!(before, fingerprint(&[dir.join("hooks")]));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
