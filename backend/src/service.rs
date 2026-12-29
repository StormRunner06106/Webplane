use crate::{rooms::Rooms, tracking::Tracker, Result};
use serde_json::{json, Value};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tungstenite::handshake::{
    machine::TryParse,
    server::{create_response, write_response, Request},
};
use tungstenite::http::{Response, StatusCode};
use tungstenite::protocol::{Role, WebSocketConfig};
use tungstenite::{Message, WebSocket};

const JSON: &str = "application/json";
const MAX_MESSAGE: usize = 128 * 1024;
const SERVICE_MARKER: &str = r#"<head><meta name="skystrike-service" content="/mission">"#;

pub struct Service {
    index: PathBuf,
    mission: Value,
    tracker: Tracker,
    rooms: Rooms,
    pub room_origin: Option<String>,
}

impl Service {
    pub fn load(dir: &Path) -> Result<Self> {
        let mut mission = read_config(&dir.join("mission.json"))?;
        if mission["version"] != 1 || !mission["id"].is_string() {
            return Err("Expected a version 1 mission with an id".into());
        }
        mission["world"] = read_config(&dir.join("world.json"))?;
        let index = dir.join("../index.html");
        if !index.is_file() {
            return Err("Missing index.html above the backend directory".into());
        }
        Ok(Self {
            index,
            mission,
            tracker: Tracker::default(),
            rooms: Rooms::default(),
            room_origin: None,
        })
    }

