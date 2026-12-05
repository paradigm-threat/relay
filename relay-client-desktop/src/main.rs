mod embedded_server;
mod git_mirror;
mod http_host;
mod ipfs_kubo;
mod live_reload;
mod verify;

use anyhow::{Context, Result};
use clap::Parser;
use relay_runtime::host::HostHandle;
use relay_runtime_desktop::{run_desktop_window_live, TipBundle};
use std::collections::HashMap;
use std::path::PathBuf;

use embedded_server::EmbeddedRelayServer;
use git_mirror::GitMirror;
use http_host::RelayHttpHost;
use verify::{verify_local_repo, VerifyOptions};

#[derive(Parser, Debug)]
#[command(name = "relay-client-desktop", about = "Relay desktop client")]
struct Args {
    /// Local git checkout path (e.g. ~/dev/fan-edits)
    #[arg(long)]
    repo: Option<PathBuf>,

    /// Remote relay base URL (e.g. https://fan-edits.node.example)
    #[arg(long)]
    remote: Option<String>,

    /// Headless verify: mirror + embedded server + hook render (no window)
    #[arg(long)]
    verify: bool,

    /// Render manifest for --verify
    #[arg(long)]
    manifest: Option<PathBuf>,

    /// Repo name for Host header
    #[arg(long, default_value = "fan-edits")]
    repo_name: String,

    /// Branch
    #[arg(long, default_value = "main")]
    branch: String,

    /// Client GET hook path
    #[arg(long, default_value = "hooks/client/get.jsx")]
    hook_path: String,

    /// Force-enable Kubo (legacy; IPFS is on by default)
    #[arg(long)]
    ipfs: bool,

    /// Disable Kubo sidecar / IPFS gateway env (overrides default-on)
    #[arg(long)]
    no_ipfs: bool,

    /// Re-run the tip in-window when working-tree hooks change (--repo only; also CLEVOS_LIVE=1)
    #[arg(long)]
    live: bool,
}

fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    let args = Args::parse();

    if args.verify {
        let checkout = args
            .repo
            .clone()
            .context("--verify requires --repo PATH")?;
        let manifest = args.manifest.or_else(|| {
            let fixture =
                PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/catalog/render-manifest.json");
            if fixture.is_file() && checkout.ends_with("fixtures/catalog") {
                Some(fixture)
            } else {
                None
            }
        });
        verify_local_repo(&VerifyOptions {
            checkout,
            hook_path: Some(args.hook_path),
            manifest_path: manifest,
            branch: Some(args.branch),
        })?;
        eprintln!("verify: OK");
        return Ok(());
    }

    let (base_url, repo_name, branch, host_handle): (String, String, String, HostHandle) =
        if let Some(checkout) = &args.repo {
            git_mirror::ensure_is_git_repo(checkout)?;
            git_mirror::warn_if_dirty(checkout)?;
            // clevos: IPFS on by default; --no-ipfs or RELAY_DESKTOP_IPFS=0 disables
            let ipfs_on = if args.ipfs {
                true
            } else {
                ipfs_kubo::IpfsSidecar::want_enabled(true, args.no_ipfs)
            };
            let ipfs_sidecar = ipfs_kubo::IpfsSidecar::ensure(ipfs_on)?;
            if let Some(sidecar) = ipfs_sidecar {
                Box::leak(Box::new(sidecar));
            }
            let ipfs_env: Vec<(String, String)> = if ipfs_on {
                ipfs_kubo::IpfsSidecar::gateway_env()
            } else {
                Vec::new()
            };
            let ipfs_env_refs: Vec<(&str, &str)> =
                ipfs_env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
            let mirror = GitMirror::ensure(checkout)?;
            let gateway_repo_path = mirror.repo_path_for_gateway();
            let server = EmbeddedRelayServer::start(
                &gateway_repo_path,
                &mirror.repo_name,
                &mirror.branch,
                &ipfs_env_refs,
            )?;
            let base = server.base_url.clone();
            let rn = server.repo_name.clone();
            let br = server.branch.clone();
            let host =
                RelayHttpHost::with_checkout(&base, &rn, &br, Some(checkout.clone())) as HostHandle;
            Box::leak(Box::new(server));
            (base, rn, br, host)
        } else if let Some(remote) = &args.remote {
            let host = RelayHttpHost::new(remote, &args.repo_name, &args.branch) as HostHandle;
            (
                remote.clone(),
                args.repo_name.clone(),
                args.branch.clone(),
                host,
            )
        } else {
            anyhow::bail!("pass --repo PATH or --remote URL");
        };

    let hook_source = http_get_text(&base_url, &repo_name, &branch, &args.hook_path)?;
    let theme_yaml = http_get_text(
        &base_url,
        &repo_name,
        &branch,
        "hooks/client/theme.yaml",
    )
    .unwrap_or_else(|_| default_theme());
    let modules = collect_modules(&hook_source, |p| http_get_text(&base_url, &repo_name, &branch, p).ok());

    let live = args.live || std::env::var("CLEVOS_LIVE").is_ok_and(|v| v == "1");
    let live_checkout = args.repo.clone().filter(|_| live);
    let fallback_theme = theme_yaml.clone();
    let hook_path = args.hook_path.clone();
    run_desktop_window_live(
        &format!("Relay — {repo_name}"),
        TipBundle { hook_source, theme_yaml, modules },
        host_handle,
        move |reloader| {
            if let Some(checkout) = live_checkout {
                live_reload::spawn(checkout, hook_path, fallback_theme, reloader);
            }
        },
    )
    .map_err(|e| anyhow::anyhow!(e))?;

    Ok(())
}

fn http_get_text(base: &str, repo: &str, branch: &str, path: &str) -> Result<String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()?;
    let url = format!(
        "{}/{}",
        base.trim_end_matches('/'),
        path.trim_start_matches('/')
    );
    let host = if base.contains("127.0.0.1") || base.contains("localhost") {
        format!("{repo}.localhost")
    } else {
        format!("{repo}.relay.local")
    };
    let resp = client
        .get(&url)
        .header("Host", host)
        .header("X-Relay-Branch", branch)
        .send()
        .with_context(|| format!("GET {url}"))?;
    if !resp.status().is_success() {
        anyhow::bail!("GET {url} returned {}", resp.status());
    }
    resp.text().context("response body")
}

/// BFS over `import ... from '<path>.jsx|.js'` starting at the hook; `load` returns module source.
fn collect_modules(hook_source: &str, load: impl Fn(&str) -> Option<String>) -> HashMap<String, String> {
    let mut modules = HashMap::new();
    let mut queue = simple_import_paths(hook_source);
    while let Some(import) = queue.pop() {
        if import.starts_with("react") || import.starts_with('@') {
            continue;
        }
        if modules.contains_key(&import) {
            continue;
        }
        if let Some(src) = load(&import) {
            for nested in simple_import_paths(&src) {
                queue.push(nested);
            }
            modules.insert(import, src);
        }
    }
    modules
}

fn simple_import_paths(source: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in source.lines() {
        let line = line.trim();
        if line.starts_with("import ") && line.contains("from ") {
            if let Some(q) = line.rsplit('\'').nth(1).or_else(|| line.rsplit('"').nth(1)) {
                if q.ends_with(".jsx") || q.ends_with(".js") {
                    out.push(q.to_string());
                }
            }
        }
    }
    out
}

fn default_theme() -> String {
    r#"themes:
  light:
    selectors:
      ".p-4":
        padding: "16px"
current_theme: light
"#
    .to_string()
}
