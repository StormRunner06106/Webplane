//! Local steering decisions for one enemy. Game physics limits the actual turn rate.
#![cfg(any(target_arch = "wasm32", test))]

use std::ops::{Add, Mul, Sub};

#[derive(Clone, Copy, Debug, Default)]
struct Vector(f32, f32, f32);

impl Vector {
    fn dot(self, rhs: Self) -> f32 {
        self.0 * rhs.0 + self.1 * rhs.1 + self.2 * rhs.2
    }

    fn length(self) -> f32 {
        self.dot(self).sqrt()
    }

    fn unit_or(self, fallback: Self) -> Self {
        let length = self.length();
        if length > 0.001 {
            self * (1.0 / length)
        } else {
            fallback
        }
    }

    fn right(self) -> Self {
        Self(-self.2, 0.0, self.0).unit_or(Self(1.0, 0.0, 0.0))
    }
}

impl Add for Vector {
    type Output = Self;
    fn add(self, b: Self) -> Self {
        Self(self.0 + b.0, self.1 + b.1, self.2 + b.2)
    }
}

impl Sub for Vector {
    type Output = Self;
    fn sub(self, b: Self) -> Self {
        Self(self.0 - b.0, self.1 - b.1, self.2 - b.2)
    }
}

impl Mul<f32> for Vector {
    type Output = Self;
    fn mul(self, scale: f32) -> Self {
        Self(self.0 * scale, self.1 * scale, self.2 * scale)
    }
}

const UP: Vector = Vector(0.0, 1.0, 0.0);

struct Observation {
    age: f32,
    wave: u32,
    slot: u32,
    position: Vector,
    velocity: Vector,
    target: Vector,
    target_velocity: Vector,
    threat: bool,
    floor: f32,
    searching: bool,
    modern: bool,
    fired: bool,
}

// Keep these discriminants in sync with the names in pilot-worker.js.
#[repr(u32)]
#[derive(PartialEq, Debug)]
enum Mode {
    Form,
    Pursue,
    Attack,
    Evade,
    Regroup,
    Climb,
    Patrol,
    Extend,
}

struct Command {
    direction: Vector,
    speed: f32,
    fire: bool,
    mode: Mode,
}

#[derive(Default)]
struct Pilot {
    evade_until: f32,
    break_direction: f32,
    extend_until: f32,
    outbound: Vector,
}