    pub fn serve(&self, mut stream: TcpStream) -> Result<()> {
        stream.set_read_timeout(Some(Duration::from_secs(5)))?;
        stream.set_write_timeout(Some(Duration::from_secs(5)))?;
        let Some(request) = read_request(&mut stream)? else {
            return Ok(());
        };
        let local = stream.local_addr()?;
        let path = request.uri().path();
        let remote = !stream.peer_addr()?.ip().is_loopback();
        if (remote && !matches!(path, "/" | "/index.html" | "/rooms"))
            || !trusted(&request, local, self.room_origin.as_deref())
        {
            return error(&mut stream, StatusCode::FORBIDDEN);
        }

        if request.headers().contains_key("upgrade")
            && (matches!(path, "/mission" | "/rooms") || (path == "/" && !remote))
        {
            return self.upgrade(stream, &request);
        }

        match path {
            "/" | "/index.html" => {
                // Only the local service opts the game into tracking. The on-disk file stays offline.
                let Ok(page) = fs::read_to_string(&self.index) else {
                    return error(&mut stream, StatusCode::INTERNAL_SERVER_ERROR);
                };
                let marker = if remote { "<head>" } else { SERVICE_MARKER };
                let page = page.replacen(
                    "<head>",
                    &format!(r#"{marker}<meta name="skystrike-rooms" content="/rooms">"#),
                    1,
                );
                respond(
                    &mut stream,
                    StatusCode::OK,
                    "text/html; charset=utf-8",
                    &page,
                )
            }
            "/mission.json" => {
                respond(&mut stream, StatusCode::OK, JSON, &self.mission.to_string())
            }
            "/state" => respond(
                &mut stream,
                StatusCode::OK,
                JSON,
                &self.tracker.snapshot().to_string(),
            ),
            "/mission" | "/rooms" => error(&mut stream, StatusCode::UPGRADE_REQUIRED),
            _ => error(&mut stream, StatusCode::NOT_FOUND),
        }
    }

    fn upgrade(&self, mut stream: TcpStream, request: &Request) -> Result<()> {
        let Ok(response) = create_response(request) else {
            return error(&mut stream, StatusCode::BAD_REQUEST);
        };
        write_response(&mut stream, &response)?;
        stream.set_read_timeout(Some(Duration::from_secs(60)))?;
        stream.set_nodelay(true)?;
        let config = WebSocketConfig::default()
            .read_buffer_size(4096)
            .write_buffer_size(0)
            .max_message_size(Some(MAX_MESSAGE))
            .max_frame_size(Some(MAX_MESSAGE));
        let mut socket = WebSocket::from_raw_socket(stream, Role::Server, Some(config));
        if request.uri().path() == "/rooms" {
            return self.rooms.serve(socket);
        }
        let session = (request.uri().path() == "/mission")
            .then(|| self.tracker.connect(self.mission["id"].as_str().unwrap()));
        if session.is_some() {
            let initial = json!({"type": "mission", "mission": self.mission});
            socket.send(Message::text(initial.to_string()))?;
        }

        loop {
            match socket.read()? {
                data @ (Message::Text(_) | Message::Binary(_)) => {
                    let Some(session) = &session else {
                        socket.send(data)?; // The diagnostic echo endpoint has no session.
                        continue;
                    };
                    let response = match data {
                        Message::Text(text) => session.report(&text),
                        _ => json!({"type":"error","code":"invalid_state"}),
                    };
                    socket.send(Message::text(response.to_string()))?;
                    if response["code"] == "superseded" {
                        socket.close(None)?;
                        return Ok(());
                    }
                }
                // Tungstenite queues the corresponding pong and close replies.
                Message::Ping(_) => socket.flush()?,
                Message::Close(_) => match socket.flush() {
                    Ok(()) | Err(tungstenite::Error::ConnectionClosed) => return Ok(()),
                    Err(error) => return Err(error.into()),
                },
                Message::Pong(_) | Message::Frame(_) => {}
            }
        }
    }
}

fn read_config(path: &Path) -> Result<Value> {
    let bytes = fs::read(path).map_err(|err| format!("{}: {err}", path.display()))?;
    let config: Value =
        serde_json::from_slice(&bytes).map_err(|err| format!("{}: {err}", path.display()))?;
    if !config.is_object() {
        return Err(format!("Expected an object in {}", path.display()).into());
    }
    Ok(config)
}

// Parse one HTTP/1.1 GET per socket using the same parser as the WebSocket handshake.
fn read_request(stream: &mut TcpStream) -> Result<Option<Request>> {
    let mut buffer = [0; 16384];
    let mut len = 0;
    while len < buffer.len() {
        // Browsers sometimes open spare connections without sending a request.
        let n = match stream.read(&mut buffer[len..]) {
            Err(err)
                if len == 0
                    && matches!(err.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock) =>
            {
                return Ok(None);
            }
            result => result?,
        };
        if n == 0 {
            return Ok(None);
        }
        len += n;
        match Request::try_parse(&buffer[..len]) {
            Ok(None) => continue,
            Ok(Some((used, req))) if used == len => return Ok(Some(req)),
            _ => {
                error(stream, StatusCode::BAD_REQUEST)?;
                return Ok(None);
            }
        }
    }
    error(stream, StatusCode::REQUEST_HEADER_FIELDS_TOO_LARGE)?;
    Ok(None)
}

fn trusted(request: &Request, local: std::net::SocketAddr, room_origin: Option<&str>) -> bool {
    let headers = request.headers();
    let mut hosts = headers.get_all("host").iter();
    let Some(host) = hosts.next().and_then(|value| value.to_str().ok()) else {
        return false;
    };
    if hosts.next().is_some()
        || !(host == local.to_string()
            || (local.ip().is_loopback() && host == format!("localhost:{}", local.port())))
        || request.uri().authority().is_some()
    {
        return false;
    }
    // Browsers send Origin on WebSocket handshakes. Native tools may omit it.
    let mut origins = headers.get_all("origin").iter();
    let origin = origins.next();
    if origins.next().is_some() {
        return false;
    }
    if request.uri().path() == "/rooms"
        && room_origin.is_some()
        && origin.and_then(|v| v.to_str().ok()) == room_origin
    {
        return true;
    }
    !headers
        .get("sec-fetch-site")
        .is_some_and(|s| s == "cross-site")
        && origin.is_none_or(|value| value == &format!("http://{host}"))
}

fn error(stream: &mut TcpStream, status: StatusCode) -> Result<()> {
    respond(stream, status, "text/plain", &status.to_string())
}

fn respond(stream: &mut TcpStream, status: StatusCode, mime: &str, body: &str) -> Result<()> {
    let headers = Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .header("Content-Length", body.len())
        .header("Cache-Control", "no-store")
        .header("Connection", "close")
        .header("X-Content-Type-Options", "nosniff")
        .header("X-Frame-Options", "DENY")
        .header("Cross-Origin-Resource-Policy", "same-origin")
        .body(())?;
    write_response(&mut *stream, &headers)?;
    stream.write_all(body.as_bytes())?;
    Ok(())
}
