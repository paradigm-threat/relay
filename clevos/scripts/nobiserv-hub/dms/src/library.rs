//! Index clevos-music tip (data/*/meta.yaml) for Library browse.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub path: String,
    pub availability: String,
    pub playlists: Vec<String>,
    pub genres: Vec<String>,
    pub duration_ms: u64,
    /// Public mirror URLs (availability "mirror"), tried in order.
    pub mirrors: Vec<String>,
    /// Local copy of a mirror track under the music_files root (e.g. OCRemix/<file>.mp3).
    pub local_path: String,
}

#[derive(Default)]
pub struct LibraryIndex {
    pub tracks: BTreeMap<String, Track>,
    /// artist -> album -> track ids
    pub by_artist: BTreeMap<String, BTreeMap<String, Vec<String>>>,
    /// album -> track ids
    pub by_album: BTreeMap<String, Vec<String>>,
    /// playlist -> track ids
    pub by_playlist: BTreeMap<String, Vec<String>>,
    /// genre -> track ids
    pub by_genre: BTreeMap<String, Vec<String>>,
    pub bunny_origin: String,
}

impl LibraryIndex {
    pub fn load(tip: &Path) -> Self {
        // Light/gateway-slim: House-only DMS when library is disabled (saves ~index RSS).
        if std::env::var("CLEVOS_DMS_LIBRARY")
            .map(|v| v == "0" || v.eq_ignore_ascii_case("off") || v.eq_ignore_ascii_case("false"))
            .unwrap_or(false)
        {
            eprintln!("clevos-dms: library index skipped (CLEVOS_DMS_LIBRARY=0)");
            let _ = std::io::Write::flush(&mut std::io::stderr());
            return LibraryIndex::default();
        }
        let prebuilt = tip.join("library-index.jsonl");
        if prebuilt.is_file() {
            let idx = Self::load_jsonl(&prebuilt);
            eprintln!(
                "clevos-dms: library (jsonl) tracks={} artists={} albums={} genres={} playlists={}",
                idx.tracks.len(),
                idx.by_artist.len(),
                idx.by_album.len(),
                idx.by_genre.len(),
                idx.by_playlist.len()
            );
            let _ = std::io::Write::flush(&mut std::io::stderr());
            return idx;
        }
        let mut idx = LibraryIndex {
            bunny_origin: "https://clevos-music.b-cdn.net".into(),
            ..Default::default()
        };
        let mirrors = tip.join("mirrors.yaml");
        if let Ok(text) = fs::read_to_string(&mirrors) {
            for line in text.lines() {
                let line = line.trim();
                if let Some(rest) = line.strip_prefix("bunny:") {
                    let v = rest.trim().trim_matches('"').trim_matches('\'');
                    if !v.is_empty() {
                        idx.bunny_origin = v.trim_end_matches('/').to_string();
                    }
                }
            }
        }
        let data = tip.join("data");
        if !data.is_dir() {
            eprintln!("clevos-dms: no music data at {}", data.display());
            let _ = std::io::Write::flush(&mut std::io::stderr());
            return idx;
        }
        let Ok(entries) = fs::read_dir(&data) else {
            return idx;
        };
        let mut n = 0u64;
        for ent in entries.flatten() {
            let dir = ent.path();
            if !dir.is_dir() {
                continue;
            }
            let meta = dir.join("meta.yaml");
            if !meta.is_file() {
                continue;
            }
            let id = ent.file_name().to_string_lossy().to_string();
            if let Some(t) = parse_meta(&id, &meta) {
                if t.availability != "local" && t.availability != "bunny" {
                    // mirror rows need mirrors.yaml origins; only the jsonl index carries their URLs
                    continue;
                }
                idx.insert(t);
                n += 1;
                if n % 2000 == 0 {
                    eprintln!("clevos-dms: indexed {n}…");
                    let _ = std::io::Write::flush(&mut std::io::stderr());
                }
            }
        }
        eprintln!(
            "clevos-dms: library tracks={} artists={} albums={} genres={} playlists={}",
            idx.tracks.len(),
            idx.by_artist.len(),
            idx.by_album.len(),
            idx.by_genre.len(),
            idx.by_playlist.len()
        );
        let _ = std::io::Write::flush(&mut std::io::stderr());
        idx
    }

