use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

static SERVER_RUNNING: AtomicBool = AtomicBool::new(false);
static SERVER_INFO: std::sync::OnceLock<Mutex<Option<(String, u16)>>> = std::sync::OnceLock::new();

fn info_lock() -> &'static Mutex<Option<(String, u16)>> {
    SERVER_INFO.get_or_init(|| Mutex::new(None))
}

pub fn detect_lan_ip() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                return addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".to_string()
}

fn static_asset(path: &str) -> Option<(&'static str, &'static [u8])> {
    match path {
        "/" | "/index.html" => Some(("text/html; charset=utf-8", include_bytes!("../ui/index.html"))),
        "/styles.css" => Some(("text/css; charset=utf-8", include_bytes!("../ui/styles.css"))),
        "/manifest.json" => Some(("application/manifest+json; charset=utf-8", include_bytes!("../ui/manifest.json"))),
        "/sw.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/sw.js"))),
        "/icon-192.png" => Some(("image/png", include_bytes!("../ui/icon-192.png"))),
        "/icon-512.png" => Some(("image/png", include_bytes!("../ui/icon-512.png"))),
        "/js/program_data.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/js/program_data.js"))),
        "/js/skeleton_anim.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/js/skeleton_anim.js"))),
        "/js/qr_mini.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/js/qr_mini.js"))),
        "/js/nutrition_coach.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/js/nutrition_coach.js"))),
        "/js/app.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/js/app.js"))),
        "/js/pro_boost.js" => Some(("application/javascript; charset=utf-8", include_bytes!("../ui/js/pro_boost.js"))),
        "/meals/b_kwark.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/b_kwark.jpg"))),
        "/meals/b_eggs.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/b_eggs.jpg"))),
        "/meals/b_overnight.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/b_overnight.jpg"))),
        "/meals/l_chicken_rice.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/l_chicken_rice.jpg"))),
        "/meals/l_tuna_wraps.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/l_tuna_wraps.jpg"))),
        "/meals/l_lentil_egg.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/l_lentil_egg.jpg"))),
        "/meals/s_kwark_pot.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/s_kwark_pot.jpg"))),
        "/meals/s_shake.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/s_shake.jpg"))),
        "/meals/s_nuts_eggs.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/s_nuts_eggs.jpg"))),
        "/meals/d_beef_potato.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/d_beef_potato.jpg"))),
        "/meals/d_salmon_rice.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/d_salmon_rice.jpg"))),
        "/meals/d_chicken_pasta.jpg" => Some(("image/jpeg", include_bytes!("../ui/meals/d_chicken_pasta.jpg"))),
        _ => None,
    }
}

