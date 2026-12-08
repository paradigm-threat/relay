use std::path::Path;
use std::process::ExitCode;
use std::sync::mpsc;

use clevos_gitfs::{GitFs, GitView};
use fuser::{Config, MountOption};

const USAGE: &str = "\
clevos-gitfs — read-only GitFS (HEAD/, branches/<name>/, tags/<name>/)

Usage:
  clevos-gitfs REPO MOUNTPOINT     mount until Ctrl-C or `fusermount3 -u MOUNTPOINT`
  clevos-gitfs --ls REPO [PATH]    list a directory without mounting
  clevos-gitfs --cat REPO PATH     print a file without mounting";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["--ls", repo] => ls(repo, ""),
        ["--ls", repo, path] => ls(repo, path),
        ["--cat", repo, path] => cat(repo, path),
        [repo, mountpoint] if !repo.starts_with('-') => mount(repo, mountpoint),
        _ => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("clevos-gitfs: {e}");
            ExitCode::FAILURE
        }
    }
}

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn ls(repo: &str, path: &str) -> Result<()> {
    let view = GitView::open(Path::new(repo))?;
    let node = view.resolve(path)?.ok_or_else(|| format!("{path}: not found"))?;
    for e in view.children(&node)? {
        println!("{}{}", e.name, if e.node.is_dir() { "/" } else { "" });
    }
    Ok(())
}

fn cat(repo: &str, path: &str) -> Result<()> {
    use std::io::Write;
    let view = GitView::open(Path::new(repo))?;
    let node = view.resolve(path)?.ok_or_else(|| format!("{path}: not found"))?;
    std::io::stdout().write_all(&view.read(&node, 0, u32::MAX)?)?;
    Ok(())
}

fn mount(repo: &str, mountpoint: &str) -> Result<()> {
    let (tx, rx) = mpsc::channel::<bool>();
    let (destroyed_tx, destroyed_rx) = mpsc::channel::<()>();
    let fs = GitFs::new(Path::new(repo), Some(destroyed_tx))?;

    let mut cfg = Config::default();
    cfg.mount_options.extend([
        MountOption::RO,
        MountOption::FSName("clevos-gitfs".into()),
        MountOption::Subtype("gitfs".into()),
        MountOption::DefaultPermissions,
    ]);
    let session = fuser::spawn_mount(fs, mountpoint, &cfg)?;

    let ctrlc_tx = tx.clone();
    ctrlc::set_handler(move || {
        let _ = ctrlc_tx.send(true);
    })?;
    std::thread::spawn(move || {
        if destroyed_rx.recv().is_ok() {
            let _ = tx.send(false);
        }
    });
    eprintln!("clevos-gitfs: {repo} mounted read-only at {mountpoint} (Ctrl-C to unmount)");

    if rx.recv().unwrap_or(true) {
        session.umount_and_join()?;
    } else {
        session.join()?;
    }
    eprintln!("clevos-gitfs: unmounted {mountpoint}");
    Ok(())
}
