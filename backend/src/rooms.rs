//! Lobby and room relay. The creating tab owns the match simulation.
//! Connections have server-assigned identities. Only admitted pilots can
//! send controls, and only the room owner can publish simulation frames.
use crate::Result;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::io::ErrorKind;
use std::net::TcpStream;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tungstenite::{Message, WebSocket};

#[derive(Default)]
pub struct Rooms(Mutex<Hub>);

#[derive(Default)]
struct Hub {
    serial: u64,
    peers: HashMap<String, Peer>,
}

#[derive(Default)]
struct Peer {
    listing: Option<Message>,
    requested: Option<String>,
    joined: Option<String>,
    events: VecDeque<Message>,
    frame: Option<Message>,
    stalled: bool,
}

impl Peer {
    fn push(&mut self, msg: Message) {
        if self.events.len() < 128 {
            self.events.push_back(msg);
        } else {
            self.stalled = true;
        }
    }
}

fn packet(v: Value) -> Message {
    Message::text(v.to_string())
}

impl Hub {
    fn connect(&mut self) -> String {
        self.serial += 1;
        let id = self.serial.to_string();
        let mut p = Peer::default();
        p.push(packet(json!({"type":"hello","id":id})));
        for ad in self.peers.values().filter_map(|peer| peer.listing.clone()) {
            p.push(ad);
        }
        self.peers.insert(id.clone(), p);
        id
    }

    fn leave(&mut self, id: &str) {
        let Some(me) = self.peers.get_mut(id) else {
            return;
        };
        me.frame = None;
        let owner = me.joined.take().or(me.requested.take());
        if me.listing.take().is_some() {
            let msg = packet(json!({"type":"closed","from":id}));
            for p in self.peers.values_mut() {
                if p.joined.as_deref() == Some(id) || p.requested.as_deref() == Some(id) {
                    p.joined = None;
                    p.requested = None;
                    p.frame = None;
                }
                p.push(msg.clone());
            }
        } else if let Some(host) = owner.and_then(|key| self.peers.get_mut(&key)) {
            host.push(packet(json!({"type":"leave","from":id})));
        }
    }

    // A final frame retires the room for everyone. A result must account for
    // every admitted pilot, including respawns and seats saved for rejoining.
    fn final_score(&self, owner: &str, state: &Value) -> bool {
        let Some(pilots) = state["pilots"].as_array() else {
            return false;
        };
        if state["started"] != true
            || self.peers.iter().any(|(id, peer)| {
                (id == owner || peer.joined.as_deref() == Some(owner))
                    && !pilots.iter().any(|pilot| pilot["id"] == *id)
            })
        {
            return false;
        }
        let mut remaining = [None, None];
        let offline = state["departed"].as_array().into_iter().flatten();
        for pilot in pilots.iter().chain(offline) {
            let team = match pilot["team"].as_str() {
                Some("A") => 0,
                Some("B") => 1,
                _ => return false,
            };
            let Some(lives @ 0..=3) = pilot["lives"].as_u64() else {
                return false;
            };
            if pilot["deaths"] != 3 - lives
                || (lives == 0
                    && ((!pilot["hp"].is_null() && pilot["hp"] != 0)
                        || (!pilot["wait"].is_null() && pilot["wait"] != 0)))
            {
                return false;
            }
            *remaining[team].get_or_insert(false) |= lives > 0;
        }
        match remaining {
            [Some(true), Some(false)] => state["winner"] == "A",
            [Some(false), Some(true)] => state["winner"] == "B",
            [Some(false), Some(false)] => state["winner"] == "Draw",
            _ => false,
        }
    }

