//! clevos-dms — slim UPnP/DLNA MediaServer (House + Library).
//! SSDP + ContentDirectory Browse + HTTP Range media. No MariaDB.

mod library;

use library::{resolve_bytes, LibraryIndex, Resolve, Track};
use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Component, Path, PathBuf};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::{Duration, Instant};

const PAGE_DEFAULT: usize = 50;
/// Range-seekable, streaming, non-converted — LG refuses play without the 4th field.
const DLNA_FEATURES: &str = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
const PAGE_MAX: usize = 1000;
const HOUSE_TOP: &[&str] = &["Videos", "Music", "Photos"];

struct Config {
    bind: String,
    http_port: u16,
    house: PathBuf,
    music_tip: PathBuf,
    music_files: Option<PathBuf>,
    friendly: String,
    uuid: String,
    advertise_host: String,
}

struct State {
    cfg: Config,
    library: RwLock<LibraryIndex>,
}

fn main() {
    let cfg = parse_args();
    // Bind first so LG/clients can reach us while the music tip indexes on disk.
    let listener = TcpListener::bind(&cfg.bind).unwrap_or_else(|e| {
        panic!("bind {}: {e}", cfg.bind);
    });
    eprintln!(
        "clevos-dms listening {} house={} tip={} advertise={}",
        cfg.bind,
        cfg.house.display(),
        cfg.music_tip.display(),
        cfg.advertise_host
    );
    let tip = cfg.music_tip.clone();
    let state = Arc::new(State {
        cfg,
        library: RwLock::new(LibraryIndex::default()),
    });
    let load_st = state.clone();
    thread::spawn(move || {
        let idx = LibraryIndex::load(&tip);
        if let Ok(mut g) = load_st.library.write() {
            *g = idx;
        }
        eprintln!("clevos-dms: library index ready");
    });

    let ssdp_state = state.clone();
    thread::spawn(move || ssdp_loop(ssdp_state));

    for stream in listener.incoming() {
        match stream {
            Ok(s) => {
                let st = state.clone();
                thread::spawn(move || {
                    if let Err(e) = handle_http(s, &st) {
                        eprintln!("http: {e}");
                    }
                });
            }
            Err(e) => eprintln!("accept: {e}"),
        }
    }
}

fn parse_args() -> Config {
    let mut bind = env::var("CLEVOS_DMS_BIND").unwrap_or_else(|_| "0.0.0.0:8200".into());
    let mut house = env::var("CLEVOS_DMS_HOUSE")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/share/CACHEDEV1_DATA/Public"));
    let mut music_tip = env::var("CLEVOS_DMS_MUSIC_TIP")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("tips/clevos-music"));
    let mut music_files = env::var("CLEVOS_DMS_MUSIC_FILES")
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let mut advertise_host = env::var("CLEVOS_DMS_HOST").unwrap_or_else(|_| guess_lan_host());
    let mut args = env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--bind" => bind = args.next().expect("--bind ADDR"),
            "--house" => house = PathBuf::from(args.next().expect("--house PATH")),
            "--music-tip" => music_tip = PathBuf::from(args.next().expect("--music-tip PATH")),
            "--music-files" => {
                music_files = Some(PathBuf::from(args.next().expect("--music-files PATH")))
            }
            "--host" => advertise_host = args.next().expect("--host HOST"),
            "-h" | "--help" => {
                eprintln!(
                    "clevos-dms [--bind 0.0.0.0:8200] [--house DIR] [--music-tip DIR] [--music-files DIR] [--host LAN_IP]"
                );
                std::process::exit(0);
            }
            other => panic!("unknown arg: {other}"),
        }
    }
    let http_port = bind
        .rsplit(':')
        .next()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8200);
    // UPnP UDN must be uuid:<8-4-4-4-12 hex> — clients reject non-hex labels.
    let uuid = env::var("CLEVOS_DMS_UUID")
        .unwrap_or_else(|_| "uuid:c1e20500-d05a-4000-8000-000000000001".into());
    Config {
        bind,
        http_port,
        house,
        music_tip,
        music_files,
        friendly: "ClevOS Media".into(),
        uuid,
        advertise_host,
    }
}

