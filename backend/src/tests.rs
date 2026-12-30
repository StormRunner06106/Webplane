use super::service::Service;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tungstenite::{client, client::IntoClientRequest, Message, WebSocket};

type Socket = WebSocket<TcpStream>;

struct TestServer(Arc<Service>);

impl TestServer {
    fn new() -> Self {
        Self(Arc::new(
            Service::load(Path::new(env!("CARGO_MANIFEST_DIR"))).unwrap(),
        ))
    }

    fn connect(&self) -> (TcpStream, SocketAddr, JoinHandle<bool>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let addr = listener.local_addr().unwrap();
        let service = Arc::clone(&self.0);
        let worker = thread::spawn(move || service.serve(listener.accept().unwrap().0).is_ok());
        let stream = TcpStream::connect(addr).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        (stream, addr, worker)
    }

    fn websocket(&self, path: &str) -> (Socket, JoinHandle<bool>) {
        let (stream, addr, worker) = self.connect();
        let mut request = format!("ws://{addr}{path}").into_client_request().unwrap();
        request
            .headers_mut()
            .insert("Origin", format!("http://{addr}").parse().unwrap());
        let (socket, response) = client(request, stream).unwrap();
        assert_eq!(response.status(), 101);
        (socket, worker)
    }

    fn get(&self, path: &str) -> String {
        let (mut stream, addr, worker) = self.connect();
        write!(stream, "GET {path} HTTP/1.1\r\nHost: {addr}\r\n\r\n").unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(worker.join().unwrap());
        let (head, body) = response.split_once("\r\n\r\n").unwrap();
        assert!(head.starts_with("HTTP/1.1 200"));
        assert!(head.to_lowercase().contains("cache-control: no-store"));
        body.into()
    }

    fn json(&self, path: &str) -> Value {
        serde_json::from_str(&self.get(path)).unwrap()
    }
}

fn receive(socket: &mut Socket) -> Value {
    serde_json::from_str(socket.read().unwrap().to_text().unwrap()).unwrap()
}

fn report(socket: &mut Socket, state: &Value) -> Value {
    let data = json!({"type":"state","state":state});
    socket.send(Message::text(data.to_string())).unwrap();
    receive(socket)
}

fn example(seq: u64) -> Value {
    let player = json!({"position":[1,2,3], "velocity":[0,0,-45], "rotation":[0,0,0,1], "speed":45, "health":3});
    let mut enemy = player.clone();
    enemy["id"] = json!(21);
    json!({
        "seq":seq, "time":1.25, "wave":1, "score":0, "kills":0, "quota":5, "status":"flying",
        "player":player, "enemies":[enemy], "camera":{"mode":"chase"}, "controls":{"fire":true},
        "rounds":[{"age":0.01}], "optional":{"extra":true}
    })
}