    fn load_jsonl(path: &Path) -> Self {
        use std::io::{BufRead, BufReader};
        let mut idx = LibraryIndex {
            bunny_origin: "https://clevos-music.b-cdn.net".into(),
            ..Default::default()
        };
        let Ok(file) = fs::File::open(path) else {
            return idx;
        };
        // Stream lines — avoid holding the full ~3.5 MiB jsonl + parse trees at once.
        let reader = BufReader::with_capacity(64 * 1024, file);
        for line in reader.lines().flatten() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            if line.contains("\"_meta\"") {
                if let Some(v) = json_str(line, "bunny") {
                    if v.starts_with("http") {
                        idx.bunny_origin = v.trim_end_matches('/').to_string();
                    }
                }
                continue;
            }
            // Minimal JSON field extractors (avoid serde dep)
            let id = json_str(line, "id").unwrap_or_default();
            if id.is_empty() {
                continue;
            }
            let availability = json_str(line, "availability").unwrap_or_default();
            if !is_playable(&availability) {
                continue;
            }
            let mirrors = json_str_array(line, "mirror_urls");
            if availability == "mirror" && mirrors.is_empty() {
                continue;
            }
            let playlists = json_str_array(line, "playlists");
            let mut genres = json_str_array(line, "genres");
            if genres.is_empty() {
                if let Some(g) = json_str(line, "genre") {
                    if !g.is_empty() {
                        genres.push(g);
                    }
                }
            }
            let t = Track {
                id,
                title: json_str(line, "title").unwrap_or_default(),
                artist: json_str(line, "artist").unwrap_or_default(),
                album: json_str(line, "album").unwrap_or_default(),
                path: json_str(line, "path").unwrap_or_default(),
                availability,
                playlists,
                genres,
                duration_ms: json_u64(line, "duration_ms"),
                mirrors,
                local_path: json_str(line, "local_path").unwrap_or_default(),
            };
            idx.insert(t);
        }
        idx
    }

    fn insert(&mut self, mut t: Track) {
        let artist = if t.artist.is_empty() {
            "Unknown Artist".to_string()
        } else {
            t.artist.clone()
        };
        let album = if t.album.is_empty() {
            "Unknown Album".to_string()
        } else {
            t.album.clone()
        };
        self.by_artist
            .entry(artist.clone())
            .or_default()
            .entry(album.clone())
            .or_default()
            .push(t.id.clone());
        self.by_album.entry(album).or_default().push(t.id.clone());
        for pl in &t.playlists {
            if !pl.is_empty() {
                self.by_playlist
                    .entry(pl.clone())
                    .or_default()
                    .push(t.id.clone());
            }
        }
        let genres = {
            let split = split_genres(&t.genres);
            if split.is_empty() {
                vec!["Unknown".to_string()]
            } else {
                split
            }
        };
        for g in &genres {
            if !g.is_empty() {
                self.by_genre
                    .entry(g.clone())
                    .or_default()
                    .push(t.id.clone());
            }
        }
        // Indexes own playlist/genre membership; drop per-track copies to cut RSS on 9k+ tips.
        t.playlists.clear();
        t.playlists.shrink_to_fit();
        t.genres.clear();
        t.genres.shrink_to_fit();
        self.tracks.insert(t.id.clone(), t);
    }

    pub fn artists(&self) -> Vec<&str> {
        self.by_artist.keys().map(|s| s.as_str()).collect()
    }

    pub fn albums_for(&self, artist: &str) -> Vec<&str> {
        self.by_artist
            .get(artist)
            .map(|m| m.keys().map(|s| s.as_str()).collect())
            .unwrap_or_default()
    }

    pub fn all_albums(&self) -> Vec<&str> {
        self.by_album.keys().map(|s| s.as_str()).collect()
    }

    pub fn playlists(&self) -> Vec<&str> {
        self.by_playlist.keys().map(|s| s.as_str()).collect()
    }

    pub fn genres(&self) -> Vec<&str> {
        self.by_genre.keys().map(|s| s.as_str()).collect()
    }

    pub fn all_tracks(&self) -> Vec<&Track> {
        let mut v: Vec<&Track> = self.tracks.values().collect();
        v.sort_by(|a, b| {
            a.title
                .to_lowercase()
                .cmp(&b.title.to_lowercase())
                .then(a.id.cmp(&b.id))
        });
        v
    }

    pub fn tracks_artist_album(&self, artist: &str, album: &str) -> Vec<&Track> {
        self.by_artist
            .get(artist)
            .and_then(|m| m.get(album))
            .map(|ids| ids.iter().filter_map(|id| self.tracks.get(id)).collect())
            .unwrap_or_default()
    }

    pub fn tracks_album(&self, album: &str) -> Vec<&Track> {
        self.by_album
            .get(album)
            .map(|ids| ids.iter().filter_map(|id| self.tracks.get(id)).collect())
            .unwrap_or_default()
    }

    pub fn tracks_playlist(&self, name: &str) -> Vec<&Track> {
        self.by_playlist
            .get(name)
            .map(|ids| ids.iter().filter_map(|id| self.tracks.get(id)).collect())
            .unwrap_or_default()
    }

    pub fn tracks_genre(&self, name: &str) -> Vec<&Track> {
        self.by_genre
            .get(name)
            .map(|ids| ids.iter().filter_map(|id| self.tracks.get(id)).collect())
            .unwrap_or_default()
    }
}