fn guess_lan_host() -> String {
    if let Ok(s) = UdpSocket::bind("0.0.0.0:0") {
        if s.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = s.local_addr() {
                return addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".into()
}

fn base_url(st: &State) -> String {
    format!("http://{}:{}", st.cfg.advertise_host, st.cfg.http_port)
}

/* ---------------- SSDP (UPnP zero-config) ---------------- */

const SSDP_MULTICAST: &str = "239.255.255.250:1900";
const SSDP_MAX_AGE: u32 = 1800;

fn ssdp_bind(advertise_host: &str) -> Option<UdpSocket> {
    // SO_REUSEADDR/PORT before bind so we can share :1900 with QNAP DLNA until cutover.
    let sock = match bind_udp_reuse_1900() {
        Ok(s) => s,
        Err(e) => {
            eprintln!("ssdp bind 1900 failed ({e}); NOTIFY-only on ephemeral");
            UdpSocket::bind("0.0.0.0:0").ok()?
        }
    };
    let _ = sock.set_broadcast(true);
    let _ = sock.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = sock.set_multicast_ttl_v4(2);
    let iface = advertise_host
        .parse::<Ipv4Addr>()
        .unwrap_or(Ipv4Addr::UNSPECIFIED);
    let group: Ipv4Addr = "239.255.255.250".parse().unwrap();
    let _ = sock.join_multicast_v4(&group, &iface);
    // Outbound NOTIFY must leave via the LAN NIC (not loopback / wrong VLAN).
    let _ = sock.set_multicast_loop_v4(true);
    if iface != Ipv4Addr::UNSPECIFIED {
        // std has no set_multicast_if; use setsockopt IP_MULTICAST_IF
        set_multicast_if(&sock, iface);
    }
    Some(sock)
}

fn set_multicast_if(sock: &UdpSocket, iface: Ipv4Addr) {
    use std::os::unix::io::AsRawFd;
    extern "C" {
        fn setsockopt(
            sockfd: i32,
            level: i32,
            optname: i32,
            optval: *const u8,
            optlen: u32,
        ) -> i32;
    }
    const IPPROTO_IP: i32 = 0;
    const IP_MULTICAST_IF: i32 = 32; // Linux
    let octets = iface.octets();
    unsafe {
        let _ = setsockopt(
            sock.as_raw_fd(),
            IPPROTO_IP,
            IP_MULTICAST_IF,
            octets.as_ptr(),
            4,
        );
    }
}

fn bind_udp_reuse_1900() -> std::io::Result<UdpSocket> {
    use std::os::unix::io::FromRawFd;
    extern "C" {
        fn socket(domain: i32, ty: i32, protocol: i32) -> i32;
        fn bind(sockfd: i32, addr: *const u8, addrlen: u32) -> i32;
        fn setsockopt(
            sockfd: i32,
            level: i32,
            optname: i32,
            optval: *const u8,
            optlen: u32,
        ) -> i32;
        fn close(fd: i32) -> i32;
    }
    const AF_INET: i32 = 2;
    const SOCK_DGRAM: i32 = 2;
    const SOL_SOCKET: i32 = 1;
    const SO_REUSEADDR: i32 = 2;
    #[cfg(target_os = "linux")]
    const SO_REUSEPORT: i32 = 15;
    let fd = unsafe { socket(AF_INET, SOCK_DGRAM, 0) };
    if fd < 0 {
        return Err(std::io::Error::last_os_error());
    }
    let yes: i32 = 1;
    unsafe {
        let _ = setsockopt(
            fd,
            SOL_SOCKET,
            SO_REUSEADDR,
            &yes as *const _ as *const u8,
            4,
        );
        #[cfg(target_os = "linux")]
        let _ = setsockopt(
            fd,
            SOL_SOCKET,
            SO_REUSEPORT,
            &yes as *const _ as *const u8,
            4,
        );
    }
    // sockaddr_in: family(u16 LE), port(u16 BE), addr(u32 BE), zero pad
    let mut addr = [0u8; 16];
    let fam = (AF_INET as u16).to_le_bytes();
    addr[0] = fam[0];
    addr[1] = fam[1];
    let pb = 1900u16.to_be_bytes();
    addr[2] = pb[0];
    addr[3] = pb[1];
    let rc = unsafe { bind(fd, addr.as_ptr(), 16) };
    if rc != 0 {
        let err = std::io::Error::last_os_error();
        unsafe {
            close(fd);
        }
        return Err(err);
    }
    Ok(unsafe { UdpSocket::from_raw_fd(fd) })
}

fn ssdp_notify(sock: &UdpSocket, st: &State, nt: &str, usn: &str) {
    let loc = format!("{}/device.xml", base_url(st));
    let msg = format!(
        "NOTIFY * HTTP/1.1\r\nHOST: {SSDP_MULTICAST}\r\nCACHE-CONTROL: max-age={SSDP_MAX_AGE}\r\nLOCATION: {loc}\r\nNT: {nt}\r\nNTS: ssdp:alive\r\nSERVER: Linux/5.0 UPnP/1.0 clevos-dms/0.1\r\nUSN: {usn}\r\n\r\n"
    );
    let dest: SocketAddr = SSDP_MULTICAST.parse().unwrap();
    let _ = sock.send_to(msg.as_bytes(), dest);
}

fn ssdp_alive_burst(sock: &UdpSocket, st: &State) {
    let uuid = &st.cfg.uuid;
    let ms = "urn:schemas-upnp-org:device:MediaServer:1";
    let cd = "urn:schemas-upnp-org:service:ContentDirectory:1";
    let cm = "urn:schemas-upnp-org:service:ConnectionManager:1";
    // Triple-send is common for flaky Wi‑Fi/IGMP.
    for _ in 0..2 {
        ssdp_notify(sock, st, "upnp:rootdevice", &format!("{uuid}::upnp:rootdevice"));
        ssdp_notify(sock, st, uuid, uuid);
        ssdp_notify(sock, st, ms, &format!("{uuid}::{ms}"));
        ssdp_notify(sock, st, cd, &format!("{uuid}::{cd}"));
        ssdp_notify(sock, st, cm, &format!("{uuid}::{cm}"));
        thread::sleep(Duration::from_millis(200));
    }
}

fn ssdp_search_response(sock: &UdpSocket, st: &State, src: SocketAddr, st_header: &str) {
    let loc = format!("{}/device.xml", base_url(st));
    let uuid = &st.cfg.uuid;
    let pairs: Vec<(&str, String)> = if st_header.eq_ignore_ascii_case("ssdp:all")
        || st_header.eq_ignore_ascii_case("upnp:rootdevice")
    {
        let ms = "urn:schemas-upnp-org:device:MediaServer:1";
        vec![
            ("upnp:rootdevice", format!("{uuid}::upnp:rootdevice")),
            (uuid.as_str(), uuid.to_string()),
            (ms, format!("{uuid}::{ms}")),
        ]
    } else if st_header.contains("MediaServer") {
        let ms = "urn:schemas-upnp-org:device:MediaServer:1";
        vec![(ms, format!("{uuid}::{ms}"))]
    } else if st_header.contains("ContentDirectory") {
        let cd = "urn:schemas-upnp-org:service:ContentDirectory:1";
        vec![(cd, format!("{uuid}::{cd}"))]
    } else if st_header == uuid || st_header.eq_ignore_ascii_case(uuid) {
        vec![(uuid.as_str(), uuid.to_string())]
    } else {
        return;
    };
    for (stv, usn) in pairs {
        let resp = format!(
            "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age={SSDP_MAX_AGE}\r\nEXT:\r\nLOCATION: {loc}\r\nSERVER: Linux/5.0 UPnP/1.0 clevos-dms/0.1\r\nST: {stv}\r\nUSN: {usn}\r\n\r\n"
        );
        let _ = sock.send_to(resp.as_bytes(), src);
    }
}

fn ssdp_loop(st: Arc<State>) {
    let Some(sock) = ssdp_bind(&st.cfg.advertise_host) else {
        eprintln!("ssdp unavailable");
        return;
    };
    eprintln!(
        "ssdp: advertising {} as {} ({})",
        st.cfg.friendly,
        base_url(&st),
        sock.local_addr()
            .map(|a| a.to_string())
            .unwrap_or_else(|_| "?".into())
    );
    ssdp_alive_burst(&sock, &st);
    let mut buf = [0u8; 4096];
    let mut last_alive = Instant::now();
    loop {
        if last_alive.elapsed() >= Duration::from_secs(60) {
            ssdp_alive_burst(&sock, &st);
            last_alive = Instant::now();
        }
        match sock.recv_from(&mut buf) {
            Ok((n, src)) => {
                let msg = String::from_utf8_lossy(&buf[..n]);
                if !msg.to_ascii_uppercase().contains("M-SEARCH") {
                    continue;
                }
                let mut st_header = String::new();
                for line in msg.lines() {
                    let lower = line.to_ascii_lowercase();
                    if let Some(rest) = lower.strip_prefix("st:") {
                        st_header = rest.trim().to_string();
                        // preserve original casing from line
                        if let Some((_, v)) = line.split_once(':') {
                            st_header = v.trim().to_string();
                        }
                        break;
                    }
                }
                if st_header.is_empty() {
                    continue;
                }
                ssdp_search_response(&sock, &st, src, &st_header);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
            Err(e) => {
                eprintln!("ssdp recv: {e}");
                thread::sleep(Duration::from_secs(1));
            }
        }
    }
}

/* ---------------- HTTP ---------------- */

/// Read headers + full Content-Length body; webOS sends the SOAP body in a separate segment.
fn read_request(stream: &mut TcpStream) -> std::io::Result<Vec<u8>> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let mut data = Vec::with_capacity(4096);
    let mut buf = [0u8; 16384];
    let header_end = loop {
        let n = stream.read(&mut buf)?;
        if n == 0 {
            return Ok(data);
        }
        data.extend_from_slice(&buf[..n]);
        if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
        if data.len() > 256 * 1024 {
            return Ok(data);
        }
    };
    let head = String::from_utf8_lossy(&data[..header_end]).to_ascii_lowercase();
    let want = head
        .lines()
        .find_map(|l| l.strip_prefix("content-length:"))
        .and_then(|v| v.trim().parse::<usize>().ok())
        .unwrap_or(0)
        .min(1024 * 1024);
    while data.len() < header_end + want {
        let n = stream.read(&mut buf)?;
        if n == 0 {
            break;
        }
        data.extend_from_slice(&buf[..n]);
    }
    Ok(data)
}

fn header_value<'a>(req: &'a str, name: &str) -> Option<&'a str> {
    req.split("\r\n\r\n").next()?.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case(name).then(|| v.trim())
    })
}

fn handle_http(mut stream: TcpStream, st: &State) -> std::io::Result<()> {
    let raw = read_request(&mut stream)?;
    if raw.is_empty() {
        return Ok(());
    }
    let req = String::from_utf8_lossy(&raw);
    let mut lines = req.lines();
    let line = lines.next().unwrap_or("");
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("/");
    let path_only = path.split('?').next().unwrap_or("/");
    let peer = stream
        .peer_addr()
        .map(|a| a.ip().to_string())
        .unwrap_or_default();
    let soap_action = header_value(&req, "SOAPACTION").unwrap_or("");
    let agent = header_value(&req, "User-Agent").unwrap_or("");
    eprintln!("req {peer} {method} {path_only} {soap_action} ua={agent}");

    if method == "SUBSCRIBE" || method == "UNSUBSCRIBE" {
        return respond_subscribe(&mut stream, method);
    }
    if method == "POST" && path_only.ends_with("ConnectionManager") {
        return soap_connection_manager(&mut stream, &req);
    }
    if method == "POST" && path_only.ends_with("ContentDirectory") {
        return soap_browse(&mut stream, &req, st);
    }
    if method != "GET" && method != "HEAD" {
        return respond_text(&mut stream, 405, "text/plain", "method not allowed");
    }

    match path_only {
        "/" | "/device.xml" => respond_text(&mut stream, 200, "text/xml; charset=utf-8", &device_xml(st)),
        "/cd.xml" | "/ContentDirectory.xml" => {
            respond_text(&mut stream, 200, "text/xml; charset=utf-8", CONTENT_DIRECTORY_SCPD)
        }
        "/cm.xml" | "/ConnectionManager.xml" => {
            respond_text(&mut stream, 200, "text/xml; charset=utf-8", CONNECTION_MANAGER_SCPD)
        }
        p if p.starts_with("/media/house/") => {
            serve_house(&mut stream, method, &req, &p["/media/house/".len()..], st)
        }
        p if p.starts_with("/media/library/") => {
            serve_library(&mut stream, method, &req, &p["/media/library/".len()..], st)
        }
        _ => respond_text(&mut stream, 404, "text/plain", "not found"),
    }
}