impl Pilot {
    fn decide(&mut self, o: Observation) -> Command {
        let forward = o.velocity.unit_or(Vector(0.0, 0.0, -1.0));
        let side = if o.slot % 2 == 0 { -1.0 } else { 1.0 };
        let delta = o.target - o.position;
        let range = delta.length();
        let target_speed = o.target_velocity.length();
        // Match a fast target on a long tail chase, with a small closing margin.
        let top_speed = (target_speed + 32.0).clamp(if o.modern { 140.0 } else { 108.0 }, 148.0);
        let clearance = o.position.1 - o.floor;
        let command = |direction: Vector, speed: f32, mode: Mode| Command {
            direction: direction.unit_or(forward),
            speed: speed.max(52.0).min(top_speed),
            fire: mode == Mode::Attack,
            mode,
        };

        // Predict descent and pull out early, even when on an attack run.
        if clearance < 31.0 || clearance + o.velocity.1 * 0.6 < 24.0 {
            let level = Vector(forward.0, 0.0, forward.2);
            return command(level + UP * 1.3, 72.0, Mode::Climb);
        }

        // Finish a pass before looking back. The outbound direction stays
        // fixed as the aircraft banks, even when sight of the target is lost.
        if o.age < self.extend_until {
            return command(self.outbound, top_speed, Mode::Extend);
        }
        // A hit or lock can trigger a defensive break even when the attacker
        // is unseen. This maneuver needs only the pilot's own heading.
        // A sustained burst deserves one dodge followed by time to turn
        // back and counterattack, even if the attacker keeps the lock.
        let threatened =
            o.threat && o.age > 1.5 && (self.evade_until == 0.0 || o.age > self.evade_until + 2.8);
        if o.age >= self.evade_until && threatened {
            self.evade_until = o.age + 1.0;
            self.break_direction = if self.break_direction == 0.0 {
                side
            } else {
                -self.break_direction
            };
        }
        if o.age < self.evade_until {
            let vertical = if clearance < 95.0 || self.break_direction > 0.0 {
                0.6
            } else {
                -0.48
            };
            return command(
                forward * 0.38 + forward.right() * self.break_direction + UP * vertical,
                if o.modern { 114.0 } else { 94.0 },
                Mode::Evade,
            );
        }
        if o.searching {
            let cruise = if o.modern { 119.0 } else { 87.0 };
            return command(delta, cruise + 6.0 * (o.slot % 3) as f32, Mode::Patrol);
        }

        // Keep room to pass at high closing speeds, then turn back in
        // sooner. Stagger the reversals so the next pilot can attack.
        let line = delta.unit_or(forward);
        let closing = (o.velocity - o.target_velocity).dot(line);
        let on_tail =
            forward.dot(line) > 0.55 && forward.dot(o.target_velocity) > 0.6 * target_speed;
        let spacing = if o.modern { 160.0 } else { 100.0 };
        let buffer = if on_tail {
            45.0 + closing.max(0.0) * 1.6
        } else {
            spacing + closing.max(0.0) * if o.modern { 0.93 } else { 1.1 }
        };
        let close = range < buffer && closing > 0.0 && o.age > 3.0;
        if close || (o.fired && !on_tail && closing > 0.0) {
            let duration = if close { 1.65 } else { 1.15 };
            self.extend_until = o.age + duration + (o.slot % 3) as f32 * 0.18;
            let climb = if clearance > 130.0 && side > 0.0 {
                -0.24
            } else {
                0.37
            };
            self.outbound =
                forward * if close { 0.35 } else { 0.85 } + forward.right() * side + UP * climb;
            return command(self.outbound, top_speed, Mode::Extend);
        }

        let difficulty = o.wave.saturating_sub(1).min(5) as f32;
        let heading = o.target_velocity.unit_or(forward);
        let station = if o.modern { 280.0 } else { 180.0 };
        if range > 440.0 {
            // On a tail chase, ease off before catching the target. Sweep
            // different sides and heights instead of aiming all noses at it.
            let lead = delta + o.target_velocity * (range / 380.0).min(2.8);
            let flank = if o.slot == 0 { 0.0 } else { side };
            let width = if o.modern { 290.0 } else { 115.0 };
            let spread = ((range - 440.0) / 500.0).min(1.0);
            let arc = (lead.unit_or(forward).right() * (flank * width) + UP * (flank.abs() * 72.0))
                * spread;
            let speed = (target_speed + (range - station) * 0.28).min(top_speed);
            return command(lead + arc, speed, Mode::Regroup);
        }

        // A staggered crossing gives the player a short first shot. Steer to
        // moving formation points instead of snapping aircraft to a fixed path.
        let opening = 2.9 + 0.62 * o.slot as f32 - difficulty * 0.26;
        if o.age < opening && delta.dot(heading) < -25.0 {
            let (distance, offset, height) = match o.slot {
                0 => (88.0, 15.0, 3.0),
                1 => (62.0, -22.0, -9.0),
                2 => (118.0, 0.0, -8.0),
                _ => (145.0, side * 48.0, 17.0),
            };
            let error = delta + heading * distance + heading.right() * offset + UP * height;
            let velocity = o.target_velocity + error * 0.9;
            return command(velocity, velocity.length(), Mode::Form);
        }

        // Turn toward the predicted intercept. When the opponent is behind,
        // bias the reversal to a wing so pilots don't all turn the same way.
        let lead = delta + o.target_velocity * (range / 260.0).min(1.6);
        let aim = lead.unit_or(forward);
        let facing = forward.dot(aim);
        let turn = if facing < -0.4 {
            forward.right() * (side * 0.55)
        } else {
            UP * 0.0
        };
        let speed = target_speed + (range - station) * 0.24 + difficulty * 1.5;
        let in_sights = facing > 0.91 && o.age > 2.0;
        command(
            aim + turn,
            speed,
            if in_sights {
                Mode::Attack
            } else {
                Mode::Pursue
            },
        )
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use std::cell::RefCell;

    thread_local! {
        static PILOT: RefCell<Pilot> = RefCell::new(Pilot::default());
    }

    #[link(wasm_import_module = "env")]
    extern "C" {
        fn control(x: f32, y: f32, z: f32, speed: f32, fire: u32, mode: u32);
    }

    #[no_mangle]
    pub extern "C" fn decide(
        age: f32,
        wave: u32,
        slot: u32,
        x: f32,
        y: f32,
        z: f32,
        vx: f32,
        vy: f32,
        vz: f32,
        tx: f32,
        ty: f32,
        tz: f32,
        tvx: f32,
        tvy: f32,
        tvz: f32,
        threat: u32,
        floor: f32,
        searching: u32,
        modern: u32,
        fired: u32,
    ) {
        let observation = Observation {
            age,
            wave,
            slot,
            position: Vector(x, y, z),
            velocity: Vector(vx, vy, vz),
            target: Vector(tx, ty, tz),
            target_velocity: Vector(tvx, tvy, tvz),
            threat: threat != 0,
            floor,
            searching: searching != 0,
            modern: modern != 0,
            fired: fired != 0,
        };
        let output = PILOT.with(|pilot| pilot.borrow_mut().decide(observation));
        let Vector(dx, dy, dz) = output.direction;
        // SAFETY: the worker provides a synchronous callback taking scalars only.
        unsafe {
            control(
                dx,
                dy,
                dz,
                output.speed,
                output.fire as u32,
                output.mode as u32,
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tail_chase() -> Observation {
        Observation {
            age: 8.0,
            wave: 1,
            slot: 0,
            position: Vector(0.0, 66.0, 115.0),
            velocity: Vector(0.0, 0.0, -71.0),
            target: Vector(0.0, 66.0, 0.0),
            target_velocity: Vector(0.0, 0.0, -68.0),
            floor: 0.0,
            threat: false,
            searching: false,
            modern: false,
            fired: false,
        }
    }

    #[test]
    fn patrols_without_a_contact_and_holds_a_safe_tail_chase_after_firing() {
        let mut pilot = Pilot::default();
        let mut o = tail_chase();
        o.modern = true;
        o.searching = true;
        assert_eq!(pilot.decide(o).mode, Mode::Patrol);
        let mut o = tail_chase();
        o.modern = true;
        o.fired = true;
        assert_eq!(pilot.decide(o).mode, Mode::Attack);
        let mut o = tail_chase();
        o.target_velocity.2 = 68.0;
        let pass = pilot.decide(o);
        assert_eq!(pass.mode, Mode::Extend);
        assert!(!pass.fire && pass.direction.0.abs() > 0.5);
        let mut o = tail_chase();
        o.age += 1.0;
        assert_eq!(pilot.decide(o).mode, Mode::Extend);
    }

    #[test]
    fn only_fires_when_facing_a_target_in_range() {
        let mut pilot = Pilot::default();
        let mut o = tail_chase();
        o.velocity.2 = 71.0;
        assert!(!pilot.decide(o).fire);
        let mut o = tail_chase();
        o.position.2 = 450.0;
        let regroup = pilot.decide(o);
        assert_eq!(regroup.mode, Mode::Regroup);
        assert_eq!(regroup.speed, 108.0);
        assert!(pilot.decide(tail_chase()).fire);
    }

    #[test]
    fn finishes_a_break_then_reacquires() {
        let mut pilot = Pilot::default();
        let mut o = tail_chase();
        o.threat = true;
        assert_eq!(pilot.decide(o).mode, Mode::Evade);
        let mut o = tail_chase();
        o.age += 0.7;
        assert_eq!(pilot.decide(o).mode, Mode::Evade);
        let mut o = tail_chase();
        o.age += 1.5;
        assert!(pilot.decide(o).fire);
    }

    #[test]
    fn a_boosted_target_can_be_caught_without_teleporting() {
        let mut pilot = Pilot::default();
        let mut o = tail_chase();
        o.position.2 = 450.0;
        o.target_velocity.2 = -130.0;
        let command = pilot.decide(o);
        assert_eq!(command.mode, Mode::Regroup);
        assert!(command.speed > 130.0 && command.speed <= 148.0);
    }

    #[test]
    fn terrain_overrides_an_attack() {
        let mut o = tail_chase();
        o.floor = 50.0;
        let action = Pilot::default().decide(o);
        assert_eq!(action.mode, Mode::Climb);
        assert!(!action.fire && action.direction.1 > 0.5);
    }
}