    fn route(&mut self, id: &str, mut data: Value) {
        if !data.is_object() {
            return;
        }
        data["from"] = json!(id);
        let to = data["to"].as_str().unwrap_or("").to_owned();
        let me = &self.peers[id];
        let owner = me.listing.is_some();
        match data["type"].as_str().unwrap_or("") {
            "room"
                if me.joined.is_none()
                    && me.requested.is_none()
                    && data.to_string().len() < 512 =>
            {
                let ad = packet(data);
                self.peers.get_mut(id).unwrap().listing = Some(ad.clone());
                for (key, p) in &mut self.peers {
                    if key != id {
                        p.push(ad.clone())
                    }
                }
            }
            "join" if !owner && me.joined.is_none() && me.requested.is_none() => {
                if let Some(host) = self.peers.get_mut(&to).filter(|p| p.listing.is_some()) {
                    host.push(packet(data));
                    self.peers.get_mut(id).unwrap().requested = Some(to);
                } else {
                    self.peers
                        .get_mut(id)
                        .unwrap()
                        .push(packet(json!({"type":"closed","from":to})));
                }
            }
            "accept" | "reject" if owner => {
                if let Some(guest) = self
                    .peers
                    .get_mut(&to)
                    .filter(|p| p.requested.as_deref() == Some(id))
                {
                    guest.requested = None;
                    if data["type"] == "accept" {
                        guest.joined = Some(id.to_owned())
                    }
                    guest.push(packet(data));
                }
            }
            "input" if me.joined.as_ref() == Some(&to) => {
                if let Some(host) = self.peers.get_mut(&to) {
                    host.push(packet(data))
                }
            }
            "frame" if owner => {
                let claimed = !data["state"]["winner"].is_null();
                let final_score = claimed && self.final_score(id, &data["state"]);
                if claimed && !final_score {
                    data["state"]["winner"] = Value::Null;
                }
                let msg = packet(data);
                for peer in self
                    .peers
                    .values_mut()
                    .filter(|p| p.joined.as_deref() == Some(id))
                {
                    if final_score {
                        // Preserve results even if the owner closes immediately.
                        peer.frame = None;
                        peer.push(msg.clone());
                    } else {
                        // Drop superseded motion, never queue seconds of stale flight.
                        peer.frame = Some(msg.clone());
                    }
                }
                if final_score {
                    self.leave(id);
                }
            }
            "leave" => self.leave(id),
            _ => {}
        }
    }
}

impl Rooms {
    pub fn serve(&self, mut socket: WebSocket<TcpStream>) -> Result<()> {
        socket
            .get_mut()
            .set_read_timeout(Some(Duration::from_millis(10)))?;
        let id = self.0.lock().unwrap().connect();
        let result = self.pump(&id, &mut socket);
        let mut hub = self.0.lock().unwrap();
        hub.leave(&id);
        hub.peers.remove(&id);
        result
    }

    fn pump(&self, id: &str, socket: &mut WebSocket<TcpStream>) -> Result<()> {
        let mut ping = Instant::now();
        let mut seen = ping;
        loop {
            let (events, frame) = {
                let mut hub = self.0.lock().unwrap();
                let peer = hub.peers.get_mut(id).unwrap();
                if peer.stalled {
                    return Err("Slow lobby connection".into());
                }
                (std::mem::take(&mut peer.events), peer.frame.take())
            };
            for msg in events.into_iter().chain(frame) {
                socket.send(msg)?;
            }
            if seen.elapsed() > Duration::from_secs(35) {
                return Err("Room connection timed out".into());
            }
            if ping.elapsed() > Duration::from_secs(10) {
                socket.send(Message::Ping(Default::default()))?;
                ping = Instant::now();
            }
            let msg = match socket.read() {
                Err(tungstenite::Error::Io(err))
                    if matches!(err.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock) =>
                {
                    continue
                }
                result => result?,
            };
            seen = Instant::now();
            match msg {
                Message::Text(text) => {
                    let data: Value = serde_json::from_str(&text)?;
                    if text.len() < 1024 || data["type"] == "frame" {
                        self.0.lock().unwrap().route(id, data);
                    }
                }
                Message::Ping(_) => socket.flush()?,
                Message::Close(_) => {
                    let _ = socket.flush();
                    return Ok(());
                }
                _ => {}
            }
        }
    }
}