fn device_xml(st: &State) -> String {
    let base = base_url(st);
    format!(
        r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType>
    <dlna:X_DLNADOC xmlns:dlna="urn:schemas-dlna-org:device-1-0">DMS-1.50</dlna:X_DLNADOC>
    <friendlyName>{}</friendlyName>
    <manufacturer>CleverTree</manufacturer>
    <modelName>clevos-dms</modelName>
    <UDN>{}</UDN>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:ContentDirectory</serviceId>
        <SCPDURL>/cd.xml</SCPDURL>
        <controlURL>/ctl/ContentDirectory</controlURL>
        <eventSubURL>/evt/ContentDirectory</eventSubURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId>
        <SCPDURL>/cm.xml</SCPDURL>
        <controlURL>/ctl/ConnectionManager</controlURL>
        <eventSubURL>/evt/ConnectionManager</eventSubURL>
      </service>
    </serviceList>
  </device>
  <URLBase>{}</URLBase>
</root>
"#,
        xml_escape(&st.cfg.friendly),
        xml_escape(&st.cfg.uuid),
        xml_escape(&base)
    )
}

const CONTENT_DIRECTORY_SCPD: &str = r#"<?xml version="1.0"?>
<scpd xmlns="urn:schemas-upnp-org:service-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <actionList>
    <action>
      <name>Browse</name>
      <argumentList>
        <argument><name>ObjectID</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_ObjectID</relatedStateVariable></argument>
        <argument><name>BrowseFlag</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_BrowseFlag</relatedStateVariable></argument>
        <argument><name>Filter</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Filter</relatedStateVariable></argument>
        <argument><name>StartingIndex</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Index</relatedStateVariable></argument>
        <argument><name>RequestedCount</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>
        <argument><name>SortCriteria</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_SortCriteria</relatedStateVariable></argument>
        <argument><name>Result</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Result</relatedStateVariable></argument>
        <argument><name>NumberReturned</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>
        <argument><name>TotalMatches</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>
        <argument><name>UpdateID</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_UpdateID</relatedStateVariable></argument>
      </argumentList>
    </action>
    <action>
      <name>Search</name>
      <argumentList>
        <argument><name>ContainerID</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_ObjectID</relatedStateVariable></argument>
        <argument><name>SearchCriteria</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_SearchCriteria</relatedStateVariable></argument>
        <argument><name>Filter</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Filter</relatedStateVariable></argument>
        <argument><name>StartingIndex</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Index</relatedStateVariable></argument>
        <argument><name>RequestedCount</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>
        <argument><name>SortCriteria</name><direction>in</direction><relatedStateVariable>A_ARG_TYPE_SortCriteria</relatedStateVariable></argument>
        <argument><name>Result</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Result</relatedStateVariable></argument>
        <argument><name>NumberReturned</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>
        <argument><name>TotalMatches</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_Count</relatedStateVariable></argument>
        <argument><name>UpdateID</name><direction>out</direction><relatedStateVariable>A_ARG_TYPE_UpdateID</relatedStateVariable></argument>
      </argumentList>
    </action>
    <action><name>GetSearchCapabilities</name>
      <argumentList><argument><name>SearchCaps</name><direction>out</direction><relatedStateVariable>SearchCapabilities</relatedStateVariable></argument></argumentList>
    </action>
    <action><name>GetSortCapabilities</name>
      <argumentList><argument><name>SortCaps</name><direction>out</direction><relatedStateVariable>SortCapabilities</relatedStateVariable></argument></argumentList>
    </action>
    <action><name>GetSystemUpdateID</name>
      <argumentList><argument><name>Id</name><direction>out</direction><relatedStateVariable>SystemUpdateID</relatedStateVariable></argument></argumentList>
    </action>
  </actionList>
  <serviceStateTable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_ObjectID</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_Result</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_BrowseFlag</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_Filter</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_SortCriteria</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_Index</name><dataType>ui4</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_Count</name><dataType>ui4</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_UpdateID</name><dataType>ui4</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>A_ARG_TYPE_SearchCriteria</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>SearchCapabilities</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>SortCapabilities</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="yes"><name>SystemUpdateID</name><dataType>ui4</dataType></stateVariable>
  </serviceStateTable>
</scpd>
"#;

const CONNECTION_MANAGER_SCPD: &str = r#"<?xml version="1.0"?>
<scpd xmlns="urn:schemas-upnp-org:service-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <actionList>
    <action><name>GetProtocolInfo</name>
      <argumentList>
        <argument><name>Source</name><direction>out</direction><relatedStateVariable>SourceProtocolInfo</relatedStateVariable></argument>
        <argument><name>Sink</name><direction>out</direction><relatedStateVariable>SinkProtocolInfo</relatedStateVariable></argument>
      </argumentList>
    </action>
  </actionList>
  <serviceStateTable>
    <stateVariable sendEvents="no"><name>SourceProtocolInfo</name><dataType>string</dataType></stateVariable>
    <stateVariable sendEvents="no"><name>SinkProtocolInfo</name><dataType>string</dataType></stateVariable>
  </serviceStateTable>
</scpd>
"#;

fn soap_browse(stream: &mut TcpStream, req: &str, st: &State) -> std::io::Result<()> {
    let body = req.split("\r\n\r\n").nth(1).unwrap_or("");
    if body.contains("GetSearchCapabilities") {
        return soap_ok(
            stream,
            "GetSearchCapabilities",
            "<SearchCaps>dc:title,dc:creator,upnp:artist,upnp:album,upnp:class</SearchCaps>",
        );
    }
    if body.contains("GetSortCapabilities") {
        return soap_ok(stream, "GetSortCapabilities", "<SortCaps></SortCaps>");
    }
    if body.contains("GetSystemUpdateID") {
        return soap_ok(stream, "GetSystemUpdateID", "<Id>1</Id>");
    }
    if body.contains("GetProtocolInfo") {
        return soap_connection_manager(stream, req);
    }

    let start: usize = soap_arg(body, "StartingIndex")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let mut count: usize = soap_arg(body, "RequestedCount")
        .and_then(|s| s.parse().ok())
        .unwrap_or(PAGE_DEFAULT);
    // UPnP: RequestedCount 0 means everything from StartingIndex.
    if count == 0 {
        count = PAGE_MAX;
    }
    count = count.min(PAGE_MAX);

    if is_soap_action(body, "Search") {
        let container = soap_arg(body, "ContainerID")
            .map(|s| decode_xml_entities(&s))
            .unwrap_or_else(|| "0".into());
        let criteria = soap_arg(body, "SearchCriteria")
            .map(|s| decode_xml_entities(&s))
            .unwrap_or_default();
        eprintln!("  search container={container:?} criteria={criteria:?} start={start} count={count}");
        let (result_xml, total) = search_library(&container, &criteria, start, count, st);
        let returned = result_xml.matches("<item").count();
        eprintln!("  search returned={returned} total={total}");
        return soap_didl(stream, "Search", &result_xml, returned, total);
    }

    let object_id = soap_arg(body, "ObjectID")
        .or_else(|| soap_arg(body, "ContainerID"))
        .map(|s| decode_xml_entities(&s))
        .unwrap_or_else(|| "0".into());
    let browse_flag = soap_arg(body, "BrowseFlag").unwrap_or_else(|| "BrowseDirectChildren".into());

    eprintln!("  browse {browse_flag} id={object_id:?} start={start} count={count}");
    let (result_xml, total) = if browse_flag == "BrowseMetadata" {
        let didl = browse_metadata(&object_id, st);
        (didl, 1usize)
    } else {
        browse_children(&object_id, start, count, st)
    };
    let returned = if browse_flag == "BrowseMetadata" {
        1
    } else {
        result_xml.matches("<container").count() + result_xml.matches("<item").count()
    };
    eprintln!("  browse returned={returned} total={total}");
    soap_didl(stream, "Browse", &result_xml, returned, total)
}