#[test]
fn serves_current_game_and_composed_mission_then_retains_last_snapshot() {
    let service = TestServer::new();
    let html = service.get("/");
    assert!(html.contains(r#"<head><meta name="skystrike-service" content="/mission">"#));
    let mission = service.json("/mission.json");
    assert_eq!(mission["version"], 1);
    assert!(mission["world"].is_object());
    assert_eq!(
        service.json("/state"),
        json!({"connected":false,"state":null})
    );

    let (mut socket, worker) = service.websocket("/mission");
    assert_eq!(
        receive(&mut socket),
        json!({"type":"mission","mission":mission})
    );
    assert_eq!(
        service.json("/state"),
        json!({"connected":true,"state":null})
    );
    let state = example(3);
    assert_eq!(
        report(&mut socket, &state),
        json!({"type":"tracked","seq":3})
    );
    assert_eq!(
        service.json("/state"),
        json!({"connected":true,"state":state})
    );
    socket.close(None).unwrap();
    assert_eq!(socket.read().unwrap(), Message::Close(None));
    assert!(worker.join().unwrap());
    assert_eq!(
        service.json("/state"),
        json!({"connected":false,"state":state})
    );
    assert_eq!(service.json("/mission.json"), mission);
}

#[test]
fn tracks_crashes_and_escort_outcomes_through_the_final_result() {
    let service = TestServer::new();
    let (mut socket, worker) = service.websocket("/mission");
    receive(&mut socket);
    for (i, status) in ["exploding", "lost", "flying", "outcome", "won"]
        .iter()
        .enumerate()
    {
        let mut state = example(i as u64 + 1);
        state["status"] = json!(status);
        assert_eq!(report(&mut socket, &state)["type"], "tracked");
        assert_eq!(service.json("/state")["state"], state);
    }
    socket.close(None).unwrap();
    assert_eq!(socket.read().unwrap(), Message::Close(None));
    assert!(worker.join().unwrap());
}

#[test]
fn rejects_stale_and_invalid_reports_and_handles_abrupt_disconnect() {
    let service = TestServer::new();
    let (mut socket, worker) = service.websocket("/mission");
    receive(&mut socket);
    report(&mut socket, &example(2));
    for invalid in ["{", "null", "[]", r#"{"type":"state","state":false}"#] {
        socket.send(Message::text(invalid)).unwrap();
        assert_eq!(receive(&mut socket)["code"], "invalid_state");
    }
    for invalid in [json!([1, 2]), json!([0, "oops", 0])] {
        let mut data = example(3);
        data["player"]["position"] = invalid;
        assert_eq!(report(&mut socket, &data)["code"], "invalid_state");
    }
    let mut other = example(3);
    other["missionId"] = json!("some-other-mission");
    assert_eq!(report(&mut socket, &other)["code"], "invalid_state");
    assert_eq!(report(&mut socket, &example(2))["code"], "stale_sequence");
    assert_eq!(report(&mut socket, &example(1))["code"], "stale_sequence");
    assert_eq!(service.json("/state")["state"], example(2));
    drop(socket);
    assert!(!worker.join().unwrap());
    assert_eq!(
        service.json("/state"),
        json!({"connected":false, "state":example(2)})
    );
}

#[test]
fn superseded_socket_cannot_overwrite_or_disconnect_latest_session() {
    let service = TestServer::new();
    let (mut old, previous) = service.websocket("/mission");
    receive(&mut old);
    report(&mut old, &example(9));
    let (mut active, current) = service.websocket("/mission");
    receive(&mut active);
    assert_eq!(service.json("/state")["state"], Value::Null);
    assert_eq!(report(&mut active, &example(0))["type"], "tracked");
    assert_eq!(report(&mut old, &example(10))["code"], "superseded");
    assert!(previous.join().unwrap());
    assert_eq!(
        service.json("/state"),
        json!({"connected":true, "state":example(0)})
    );
    active.close(None).unwrap();
    assert!(current.join().unwrap());
}

#[test]
fn checks_host_and_origin_for_http_and_websocket() {
    let service = TestServer::new();
    for (host, origin) in [
        ("other.local", ""),
        ("", "Origin: http://other.local\r\n"),
        ("", "Origin: null\r\n"),
    ] {
        let (mut stream, addr, worker) = service.connect();
        let local = addr.to_string();
        let host = if host.is_empty() { &local } else { host };
        write!(
            stream,
            "GET /state HTTP/1.1\r\nHost: {host}\r\n{origin}\r\n"
        )
        .unwrap();
        let mut text = String::new();
        stream.read_to_string(&mut text).unwrap();
        assert!(text.starts_with("HTTP/1.1 403"));
        assert!(worker.join().unwrap());
    }

    let (stream, addr, worker) = service.connect();
    let mut request = format!("ws://{addr}/mission")
        .into_client_request()
        .unwrap();
    request
        .headers_mut()
        .insert("Origin", "http://other.local".parse().unwrap());
    assert!(client(request, stream).is_err());
    assert!(worker.join().unwrap());
    assert_eq!(service.json("/state")["connected"], false);
}

#[test]
fn diagnostic_socket_echoes_text_and_binary_and_answers_ping() {
    let service = TestServer::new();
    let (mut socket, worker) = service.websocket("/");
    for message in [Message::text("skystrike"), Message::binary(vec![0, 1, 255])] {
        socket.send(message.clone()).unwrap();
        assert_eq!(socket.read().unwrap(), message);
    }
    let payload = tungstenite::Bytes::from_static(&[7, 8]);
    socket.send(Message::Ping(payload.clone())).unwrap();
    assert_eq!(socket.read().unwrap(), Message::Pong(payload));
    socket.close(None).unwrap();
    assert!(worker.join().unwrap());
    assert_eq!(service.json("/state")["connected"], false);
}

#[test]
fn lobby_announces_hosts_routes_only_admitted_controls_and_removes_closed_rooms() {
    let server = TestServer::new();
    let (mut host, h) = server.websocket("/rooms");
    let owner = receive(&mut host)["id"].clone();
    let (mut pilot, p) = server.websocket("/rooms");
    let guest = receive(&mut pilot)["id"].clone();
    let send =
        |socket: &mut Socket, value: Value| socket.send(Message::text(value.to_string())).unwrap();
    send(
        &mut host,
        json!({"type":"room","name":"SkyHunter","from":"fake"}),
    );
    let ad = receive(&mut pilot);
    assert_eq!(ad["from"], owner);
    let (mut watcher, w) = server.websocket("/rooms");
    assert_eq!(receive(&mut watcher)["type"], "hello");
    assert_eq!(receive(&mut watcher), ad);
    send(
        &mut pilot,
        json!({"type":"input","to":owner,"key":"invalid"}),
    );
    send(
        &mut pilot,
        json!({"type":"join","to":owner,"name":"Falcon"}),
    );
    let join = receive(&mut host);
    assert_eq!(join["type"], "join");
    assert_eq!(join["from"], guest);
    send(&mut host, json!({"type":"accept","to":guest}));
    assert_eq!(receive(&mut pilot)["type"], "accept");
    send(
        &mut pilot,
        json!({"type":"input","to":owner,"from":"fake","value":42}),
    );
    assert_eq!(
        receive(&mut host),
        json!({"type":"input","to":owner,"from":guest,"value":42})
    );
    send(&mut host, json!({"type":"frame","time":5}));
    assert_eq!(receive(&mut pilot)["time"], 5);
    let mut frame = json!({"type":"frame","state":{
        "winner":"B","started":true,"pilots":[
            {"id":owner,"team":"A","lives":0,"deaths":3,"hp":0,"wait":0},
            {"id":guest,"team":"B","lives":2,"deaths":1,"hp":100,"wait":0},
            {"id":"wing","team":"A","lives":1,"deaths":2,"hp":0,"wait":13},
            {"id":"ace","team":"A","lives":2,"deaths":1,"hp":75,"wait":0}
        ],"departed":[]
    }});
    send(&mut host, frame.clone());
    let ongoing = receive(&mut pilot);
    assert_eq!(ongoing["type"], "frame");
    assert_eq!(ongoing["state"]["winner"], Value::Null);
    frame["state"]["pilots"].as_array_mut().unwrap().pop();
    send(&mut host, frame.clone());
    assert_eq!(receive(&mut pilot)["state"]["winner"], Value::Null);
    frame["state"]["pilots"].as_array_mut().unwrap().pop();
    frame["state"]["departed"] = json!([{"team":"A","lives":1,"deaths":2}]);
    send(&mut host, frame.clone());
    assert_eq!(receive(&mut pilot)["state"]["winner"], Value::Null);
    frame["state"]["departed"][0] = json!({"team":"A","lives":0,"deaths":3});
    send(&mut host, frame);
    assert_eq!(receive(&mut pilot)["state"]["winner"], "B");
    for peer in [&mut pilot, &mut watcher] {
        assert_eq!(receive(peer), json!({"type":"closed","from":owner}));
    }
    send(&mut host, json!({"type":"room","name":"SkyHunter"}));
    assert_eq!(receive(&mut pilot), ad);
    assert_eq!(receive(&mut watcher), ad);
    drop(host);
    let _ = h.join().unwrap();
    for mut peer in [pilot, watcher] {
        assert_eq!(receive(&mut peer), json!({"type":"closed","from":owner}));
        peer.close(None).unwrap();
    }
    assert!(p.join().unwrap() && w.join().unwrap());
}

#[test]
fn rejects_oversized_messages() {
    let service = TestServer::new();
    let (mut socket, worker) = service.websocket("/mission");
    receive(&mut socket);
    socket
        .send(Message::binary(vec![0; 128 * 1024 + 1]))
        .unwrap();
    assert!(socket.read().is_err());
    assert!(!worker.join().unwrap());
    assert_eq!(
        service.json("/state"),
        json!({"connected":false, "state":null})
    );
}