struct TrackBuild {
    id: String,
    title: String,
    artist: String,
    album: String,
    path: String,
    availability: String,
    playlists: Vec<String>,
    genres: Vec<String>,
    duration_ms: u64,
    content_kind_is_video: bool,
}

fn parse_meta(id: &str, path: &Path) -> Option<Track> {
    let text = fs::read_to_string(path).ok()?;
    let mut b = TrackBuild {
        id: id.to_string(),
        title: String::new(),
        artist: String::new(),
        album: String::new(),
        path: String::new(),
        availability: String::new(),
        playlists: Vec::new(),
        genres: Vec::new(),
        duration_ms: 0,
        content_kind_is_video: false,
    };
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            continue;
        };
        let k = k.trim();
        let v = unquote(v.trim());
        match k {
            "title" => b.title = v,
            "artist" => b.artist = v,
            "album" => b.album = v,
            "path" => b.path = v,
            "availability" => b.availability = v,
            "duration_ms" => b.duration_ms = v.parse().unwrap_or(0),
            "content_kind" => b.content_kind_is_video = v == "video",
            "playlists" => {
                b.playlists = v
                    .split('|')
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .collect();
            }
            "genre" | "genres" => {
                b.genres = v
                    .split(|c| c == '|' || c == ';' || c == '/')
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .collect();
            }
            _ => {}
        }
    }
    if b.content_kind_is_video {
        return None;
    }
    if b.title.is_empty() {
        b.title = id.to_string();
    }
    Some(Track {
        id: b.id,
        title: b.title,
        artist: b.artist,
        album: b.album,
        path: b.path,
        availability: b.availability,
        playlists: b.playlists,
        genres: b.genres,
        duration_ms: b.duration_ms,
        mirrors: Vec::new(),
        local_path: String::new(),
    })
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    if (s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')) {
        s[1..s.len() - 1].to_string()
    } else {
        s.to_string()
    }
}