fn is_soap_action(body: &str, name: &str) -> bool {
    body.contains(&format!("<{name}")) || body.contains(&format!(":{name}"))
}

fn soap_didl(
    stream: &mut TcpStream,
    action: &str,
    result_xml: &str,
    returned: usize,
    total: usize,
) -> std::io::Result<()> {
    let escaped = xml_escape(&format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">{result_xml}</DIDL-Lite>"#
    ));
    let inner = format!(
        "<Result>{escaped}</Result><NumberReturned>{returned}</NumberReturned><TotalMatches>{total}</TotalMatches><UpdateID>1</UpdateID>"
    );
    soap_ok(stream, action, &inner)
}

fn soap_arg(body: &str, name: &str) -> Option<String> {
    let bytes = body.as_bytes();
    let mut from = 0usize;
    while from < body.len() {
        let slice = &body[from..];
        let (rel, _) = if let Some(i) = slice.find(name) {
            (i, ())
        } else {
            return None;
        };
        let abs = from + rel;
        let before_ok = abs > 0 && (bytes[abs - 1] == b'<' || bytes[abs - 1] == b':');
        let after = abs + name.len();
        let next = bytes.get(after).copied().unwrap_or(0);
        let after_ok = matches!(next, b'>' | b'/' | b' ' | b'\t' | b'\n' | b'\r');
        if before_ok && after_ok {
            let rest = &body[after..];
            let gt = rest.find('>')?;
            if rest[..gt].contains('/') {
                from = abs + 1;
                continue;
            }
            let content = &rest[gt + 1..];
            let close_plain = format!("</{name}>");
            let end = if let Some(e) = content.find(&close_plain) {
                e
            } else if let Some(e) = content.find(&format!(":{name}>")) {
                content[..e].rfind("</")?
            } else {
                from = abs + 1;
                continue;
            };
            return Some(content[..end].trim().to_string());
        }
        from = abs + 1;
    }
    None
}

fn soap_ok(stream: &mut TcpStream, action: &str, inner: &str) -> std::io::Result<()> {
    let envelope = format!(
        r#"<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body>
<u:{action}Response xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">
{inner}
</u:{action}Response>
</s:Body>
</s:Envelope>"#
    );
    respond_text(stream, 200, "text/xml; charset=\"utf-8\"", &envelope)
}

fn soap_connection_manager(stream: &mut TcpStream, req: &str) -> std::io::Result<()> {
    let body = req.split("\r\n\r\n").nth(1).unwrap_or("");
    let (action, inner) = if body.contains("GetCurrentConnectionIDs") {
        ("GetCurrentConnectionIDs", "<ConnectionIDs>0</ConnectionIDs>".to_string())
    } else if body.contains("GetCurrentConnectionInfo") {
        (
            "GetCurrentConnectionInfo",
            "<RcsID>-1</RcsID><AVTransportID>-1</AVTransportID><ProtocolInfo></ProtocolInfo>\
             <PeerConnectionManager></PeerConnectionManager><PeerConnectionID>-1</PeerConnectionID>\
             <Direction>Output</Direction><Status>OK</Status>"
                .to_string(),
        )
    } else {
        let source = SOURCE_MIMES
            .iter()
            .map(|m| format!("http-get:*:{m}:*"))
            .collect::<Vec<_>>()
            .join(",");
        ("GetProtocolInfo", format!("<Source>{source}</Source><Sink></Sink>"))
    };
    let envelope = format!(
        r#"<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body>
<u:{action}Response xmlns:u="urn:schemas-upnp-org:service:ConnectionManager:1">
{inner}
</u:{action}Response>
</s:Body>
</s:Envelope>"#
    );
    respond_text(stream, 200, "text/xml; charset=\"utf-8\"", &envelope)
}

const SOURCE_MIMES: &[&str] = &[
    "audio/mpeg",
    "audio/mp4",
    "audio/flac",
    "audio/ogg",
    "audio/x-wav",
    "video/mp4",
    "video/x-matroska",
    "video/x-msvideo",
    "image/jpeg",
    "image/png",
];