fn send_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn handle_client(mut stream: TcpStream, save_path: &PathBuf) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(4)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(4)));

    let mut buf = Vec::with_capacity(8192);
    let mut chunk = [0u8; 4096];
    let mut header_end: Option<usize> = None;
    let mut content_len: usize = 0;

    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.len() > 2 * 1024 * 1024 {
                    send_response(&mut stream, "413 Payload Too Large", "text/plain", b"Payload too large");
                    return;
                }
                if header_end.is_none() {
                    if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = Some(pos + 4);
                        let hdr_str = String::from_utf8_lossy(&buf[..pos]);
                        for line in hdr_str.lines() {
                            if let Some((k, v)) = line.split_once(':') {
                                if k.trim().eq_ignore_ascii_case("content-length") {
                                    content_len = v.trim().parse::<usize>().unwrap_or(0);
                                }
                            }
                        }
                    }
                }
                if let Some(he) = header_end {
                    if buf.len() >= he + content_len {
                        break;
                    }
                }
            }
            Err(_) => break,
        }
    }

    let Some(he) = header_end else {
        return;
    };
    let hdr_str = String::from_utf8_lossy(&buf[..he]);
    let first_line = hdr_str.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/");

    if method == "OPTIONS" {
        send_response(&mut stream, "204 No Content", "text/plain", b"");
        return;
    }

    if path == "/api/deals" && method == "GET" {
        let res = crate::nutrition::fetch_nl_weekly_deals(false)
            .unwrap_or_else(|e| json!({ "ok": false, "error": e, "deals": [] }));
        let body = serde_json::to_string(&res).unwrap_or_else(|_| "{}".to_string());
        send_response(&mut stream, "200 OK", "application/json; charset=utf-8", body.as_bytes());
        return;
    }

    if path == "/api/stores" && method == "GET" {
        let q = raw_path
            .split("q=")
            .nth(1)
            .unwrap_or("Amsterdam")
            .split('&')
            .next()
            .unwrap_or("Amsterdam")
            .replace('+', " ")
            .replace("%20", " ");
        let res = crate::nutrition::find_nearby_stores(&q)
            .unwrap_or_else(|e| json!({ "ok": false, "error": e, "stores": [] }));
        let body = serde_json::to_string(&res).unwrap_or_else(|_| "{}".to_string());
        send_response(&mut stream, "200 OK", "application/json; charset=utf-8", body.as_bytes());
        return;
    }

    if path == "/api/state" {
        if method == "GET" {
            let body = if save_path.is_file() {
                fs::read_to_string(save_path).unwrap_or_else(|_| "{}".to_string())
            } else {
                "{}".to_string()
            };
            send_response(&mut stream, "200 OK", "application/json; charset=utf-8", body.as_bytes());
            return;
        }
        if method == "POST" {
            let body_bytes = &buf[he..buf.len().min(he + content_len)];
            if let Ok(parsed) = serde_json::from_slice::<Value>(body_bytes) {
                if let Ok(pretty) = serde_json::to_string_pretty(&parsed) {
                    let _ = fs::write(save_path, pretty);
                    send_response(&mut stream, "200 OK", "application/json", br#"{"ok":true}"#);
                    return;
                }
            }
            send_response(&mut stream, "400 Bad Request", "application/json", br#"{"ok":false,"error":"Invalid JSON"}"#);
            return;
        }
    }

    if let Some((mime, bytes)) = static_asset(path) {
        send_response(&mut stream, "200 OK", mime, bytes);
    } else {
        send_response(&mut stream, "404 Not Found", "text/plain", b"Not Found");
    }
}

pub fn start_mobile_server(save_path: PathBuf) -> Value {
    if SERVER_RUNNING.load(Ordering::SeqCst) {
        if let Ok(guard) = info_lock().lock() {
            if let Some((ip, port)) = guard.as_ref() {
                return json!({
                    "ok": true,
                    "running": true,
                    "ip": ip,
                    "port": port,
                    "url": format!("http://{ip}:{port}"),
                });
            }
        }
    }

    let mut listener_opt = None;
    let mut bound_port = 7474u16;
    for port in [7474u16, 7475, 7476, 8474] {
        if let Ok(l) = TcpListener::bind(("0.0.0.0", port)) {
            bound_port = port;
            listener_opt = Some(l);
            break;
        }
    }

    let Some(listener) = listener_opt else {
        return json!({
            "ok": false,
            "running": false,
            "error": "Could not bind LAN port 7474-7476.",
        });
    };

    let _ = listener.set_nonblocking(true);
    let ip = detect_lan_ip();
    SERVER_RUNNING.store(true, Ordering::SeqCst);
    if let Ok(mut guard) = info_lock().lock() {
        *guard = Some((ip.clone(), bound_port));
    }

    thread::spawn(move || {
        while SERVER_RUNNING.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let sp = save_path.clone();
                    thread::spawn(move || handle_client(stream, &sp));
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(60));
                }
                Err(_) => {
                    thread::sleep(Duration::from_millis(120));
                }
            }
        }
    });

    json!({
        "ok": true,
        "running": true,
        "ip": ip,
        "port": bound_port,
        "url": format!("http://{ip}:{bound_port}"),
    })
}

pub fn stop_mobile_server() -> Value {
    SERVER_RUNNING.store(false, Ordering::SeqCst);
    if let Ok(mut guard) = info_lock().lock() {
        *guard = None;
    }
    json!({ "ok": true, "running": false })
}

pub fn get_mobile_server_status() -> Value {
    let running = SERVER_RUNNING.load(Ordering::SeqCst);
    if running {
        if let Ok(guard) = info_lock().lock() {
            if let Some((ip, port)) = guard.as_ref() {
                return json!({
                    "ok": true,
                    "running": true,
                    "ip": ip,
                    "port": port,
                    "url": format!("http://{ip}:{port}"),
                });
            }
        }
    }
    json!({ "ok": true, "running": false, "ip": detect_lan_ip(), "port": 7474 })
}