/// Scan one JSON string literal starting at `bytes[0] == b'"'`; returns (value, bytes consumed).
fn scan_json_string(bytes: &[u8]) -> Option<(String, usize)> {
    // Accumulate raw bytes so multi-byte UTF-8 (ø, é, ＂) survives intact.
    let mut out: Vec<u8> = Vec::new();
    let mut j = 1;
    while j < bytes.len() {
        if bytes[j] == b'\\' && j + 1 < bytes.len() {
            match bytes[j + 1] {
                b'n' => out.push(b'\n'),
                b't' => out.push(b'\t'),
                b'r' => out.push(b'\r'),
                b'u' if j + 5 < bytes.len() => {
                    let hex = std::str::from_utf8(&bytes[j + 2..j + 6]).unwrap_or("");
                    if let Some(c) = u32::from_str_radix(hex, 16).ok().and_then(char::from_u32) {
                        let mut tmp = [0u8; 4];
                        out.extend_from_slice(c.encode_utf8(&mut tmp).as_bytes());
                    }
                    j += 6;
                    continue;
                }
                other => out.push(other),
            }
            j += 2;
            continue;
        }
        if bytes[j] == b'"' {
            return Some((String::from_utf8_lossy(&out).into_owned(), j + 1));
        }
        out.push(bytes[j]);
        j += 1;
    }
    None
}

fn json_str(line: &str, key: &str) -> Option<String> {
    let pat = format!("\"{key}\":");
    let i = line.find(&pat)?;
    let rest = line[i + pat.len()..].trim_start();
    if !rest.starts_with('"') {
        return None;
    }
    scan_json_string(rest.as_bytes()).map(|(s, _)| s)
}

fn json_u64(line: &str, key: &str) -> u64 {
    let pat = format!("\"{key}\":");
    let Some(i) = line.find(&pat) else {
        return 0;
    };
    let rest = line[i + pat.len()..].trim_start();
    rest.split(|c: char| !c.is_ascii_digit())
        .next()
        .and_then(|s| s.parse().ok())
        .unwrap_or(0)
}