/// GENA stub: clients (LG/Samsung) subscribe before browsing and give up on 405.
fn respond_subscribe(stream: &mut TcpStream, method: &str) -> std::io::Result<()> {
    let hdr = if method == "SUBSCRIBE" {
        let sid = format!(
            "uuid:c1e20500-5ab5-4000-8000-{:012x}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_micros() as u64 & 0xffff_ffff_ffff)
                .unwrap_or(0)
        );
        format!(
            "HTTP/1.1 200 OK\r\nSERVER: Linux/5.0 UPnP/1.0 clevos-dms/0.2\r\nSID: {sid}\r\nTIMEOUT: Second-1800\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        )
    } else {
        "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
    };
    stream.write_all(hdr.as_bytes())
}

fn decode_xml_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        let Some(semi) = tail.find(';').filter(|&j| j <= 10) else {
            out.push('&');
            rest = &tail[1..];
            continue;
        };
        let ent = &tail[1..semi];
        let ch = match ent {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "amp" => Some('&'),
            e if e.starts_with("#x") || e.starts_with("#X") => {
                u32::from_str_radix(&e[2..], 16).ok().and_then(char::from_u32)
            }
            e if e.starts_with('#') => e[1..].parse().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &tail[semi + 1..];
            }
            None => {
                out.push('&');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/* ---------------- Browse tree ---------------- */

fn browse_children(object_id: &str, start: usize, count: usize, st: &State) -> (String, usize) {
    let mut all: Vec<Entry> = Vec::new();
    match object_id {
        "0" => {
            all.push(Entry::container_cls("library", "0", "Music", "object.container"));
            all.push(Entry::container("house/Videos", "0", "Videos"));
            all.push(Entry::container("house/Photos", "0", "Photos"));
            all.push(Entry::container("house", "0", "Folders"));
            all.push(Entry::container("library", "0", "Library"));
        }
        "house" => {
            for name in HOUSE_TOP {
                let p = st.cfg.house.join(name);
                if p.is_dir() {
                    all.push(Entry::container(&format!("house/{name}"), "house", name));
                }
            }
        }
        id if id.starts_with("house/") => {
            if let Some((rel, dir)) = resolve_house(st, id) {
                if dir.is_dir() {
                    // Echo the requested ObjectID so cached Nova `+` parents still match.
                    let parent = id;
                    if let Ok(rd) = fs::read_dir(&dir) {
                        let mut entries: Vec<_> = rd.flatten().collect();
                        entries.sort_by_key(|e| e.file_name());
                        for e in entries {
                            if !house_visible(&e, &rel) {
                                continue;
                            }
                            let name = e.file_name().to_string_lossy().to_string();
                            let child_rel = if rel.is_empty() {
                                name.clone()
                            } else {
                                format!("{rel}/{name}")
                            };
                            let child_id = house_object_id(&child_rel);
                            let path = e.path();
                            if path.is_dir() {
                                all.push(Entry::container(&child_id, parent, &name));
                            } else if path.is_file() {
                                all.push(Entry::Raw(house_item(
                                    &child_id, parent, &name, &path, &child_rel, st,
                                )));
                            }
                        }
                    }
                }
            }
        }
        "library" => {
            all.push(Entry::container("library/tracks", "library", "Tracks"));
            all.push(Entry::container_cls(
                "library/artists",
                "library",
                "Artists",
                "object.container",
            ));
            all.push(Entry::container_cls(
                "library/albums",
                "library",
                "Albums",
                "object.container",
            ));
            all.push(Entry::container_cls(
                "library/genres",
                "library",
                "Genres",
                "object.container.genre.musicGenre",
            ));
            all.push(Entry::container_cls(
                "library/playlists",
                "library",
                "Playlists",
                "object.container.playlistContainer",
            ));
        }
        "library/tracks" => {
            let lib = st.library.read().unwrap();
            for t in lib.all_tracks() {
                all.push(Entry::Raw(track_item(t, "library/tracks", st)));
            }
        }
        "library/artists" => {
            let lib = st.library.read().unwrap();
            for a in lib.artists() {
                let enc = enc_seg(a);
                all.push(Entry::container_cls(
                    &format!("library/artists/{enc}"),
                    "library/artists",
                    a,
                    "object.container.person.musicArtist",
                ));
            }
        }
        id if id.starts_with("library/artists/") => {
            let rest = &id["library/artists/".len()..];
            let parts: Vec<&str> = rest.splitn(2, '/').collect();
            let lib = st.library.read().unwrap();
            let artist = resolve_index_name(parts[0], |n| lib.by_artist.contains_key(n));
            let artist_enc = enc_seg(&artist);
            if parts.len() == 1 {
                for alb in lib.albums_for(&artist) {
                    let enc = enc_seg(alb);
                    all.push(Entry::container_cls(
                        &format!("library/artists/{artist_enc}/{enc}"),
                        id,
                        alb,
                        "object.container.album.musicAlbum",
                    ));
                }
            } else {
                let album = resolve_index_name(parts[1], |n| {
                    lib.by_artist
                        .get(&artist)
                        .map(|m| m.contains_key(n))
                        .unwrap_or(false)
                });
                for t in lib.tracks_artist_album(&artist, &album) {
                    all.push(Entry::Raw(track_item(t, id, st)));
                }
            }
        }
        "library/albums" => {
            let lib = st.library.read().unwrap();
            for a in lib.all_albums() {
                let enc = enc_seg(a);
                all.push(Entry::container_cls(
                    &format!("library/albums/{enc}"),
                    "library/albums",
                    a,
                    "object.container.album.musicAlbum",
                ));
            }
        }
        id if id.starts_with("library/albums/") => {
            let lib = st.library.read().unwrap();
            let album = resolve_index_name(&id["library/albums/".len()..], |n| {
                lib.by_album.contains_key(n)
            });
            for t in lib.tracks_album(&album) {
                all.push(Entry::Raw(track_item(t, id, st)));
            }
        }
        "library/genres" => {
            let lib = st.library.read().unwrap();
            for g in lib.genres() {
                let enc = enc_seg(g);
                all.push(Entry::container_cls(
                    &format!("library/genres/{enc}"),
                    "library/genres",
                    g,
                    "object.container.genre.musicGenre",
                ));
            }
        }
        id if id.starts_with("library/genres/") => {
            let lib = st.library.read().unwrap();
            let genre = resolve_index_name(&id["library/genres/".len()..], |n| {
                lib.by_genre.contains_key(n)
            });
            for t in lib.tracks_genre(&genre) {
                all.push(Entry::Raw(track_item(t, id, st)));
            }
        }
        "library/playlists" => {
            let lib = st.library.read().unwrap();
            for p in lib.playlists() {
                let enc = enc_seg(p);
                all.push(Entry::container_cls(
                    &format!("library/playlists/{enc}"),
                    "library/playlists",
                    p,
                    "object.container.playlistContainer",
                ));
            }
        }
        id if id.starts_with("library/playlists/") => {
            let lib = st.library.read().unwrap();
            let name = resolve_index_name(&id["library/playlists/".len()..], |n| {
                lib.by_playlist.contains_key(n)
            });
            for t in lib.tracks_playlist(&name) {
                all.push(Entry::Raw(track_item(t, id, st)));
            }
        }
        _ => {}
    }
    let total = all.len();
    let page: Vec<String> = all
        .into_iter()
        .skip(start)
        .take(count)
        .map(|e| e.render(st))
        .collect();
    (page.join(""), total)
}

/// Containers render lazily so childCount is only computed for the returned page.
enum Entry {
    Container {
        id: String,
        parent: String,
        title: String,
        class: String,
    },
    Raw(String),
}

impl Entry {
    fn container(id: &str, parent: &str, title: &str) -> Entry {
        Self::container_cls(id, parent, title, "object.container.storageFolder")
    }

    fn container_cls(id: &str, parent: &str, title: &str, class: &str) -> Entry {
        Entry::Container {
            id: id.to_string(),
            parent: parent.to_string(),
            title: title.to_string(),
            class: class.to_string(),
        }
    }

    fn render(self, st: &State) -> String {
        match self {
            Entry::Container {
                id,
                parent,
                title,
                class,
            } => container_n(&id, &parent, &title, child_count(&id, st), &class),
            Entry::Raw(s) => s,
        }
    }
}

/// Folders plus playable media only; LG lists choke on generic object.item rows.
fn house_visible(e: &fs::DirEntry, parent_rel: &str) -> bool {
    let name = e.file_name().to_string_lossy().to_string();
    if name.starts_with('.') || name == "$RECYCLE.BIN" || name == "@Recycle" {
        return false;
    }
    let path = e.path();
    if path.is_dir() {
        return dir_has_listable(&path, &child_rel(parent_rel, &name));
    }
    if !path.is_file() {
        return false;
    }
    let mime = content_type(&path);
    if mime == "application/octet-stream" {
        return false;
    }
    house_media_allowed(parent_rel, mime)
}

fn child_rel(parent_rel: &str, name: &str) -> String {
    if parent_rel.is_empty() {
        name.to_string()
    } else {
        format!("{parent_rel}/{name}")
    }
}

fn house_media_allowed(parent_rel: &str, mime: &str) -> bool {
    if parent_rel == "Music" || parent_rel.starts_with("Music/") {
        mime.starts_with("audio/")
    } else if parent_rel == "Photos" || parent_rel.starts_with("Photos/") {
        mime.starts_with("image/")
    } else if parent_rel == "Videos" || parent_rel.starts_with("Videos/") {
        mime.starts_with("video/")
    } else {
        mime.starts_with("audio/") || mime.starts_with("video/") || mime.starts_with("image/")
    }
}

fn dir_has_listable(path: &Path, rel: &str) -> bool {
    let Ok(rd) = fs::read_dir(path) else {
        return false;
    };
    rd.flatten().any(|e| house_visible(&e, rel))
}

fn child_count(id: &str, st: &State) -> usize {
    match id {
        "0" => 5,
        "library" => 5,
        "house" => HOUSE_TOP
            .iter()
            .filter(|n| st.cfg.house.join(n).is_dir())
            .count(),
        id if id.starts_with("house/") => resolve_house(st, id)
            .map(|(rel, d)| {
                fs::read_dir(d)
                    .ok()
                    .map(|rd| rd.flatten().filter(|e| house_visible(e, &rel)).count())
                    .unwrap_or(0)
            })
            .unwrap_or(0),
        _ => {
            let lib = st.library.read().unwrap();
            match id {
                "library/tracks" => lib.tracks.len(),
                "library/artists" => lib.by_artist.len(),
                "library/albums" => lib.by_album.len(),
                "library/genres" => lib.by_genre.len(),
                "library/playlists" => lib.by_playlist.len(),
                id if id.starts_with("library/artists/") => {
                    let rest = &id["library/artists/".len()..];
                    let mut parts = rest.splitn(2, '/');
                    let artist = resolve_index_name(parts.next().unwrap_or(""), |n| {
                        lib.by_artist.contains_key(n)
                    });
                    match parts.next() {
                        None => lib.albums_for(&artist).len(),
                        Some(alb) => {
                            let album = resolve_index_name(alb, |n| {
                                lib.by_artist
                                    .get(&artist)
                                    .map(|m| m.contains_key(n))
                                    .unwrap_or(false)
                            });
                            lib.tracks_artist_album(&artist, &album).len()
                        }
                    }
                }
                id if id.starts_with("library/albums/") => {
                    let album = resolve_index_name(&id["library/albums/".len()..], |n| {
                        lib.by_album.contains_key(n)
                    });
                    lib.tracks_album(&album).len()
                }
                id if id.starts_with("library/genres/") => {
                    let genre = resolve_index_name(&id["library/genres/".len()..], |n| {
                        lib.by_genre.contains_key(n)
                    });
                    lib.tracks_genre(&genre).len()
                }
                id if id.starts_with("library/playlists/") => {
                    let name = resolve_index_name(&id["library/playlists/".len()..], |n| {
                        lib.by_playlist.contains_key(n)
                    });
                    lib.tracks_playlist(&name).len()
                }
                _ => 0,
            }
        }
    }
}

fn browse_metadata(object_id: &str, st: &State) -> String {
    match object_id {
        "0" => container_n(
            "0",
            "-1",
            &st.cfg.friendly,
            child_count("0", st),
            "object.container",
        ),
        "house" => container_n("house", "0", "Folders", child_count("house", st), "object.container.storageFolder"),
        "library" => container_n(
            "library",
            "0",
            "Music",
            child_count("library", st),
            "object.container",
        ),
        id if id.starts_with("library/track/") => {
            let tid = &id["library/track/".len()..];
            let lib = st.library.read().unwrap();
            if let Some(t) = lib.tracks.get(tid) {
                return track_item(t, "library", st);
            }
            String::new()
        }
        id if id.starts_with("house/") => {
            if let Some((rel, path)) = resolve_house(st, id) {
                let name = path
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_else(|| rel.clone());
                let parent = house_parent_id(&rel);
                if path.is_dir() {
                    container_n(
                        id,
                        &parent,
                        &name,
                        child_count(id, st),
                        "object.container.storageFolder",
                    )
                } else {
                    house_item(id, &parent, &name, &path, &rel, st)
                }
            } else {
                String::new()
            }
        }
        _ => {
            let (parent, last) = object_id.rsplit_once('/').unwrap_or(("0", object_id));
            container_n(
                object_id,
                parent,
                &dec_seg(last),
                child_count(object_id, st),
                library_container_class(object_id),
            )
        }
    }
}

fn library_container_class(id: &str) -> &'static str {
    if id.starts_with("library/artists/") {
        if id["library/artists/".len()..].contains('/') {
            "object.container.album.musicAlbum"
        } else {
            "object.container.person.musicArtist"
        }
    } else if id.starts_with("library/albums/") {
        "object.container.album.musicAlbum"
    } else if id.starts_with("library/genres/") || id == "library/genres" {
        "object.container.genre.musicGenre"
    } else if id.starts_with("library/playlists/") || id == "library/playlists" {
        "object.container.playlistContainer"
    } else {
        "object.container.storageFolder"
    }
}

fn container_n(id: &str, parent: &str, title: &str, children: usize, class: &str) -> String {
    format!(
        r#"<container id="{}" parentID="{}" childCount="{children}" restricted="1" searchable="1"><dc:title>{}</dc:title><upnp:class>{class}</upnp:class></container>"#,
        xml_escape(id),
        xml_escape(parent),
        xml_escape(title)
    )
}

fn house_audio_tags(rel: &str) -> (String, String, String) {
    let parts: Vec<&str> = rel.split('/').filter(|s| !s.is_empty()).collect();
    let file = parts.last().copied().unwrap_or(rel);
    let title = Path::new(file)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| file.to_string());
    if parts.len() >= 4 && parts[0] == "Music" && parts[1] == "Library" {
        (parts[2].to_string(), parts[3].to_string(), title)
    } else if parts.len() >= 3 && parts[0] == "Music" {
        (String::new(), parts[1].to_string(), title)
    } else {
        (String::new(), String::new(), title)
    }
}

