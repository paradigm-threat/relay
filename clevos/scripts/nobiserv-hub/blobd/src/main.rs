//! Minimal static file HTTP for clevos hub (NobiServ).
//! Serves a directory root (typically a git checkout updated by sync-fetch).
//! No SI/MCP/mesh — blob/file bytes only.

use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::thread;

fn main() {
    let mut args = env::args().skip(1);
    let mut root = PathBuf::from(".");
    let mut bind = "0.0.0.0:8088".to_string();
    while let Some(a) = args.next() {
        match a.as_str() {
            "--root" => root = PathBuf::from(args.next().expect("--root PATH")),
            "--bind" => bind = args.next().expect("--bind ADDR"),
            "-h" | "--help" => {
                eprintln!("clevos-blobd --root DIR [--bind 0.0.0.0:8088]");
                return;
            }
            other => panic!("unknown arg: {other}"),
        }
    }
    let root = fs::canonicalize(&root).unwrap_or(root);
    eprintln!("clevos-blobd root={} bind={}", root.display(), bind);
    let listener = TcpListener::bind(&bind).expect("bind");
    for stream in listener.incoming() {
        match stream {
            Ok(s) => {
                let root = root.clone();
                thread::spawn(move || {
                    if let Err(e) = handle(s, &root) {
                        eprintln!("request error: {e}");
                    }
                });
            }
            Err(e) => eprintln!("accept: {e}"),
        }
    }
}

fn handle(mut stream: TcpStream, root: &Path) -> std::io::Result<()> {
    let mut buf = [0u8; 8192];
    let n = stream.read(&mut buf)?;
    let req = String::from_utf8_lossy(&buf[..n]);
    let line = req.lines().next().unwrap_or("");
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("/");
    if method != "GET" && method != "HEAD" {
        return respond(&mut stream, 405, "text/plain", b"method not allowed");
    }
    let rel = path.split('?').next().unwrap_or("/");
    let rel = percent_decode(rel);
    let file = safe_join(root, &rel);
    let file = match file {
        Some(p) => p,
        None => return respond(&mut stream, 400, "text/plain", b"bad path"),
    };
    let path = if file.is_dir() {
        let idx = file.join("index.html");
        if idx.is_file() {
            idx
        } else {
            return respond(&mut stream, 404, "text/plain", b"not found");
        }
    } else {
        file
    };
    if !path.is_file() {
        return respond(&mut stream, 404, "text/plain", b"not found");
    }
    let data = fs::read(&path)?;
    let ctype = content_type(&path);
    if method == "HEAD" {
        return respond_headers(&mut stream, 200, ctype, data.len(), true);
    }
    respond(&mut stream, 200, ctype, &data)
}

fn safe_join(root: &Path, url_path: &str) -> Option<PathBuf> {
    let mut out = root.to_path_buf();
    let trimmed = url_path.trim_start_matches('/');
    if trimmed.is_empty() {
        return Some(out);
    }
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(c) => out.push(c),
            Component::CurDir => {}
            _ => return None,
        }
    }
    let canon = fs::canonicalize(&out).ok()?;
    if canon.starts_with(root) {
        Some(canon)
    } else {
        None
    }
}

fn percent_decode(s: &str) -> String {
    let mut out = Vec::new();
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (from_hex(b[i + 1]), from_hex(b[i + 2])) {
                out.push((h << 4) | l);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn from_hex(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

fn content_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "md" => "text/markdown; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        "pls" => "audio/x-scpls",
        "m3u" | "m3u8" => "application/vnd.apple.mpegurl",
        _ => "application/octet-stream",
    }
}

fn respond(stream: &mut TcpStream, code: u16, ctype: &str, body: &[u8]) -> std::io::Result<()> {
    respond_headers(stream, code, ctype, body.len(), false)?;
    stream.write_all(body)?;
    Ok(())
}

fn respond_headers(
    stream: &mut TcpStream,
    code: u16,
    ctype: &str,
    len: usize,
    headers_only: bool,
) -> std::io::Result<()> {
    let reason = match code {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    let hdr = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {ctype}\r\nContent-Length: {len}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n"
    );
    stream.write_all(hdr.as_bytes())?;
    let _ = headers_only;
    Ok(())
}