fn json_str_array(line: &str, key: &str) -> Vec<String> {
    let pat = format!("\"{key}\":");
    let Some(i) = line.find(&pat) else {
        return Vec::new();
    };
    let rest = line[i + pat.len()..].trim_start().as_bytes();
    if rest.first() != Some(&b'[') {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut j = 1;
    while j < rest.len() {
        match rest[j] {
            b']' => break,
            b'"' => match scan_json_string(&rest[j..]) {
                Some((s, used)) => {
                    if !s.is_empty() {
                        out.push(s);
                    }
                    j += used;
                }
                None => break,
            },
            _ => j += 1,
        }
    }
    out
}

pub fn is_playable(availability: &str) -> bool {
    matches!(availability, "local" | "bunny" | "mirror")
}

/// Split compound ID3 genre strings so DLNA Genres are one tag per folder.
pub fn split_genres(values: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for raw in values {
        for part in raw.split(|c| c == ',' || c == ';' || c == '/' || c == '|') {
            let name = part.trim();
            if name.len() < 2 {
                continue;
            }
            if !out.iter().any(|g: &String| g.eq_ignore_ascii_case(name)) {
                out.push(name.to_string());
            }
        }
    }
    out
}

/// Resolve library track bytes: local music_files root (path, then local_path for mirror
/// tracks), then public mirrors, else Bunny.
pub fn resolve_bytes(
    track: &Track,
    music_files: Option<&Path>,
    bunny_origin: &str,
) -> Resolve {
    if let Some(root) = music_files {
        if !track.path.is_empty() && track.availability != "mirror" {
            let p = root.join(&track.path);
            if p.is_file() {
                return Resolve::Local(p);
            }
        }
        if !track.local_path.is_empty() {
            let p = root.join(&track.local_path);
            if p.is_file() {
                return Resolve::Local(p);
            }
        }
    }
    if !track.mirrors.is_empty() {
        return Resolve::Remote(track.mirrors.clone());
    }
    if !track.path.is_empty() && (track.availability == "bunny" || track.availability == "local") {
        let url = format!(
            "{}/{}",
            bunny_origin.trim_end_matches('/'),
            encode_url_path(track.path.trim_start_matches('/'))
        );
        return Resolve::Remote(vec![url]);
    }
    Resolve::Missing
}

fn encode_url_path(rel: &str) -> String {
    let mut out = String::new();
    for b in rel.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub enum Resolve {
    Local(PathBuf),
    /// Candidate URLs, tried in order until one serves audio.
    Remote(Vec<String>),
    Missing,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn parse_and_index() {
        let dir = std::env::temp_dir().join("clevos-dms-lib-test");
        let _ = fs::remove_dir_all(&dir);
        let tid = "abc123";
        let td = dir.join("data").join(tid);
        fs::create_dir_all(&td).unwrap();
        let mut f = fs::File::create(td.join("meta.yaml")).unwrap();
        writeln!(
            f,
            "title: \"Song\"\nartist: \"Art\"\nalbum: \"Alb\"\navailability: local\ncontent_kind: track\npath: a/b.mp3\nplaylists: \"Casual Ambient|Hurtin'\"\ngenre: \"Jazz\"\n"
        )
        .unwrap();
        let idx = LibraryIndex::load(&dir);
        assert_eq!(idx.tracks.len(), 1);
        assert!(idx.by_artist.contains_key("Art"));
        assert!(idx.by_playlist.contains_key("Casual Ambient"));
        assert!(idx.by_playlist.contains_key("Hurtin'"));
        assert!(idx.by_genre.contains_key("Jazz"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn json_array_keeps_commas_and_escapes() {
        let line = r#"{"playlists": ["Ambient guitar, relaxing", "Hurtin'", "Say \"x\""], "mirror_urls": ["https://a/x%27s.mp3","https://b/x%27s.mp3"]}"#;
        assert_eq!(
            json_str_array(line, "playlists"),
            vec!["Ambient guitar, relaxing", "Hurtin'", "Say \"x\""]
        );
        assert_eq!(json_str_array(line, "mirror_urls").len(), 2);
    }

    #[test]
    fn json_str_keeps_utf8() {
        let line = r#"{"artist": "Bjørn Lynne", "title": "Say \"hi\" \u00e9"}"#;
        assert_eq!(json_str(line, "artist").as_deref(), Some("Bjørn Lynne"));
        assert_eq!(json_str(line, "title").as_deref(), Some("Say \"hi\" é"));
    }

    #[test]
    fn jsonl_meta_bunny_as_last_key() {
        let path = std::env::temp_dir().join("clevos-dms-meta-test.jsonl");
        fs::write(
            &path,
            "{\"_meta\": true, \"bunny\": \"https://cdn.example/\"}\n\
             {\"id\": \"t1\", \"title\": \"T\", \"path\": \"Music/a b.mp3\", \"availability\": \"local\", \"genres\": [\"Soundtrack\"]}\n",
        )
        .unwrap();
        let idx = LibraryIndex::load_jsonl(&path);
        let _ = fs::remove_file(&path);
        assert_eq!(idx.bunny_origin, "https://cdn.example");
        assert!(idx.by_genre.contains_key("Soundtrack"));
        let split = split_genres(&[
            "Ambient, Chillout, Downtempo".into(),
            "Ambient".into(),
        ]);
        assert_eq!(split, vec!["Ambient", "Chillout", "Downtempo"]);
        match resolve_bytes(&idx.tracks["t1"], None, &idx.bunny_origin) {
            Resolve::Remote(urls) => assert_eq!(urls, ["https://cdn.example/Music/a%20b.mp3"]),
            _ => panic!("expected remote"),
        }
    }
}