fn folder_art_url(st: &State, rel: &str) -> Option<String> {
    let parent = Path::new(rel).parent()?;
    let dir = st.cfg.house.join(parent);
    for name in ["folder.jpg", "cover.jpg", "Cover.jpg", "Album.jpg", "front.jpg"] {
        let p = dir.join(name);
        if p.is_file() {
            let art_rel = if parent.as_os_str().is_empty() {
                name.to_string()
            } else {
                format!("{}/{}", parent.to_string_lossy().replace('\\', "/"), name)
            };
            return Some(format!(
                "{}/media/house/{}",
                base_url(st),
                encode_path_segs(&art_rel)
            ));
        }
    }
    None
}

fn house_item(id: &str, parent: &str, title: &str, path: &Path, rel: &str, st: &State) -> String {
    let url = format!(
        "{}/media/house/{}",
        base_url(st),
        encode_path_segs(rel)
    );
    let mime = content_type(path);
    let class = upnp_class(mime);
    let proto = format!("http-get:*:{mime}:{DLNA_FEATURES}");
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if mime.starts_with("audio/") {
        let (artist, album, track_title) = house_audio_tags(rel);
        let art = folder_art_url(st, rel)
            .map(|u| format!("<upnp:albumArtURI>{}</upnp:albumArtURI>", xml_escape(&u)))
            .unwrap_or_default();
        format!(
            r#"<item id="{}" parentID="{}" restricted="1"><dc:title>{}</dc:title><dc:creator>{}</dc:creator><upnp:artist>{}</upnp:artist><upnp:album>{}</upnp:album><upnp:class>{class}</upnp:class>{art}<res protocolInfo="{proto}" size="{size}">{}</res></item>"#,
            xml_escape(id),
            xml_escape(parent),
            xml_escape(&track_title),
            xml_escape(&artist),
            xml_escape(&artist),
            xml_escape(&album),
            xml_escape(&url)
        )
    } else {
        format!(
            r#"<item id="{}" parentID="{}" restricted="1"><dc:title>{}</dc:title><upnp:class>{class}</upnp:class><res protocolInfo="{proto}" size="{size}">{}</res></item>"#,
            xml_escape(id),
            xml_escape(parent),
            xml_escape(title),
            xml_escape(&url)
        )
    }
}

fn track_mime(t: &Track) -> &'static str {
    let p = if !t.local_path.is_empty() {
        t.local_path.as_str()
    } else {
        t.path.as_str()
    };
    let mime = content_type(Path::new(p));
    if mime.starts_with("audio/") {
        mime
    } else {
        "audio/mpeg"
    }
}

fn track_item(t: &Track, parent: &str, st: &State) -> String {
    let id = format!("library/track/{}", t.id);
    let url = format!("{}/media/library/{}", base_url(st), t.id);
    let mime = track_mime(t);
    let dur = if t.duration_ms > 0 {
        format!(
            " duration=\"{}\"",
            format_duration(t.duration_ms)
        )
    } else {
        String::new()
    };
    format!(
        r#"<item id="{}" parentID="{}" restricted="1"><dc:title>{}</dc:title><dc:creator>{}</dc:creator><upnp:artist>{}</upnp:artist><upnp:album>{}</upnp:album><upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo="http-get:*:{mime}:{DLNA_FEATURES}"{dur}>{}</res></item>"#,
        xml_escape(&id),
        xml_escape(parent),
        xml_escape(&t.title),
        xml_escape(&t.artist),
        xml_escape(&t.artist),
        xml_escape(&t.album),
        xml_escape(&url)
    )
}

fn search_terms(criteria: &str) -> Vec<String> {
    let mut out = Vec::new();
    let lower = criteria.to_ascii_lowercase();
    let mut rest = criteria;
    let mut rest_l = lower.as_str();
    while let Some(i) = rest_l.find("contains") {
        rest = &rest[i + "contains".len()..];
        rest_l = &rest_l[i + "contains".len()..];
        let trimmed = rest.trim_start();
        let trim_l = rest_l.trim_start();
        let quote = trimmed.chars().next().unwrap_or('\0');
        if quote == '"' || quote == '\'' {
            if let Some(end) = trimmed[1..].find(quote) {
                let term = trimmed[1..1 + end].trim();
                if !term.is_empty() {
                    out.push(term.to_ascii_lowercase());
                }
                rest = &trimmed[1 + end + 1..];
                rest_l = &trim_l[1 + end + 1..];
                continue;
            }
        }
    }
    out
}

