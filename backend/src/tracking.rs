// Only the latest connection owns the snapshot. Its guard also handles an abrupt TCP drop.
use serde_json::{json, Value};
use std::sync::Mutex;

#[derive(Default)]
pub struct Tracker(Mutex<Latest>);

#[derive(Default)]
struct Latest {
    generation: u64,
    connected: bool,
    state: Option<Value>,
}

pub struct Session<'a> {
    tracker: &'a Tracker,
    generation: u64,
    mission_id: &'a str,
}

impl Tracker {
    pub fn connect<'a>(&'a self, mission_id: &'a str) -> Session<'a> {
        let mut latest = self.0.lock().unwrap();
        latest.generation += 1;
        latest.connected = true;
        latest.state = None;
        Session {
            tracker: self,
            generation: latest.generation,
            mission_id,
        }
    }

    pub fn snapshot(&self) -> Value {
        let latest = self.0.lock().unwrap();
        json!({"connected": latest.connected, "state": latest.state})
    }
}

impl Session<'_> {
    pub fn report(&self, text: &str) -> Value {
        match self.update(text) {
            Ok(seq) => json!({"type": "tracked", "seq": seq}),
            Err(code) => json!({"type": "error", "code": code}),
        }
    }

    fn update(&self, text: &str) -> Result<u64, &'static str> {
        let mut report: Value = serde_json::from_str(text).map_err(|_| "invalid_state")?;
        let state = report.get_mut("state").ok_or("invalid_state")?.take();
        let seq = state["seq"].as_u64().ok_or("invalid_state")?;
        if report["type"] != "state"
            || state
                .get("missionId")
                .is_some_and(|id| id != self.mission_id)
            || !valid_state(&state)
        {
            return Err("invalid_state");
        }

        let mut latest = self.tracker.0.lock().unwrap();
        if latest.generation != self.generation {
            return Err("superseded");
        }
        if let Some(previous) = &latest.state {
            if previous["seq"].as_u64().is_some_and(|n| n >= seq) {
                return Err("stale_sequence");
            }
        }
        latest.state = Some(state);
        Ok(seq)
    }
}

impl Drop for Session<'_> {
    fn drop(&mut self) {
        let mut latest = self.tracker.0.lock().unwrap();
        if latest.generation == self.generation {
            latest.connected = false;
        }
    }
}

fn valid_state(s: &Value) -> bool {
    matches!(
        s["status"].as_str(),
        Some("ready" | "flying" | "paused" | "exploding" | "outcome" | "lost" | "won")
    ) && s["time"].as_f64().is_some_and(|n| n >= 0.0)
        && ["wave", "score", "kills", "quota"]
            .iter()
            .all(|key| uint(&s[key]))
        && plane(&s["player"])
        && s["enemies"]
            .as_array()
            .is_some_and(|list| list.len() <= 64 && list.iter().all(|e| uint(&e["id"]) && plane(e)))
        && s["camera"].is_object()
        && s["controls"].is_object()
        && s["rounds"]
            .as_array()
            .is_some_and(|rounds| rounds.len() <= 1024 && rounds.iter().all(Value::is_object))
}

fn plane(p: &Value) -> bool {
    vector(&p["position"], 3)
        && vector(&p["velocity"], 3)
        && vector(&p["rotation"], 4)
        && p["speed"].as_f64().is_some_and(|n| n >= 0.0)
        && uint(&p["health"])
}

fn uint(n: &Value) -> bool {
    n.as_u64().is_some_and(|n| u32::try_from(n).is_ok())
}

fn vector(v: &Value, size: usize) -> bool {
    v.as_array()
        .is_some_and(|a| a.len() == size && a.iter().all(Value::is_number))
}