fn search_library(
    container: &str,
    criteria: &str,
    start: usize,
    count: usize,
    st: &State,
) -> (String, usize) {
    let terms = search_terms(criteria);
    let want_video = criteria.contains("videoItem");
    let want_image = criteria.contains("imageItem");
    if want_video || want_image {
        return (String::new(), 0);
    }
    let lib = st.library.read().unwrap();
    let mut hits: Vec<&Track> = lib
        .all_tracks()
        .into_iter()
        .filter(|t| {
            if terms.is_empty() {
                return container == "0" || container == "library" || container.starts_with("library");
            }
            let blob = format!("{} {} {}", t.title, t.artist, t.album).to_ascii_lowercase();
            terms.iter().all(|q| blob.contains(q))
        })
        .collect();
    hits.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    let total = hits.len();
    let xml = hits
        .into_iter()
        .skip(start)
        .take(count)
        .map(|t| track_item(t, "library/tracks", st))
        .collect::<Vec<_>>()
        .join("");
    (xml, total)
}

fn format_duration(ms: u64) -> String {
    let s = ms / 1000;
    let h = s / 3600;
    let m = (s % 3600) / 60;
    let sec = s % 60;
    format!("{h}:{m:02}:{sec:02}.000")
}

/* ---------------- Media serve + Bunny proxy ---------------- */

fn serve_house(
    stream: &mut TcpStream,
    method: &str,
    req: &str,
    rel: &str,
    st: &State,
) -> std::io::Result<()> {
    let rel = percent_decode(rel);
    let path = match safe_join(&st.cfg.house, &rel) {
        Some(p) if p.is_file() => p,
        _ => return respond_text(stream, 404, "text/plain", "not found"),
    };
    serve_file(stream, method, req, &path)
}

fn serve_library(
    stream: &mut TcpStream,
    method: &str,
    req: &str,
    track_id: &str,
    st: &State,
) -> std::io::Result<()> {
    let track_id = percent_decode(track_id);
    let resolve = {
        let lib = st.library.read().unwrap();
        let Some(track) = lib.tracks.get(&track_id) else {
            return respond_text(stream, 404, "text/plain", "unknown track");
        };
        resolve_bytes(track, st.cfg.music_files.as_deref(), &lib.bunny_origin)
    };
    match resolve {
        Resolve::Local(p) => serve_file(stream, method, req, &p),
        Resolve::Remote(urls) => proxy_remote(stream, method, req, &urls),
        Resolve::Missing => respond_text(stream, 404, "text/plain", "no bytes"),
    }
}

fn parse_range(req: &str, total: u64) -> Option<(u64, u64)> {
    for line in req.lines() {
        if let Some(rest) = line
            .strip_prefix("Range:")
            .or_else(|| line.strip_prefix("range:"))
        {
            let rest = rest.trim();
            if let Some(spec) = rest.strip_prefix("bytes=") {
                let (a, b) = spec.split_once('-')?;
                let start: u64 = if a.is_empty() { 0 } else { a.parse().ok()? };
                let end: u64 = if b.is_empty() {
                    total.saturating_sub(1)
                } else {
                    b.parse().ok()?
                };
                if start <= end && end < total {
                    return Some((start, end));
                }
            }
        }
    }
    None
}

fn serve_file(stream: &mut TcpStream, method: &str, req: &str, path: &Path) -> std::io::Result<()> {
    use std::io::{Seek, SeekFrom};
    let meta = fs::metadata(path)?;
    let total = meta.len();
    let mime = content_type(path);
    if let Some((start, end)) = parse_range(req, total) {
        let len = end - start + 1;
        let extra = format!("Content-Range: bytes {start}-{end}/{total}\r\n");
        if method == "HEAD" {
            return respond_headers(stream, 206, mime, len, false, Some(&extra));
        }
        respond_headers(stream, 206, mime, len, false, Some(&extra))?;
        let mut f = fs::File::open(path)?;
        f.seek(SeekFrom::Start(start))?;
        let mut left = len;
        let mut buf = [0u8; 64 * 1024];
        while left > 0 {
            let n = left.min(buf.len() as u64) as usize;
            let got = f.read(&mut buf[..n])?;
            if got == 0 {
                break;
            }
            stream.write_all(&buf[..got])?;
            left -= got as u64;
        }
        return Ok(());
    }
    if method == "HEAD" {
        return respond_headers(stream, 200, mime, total, false, None);
    }
    respond_headers(stream, 200, mime, total, false, None)?;
    let mut f = fs::File::open(path)?;
    let mut buf = [0u8; 64 * 1024];
    loop {
        let got = f.read(&mut buf)?;
        if got == 0 {
            break;
        }
        stream.write_all(&buf[..got])?;
    }
    Ok(())
}

/// (content length, content type) of remote audio, keyed by URL, so seeks skip the HEAD probe.
fn remote_meta_cache() -> &'static Mutex<HashMap<String, (u64, String)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (u64, String)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Mirror hosts that recently failed to connect or timed out, so later tracks skip them.
fn dead_hosts() -> &'static Mutex<HashMap<String, Instant>> {
    static DEAD: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
    DEAD.get_or_init(|| Mutex::new(HashMap::new()))
}

const DEAD_HOST_TTL: Duration = Duration::from_secs(600);

fn url_host(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, r)| r);
    rest.split('/').next().unwrap_or(rest)
}

fn host_is_dead(url: &str) -> bool {
    let mut dead = dead_hosts().lock().unwrap();
    match dead.get(url_host(url)) {
        Some(at) if at.elapsed() < DEAD_HOST_TTL => true,
        Some(_) => {
            dead.remove(url_host(url));
            false
        }
        None => false,
    }
}

fn probe_remote(url: &str) -> Option<(u64, String)> {
    if let Some(hit) = remote_meta_cache().lock().unwrap().get(url) {
        return Some(hit.clone());
    }
    let out = std::process::Command::new("curl")
        .args(["-sIL", "--connect-timeout", "8", "--max-time", "15", url])
        .output()
        .ok()?;
    // curl: 6 resolve, 7 connect, 28 timeout, 35 TLS — the host is down, not just this file.
    if matches!(out.status.code(), Some(6 | 7 | 28 | 35)) {
        eprintln!("clevos-dms: mirror host down {}", url_host(url));
        dead_hosts().lock().unwrap().insert(url_host(url).to_string(), Instant::now());
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    // -L prints one header block per hop; only the final response matters.
    let last = text.rsplit("HTTP/").next()?;
    let status: u16 = last.split_whitespace().nth(1)?.parse().ok()?;
    if status != 200 {
        return None;
    }
    let header = |name: &str| {
        last.lines().find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
        })
    };
    let len: u64 = header("content-length")?.parse().ok()?;
    let ctype = header("content-type").unwrap_or_else(|| "audio/mpeg".into());
    if len == 0 || !(ctype.starts_with("audio/") || ctype == "application/octet-stream") {
        return None;
    }
    let ctype = if ctype.starts_with("audio/") { ctype } else { "audio/mpeg".into() };
    remote_meta_cache()
        .lock()
        .unwrap()
        .insert(url.to_string(), (len, ctype.clone()));
    Some((len, ctype))
}

/// Stream remote audio through curl (TLS on QTS), honouring the client's Range.
fn proxy_remote(stream: &mut TcpStream, method: &str, req: &str, urls: &[String]) -> std::io::Result<()> {
    let live: Vec<&String> = urls.iter().filter(|u| !host_is_dead(u)).collect();
    let candidates = if live.is_empty() { urls.iter().collect() } else { live };
    let Some((url, total, ctype)) = candidates
        .into_iter()
        .find_map(|u| probe_remote(u).map(|(len, ct)| (u.as_str(), len, ct)))
    else {
        return respond_text(stream, 502, "text/plain", "no mirror reachable");
    };
    let (status, start, end) = match parse_range(req, total) {
        Some((a, b)) => (206, a, b),
        None => (200, 0, total - 1),
    };
    let len = end - start + 1;
    let extra = (status == 206).then(|| format!("Content-Range: bytes {start}-{end}/{total}\r\n"));
    respond_headers(stream, status, &ctype, len, false, extra.as_deref())?;
    if method == "HEAD" {
        return Ok(());
    }
    let mut child = std::process::Command::new("curl")
        .args(["-sfL", "--connect-timeout", "8", "-r", &format!("{start}-{end}"), url])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()?;
    let mut out = child.stdout.take().expect("piped stdout");
    let copied = std::io::copy(&mut out, stream);
    let _ = child.kill();
    let _ = child.wait();
    copied.map(|_| ())
}

/* ---------------- helpers ---------------- */

fn safe_join(root: &Path, rel: &str) -> Option<PathBuf> {
    let mut out = root.to_path_buf();
    for c in Path::new(rel).components() {
        match c {
            Component::Normal(x) => out.push(x),
            Component::CurDir => {}
            _ => return None,
        }
    }
    let canon_root = fs::canonicalize(root).ok()?;
    match fs::canonicalize(&out) {
        Ok(c) if c.starts_with(&canon_root) => Some(c),
        Ok(_) => None,
        Err(_) => {
            // may not exist yet for parent check — allow if under root prefix
            if out.starts_with(root) {
                Some(out)
            } else {
                None
            }
        }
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
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "flac" => "audio/flac",
        "ogg" | "opus" => "audio/ogg",
        "wav" => "audio/x-wav",
        "mp4" | "m4v" => "video/mp4",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "application/octet-stream",
    }
}

fn upnp_class(mime: &str) -> &'static str {
    if mime.starts_with("audio/") {
        "object.item.audioItem.musicTrack"
    } else if mime.starts_with("video/") {
        "object.item.videoItem"
    } else if mime.starts_with("image/") {
        "object.item.imageItem.photo"
    } else {
        "object.item"
    }
}

fn enc_seg(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn dec_seg(s: &str) -> String {
    percent_decode(s)
}

fn encode_path_segs(rel: &str) -> String {
    rel.split('/')
        .filter(|s| !s.is_empty())
        .map(enc_seg)
        .collect::<Vec<_>>()
        .join("/")
}

fn decode_path(rel: &str) -> String {
    rel.split('/')
        .map(percent_decode)
        .collect::<Vec<_>>()
        .join("/")
}

fn house_object_id(rel: &str) -> String {
    if rel.is_empty() {
        "house".into()
    } else {
        format!("house/{}", encode_path_segs(rel))
    }
}

fn house_parent_id(rel: &str) -> String {
    match rel.rsplit_once('/') {
        Some((parent, _)) if !parent.is_empty() => house_object_id(parent),
        _ => "house".into(),
    }
}

/// Resolve a House ObjectID to the on-disk relative path.
/// Clients may send raw names, percent-encoded names, or (Nova) `+` for spaces.
fn resolve_house(st: &State, object_id: &str) -> Option<(String, PathBuf)> {
    let raw = if object_id == "house" {
        ""
    } else {
        object_id.strip_prefix("house/")?
    };
    if raw.is_empty() {
        return Some((String::new(), st.cfg.house.clone()));
    }
    let decoded = decode_path(raw);
    let mut cands = Vec::new();
    for c in [
        raw.to_string(),
        decoded.clone(),
        raw.replace('+', " "),
        decoded.replace('+', " "),
    ] {
        if !cands.iter().any(|x| x == &c) {
            cands.push(c);
        }
    }
    let canon_root = fs::canonicalize(&st.cfg.house).unwrap_or_else(|_| st.cfg.house.clone());
    for rel in cands {
        if let Some(path) = safe_join(&st.cfg.house, &rel) {
            if path.exists() {
                let disk_rel = path
                    .strip_prefix(&canon_root)
                    .ok()
                    .map(|r| r.to_string_lossy().replace('\\', "/"))
                    .filter(|s| !s.is_empty())
                    .unwrap_or(rel);
                return Some((disk_rel, path));
            }
        }
    }
    None
}

/// Match a library artist/album/genre/playlist name from a client ObjectID segment.
fn resolve_index_name(raw: &str, exists: impl Fn(&str) -> bool) -> String {
    let decoded = dec_seg(raw);
    if exists(&decoded) {
        return decoded;
    }
    let plus = decoded.replace('+', " ");
    if plus != decoded && exists(&plus) {
        return plus;
    }
    let raw_plus = dec_seg(&raw.replace('+', " "));
    if exists(&raw_plus) {
        return raw_plus;
    }
    decoded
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

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn respond_text(stream: &mut TcpStream, code: u16, ctype: &str, body: &str) -> std::io::Result<()> {
    respond_headers(stream, code, ctype, body.len() as u64, false, None)?;
    stream.write_all(body.as_bytes())?;
    Ok(())
}

fn respond_headers(
    stream: &mut TcpStream,
    code: u16,
    ctype: &str,
    len: u64,
    _headers_only: bool,
    extra: Option<&str>,
) -> std::io::Result<()> {
    let reason = match code {
        200 => "OK",
        206 => "Partial Content",
        404 => "Not Found",
        405 => "Method Not Allowed",
        502 => "Bad Gateway",
        _ => "Error",
    };
    let mut hdr = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {ctype}\r\nContent-Length: {len}\r\nConnection: close\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\n"
    );
    if let Some(e) = extra {
        hdr.push_str(e);
    }
    if code == 200 || code == 206 {
        if !ctype.starts_with("text/") {
            hdr.push_str(&format!(
                "transferMode.dlna.org: Streaming\r\ncontentFeatures.dlna.org: {DLNA_FEATURES}\r\n"
            ));
        }
    }
    hdr.push_str("\r\n");
    stream.write_all(hdr.as_bytes())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn house_ids_encode_spaces_and_plus() {
        assert_eq!(
            house_object_id("Music/Library/Capcom/Mega Man 5"),
            "house/Music/Library/Capcom/Mega%20Man%205"
        );
        assert_eq!(
            house_object_id("Library/Speak to Me + Breathe"),
            "house/Library/Speak%20to%20Me%20%2B%20Breathe"
        );
        assert_eq!(
            decode_path("Music/Library/Capcom/Mega%20Man%205"),
            "Music/Library/Capcom/Mega Man 5"
        );
        assert_eq!(
            house_parent_id("Music/Library/Capcom/Mega Man 5"),
            "house/Music/Library/Capcom"
        );
    }

    #[test]
    fn plus_fallback_keeps_literal_plus_when_present() {
        let decoded = decode_path("Speak%20to%20Me%20%2B%20Breathe");
        assert_eq!(decoded, "Speak to Me + Breathe");
        let nova = "Speak+to+Me+++Breathe";
        assert_eq!(nova.replace('+', " "), "Speak to Me   Breathe");
    }

    #[test]
    fn resolve_index_name_accepts_plus_and_percent() {
        let albums = ["Mega Man 5", "A + B"];
        let exists = |n: &str| albums.iter().any(|a| *a == n);
        assert_eq!(resolve_index_name("Mega%20Man%205", exists), "Mega Man 5");
        assert_eq!(resolve_index_name("Mega+Man+5", exists), "Mega Man 5");
        assert_eq!(resolve_index_name("A%20%2B%20B", exists), "A + B");
        assert_eq!(resolve_index_name("A + B", exists), "A + B");
    }

    #[test]
    fn soap_arg_reads_plain_and_prefixed_tags() {
        let plain = "<ObjectID>house/Music</ObjectID>";
        let prefixed = "<u:ObjectID>library/albums</u:ObjectID>";
        assert_eq!(soap_arg(plain, "ObjectID").as_deref(), Some("house/Music"));
        assert_eq!(
            soap_arg(prefixed, "ObjectID").as_deref(),
            Some("library/albums")
        );
    }

    #[test]
    fn search_terms_reads_contains_clauses() {
        let c = r#"(upnp:class derivedfrom "object.item.audioItem" and dc:title contains "Mega Man")"#;
        assert_eq!(search_terms(c), vec!["mega man"]);
    }

    #[test]
    fn house_audio_tags_from_library_path() {
        let (artist, album, title) =
            house_audio_tags("Music/Library/Capcom/Mega Man 5/02 Title Screen.mp3");
        assert_eq!(artist, "Capcom");
        assert_eq!(album, "Mega Man 5");
        assert_eq!(title, "02 Title Screen");
    }
}
