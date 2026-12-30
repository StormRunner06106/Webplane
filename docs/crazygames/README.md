# Skystrike

## Short description

Escort a bomber across a river plain and protect your carrier from enemy strikes. Roll through incoming fire in a propeller fighter or jet with up to 30 aircraft per side.

## How to play

In **Single player**, choose 2–30 allied aircraft including yourself and the bomber, and 1–30 enemies. Your plane launches last. Follow the cyan bomber marker, draw enemy fire away from the bomber and stop strike aircraft attacking the carrier. Keep both alive for three bombing runs against the enemy runway. You can land on that strip, but watch for the three gun batteries.

For practice, switch on **Test flight** before choosing an aircraft. Both planes can fly without enemies. Jet missiles and interceptors fire straight ahead in this mode. Aim down to see dust and sparks on land or spray and ripples on water.

Choose Classic for a yellow propeller fighter or Modern for a jet. Hold **W + Down** to take off from the aircraft carrier, then release as you climb. If you roll off the deck without lifting off, you fall into the sea. In Classic, a yellow crosshair means the guns lead the target. In Modern, use the radar to find enemies and wait for a yellow box to lock a missile onto a jet.

In **Waves**, enemy fighters launch from several airstrips and search the valleys for you. Shoot down five to clear the first wave.

Red screen edges warn you of an incoming missile. Watch its exhaust trail and turn across its path, duck behind a ridge or launch a guided interceptor. A late turn can still get you hit. Take your own shots head-on or from behind an enemy. Watch the weapon timers before your next attack.

Every fighter starts at 100% health. Guns carry 300 paired shots between reloads. A fresh enemy can survive one missile. Check the target's health bar before breaking away. Each wave you clear earns 500 bonus points and repairs up to 25 points of hull damage.

## Controls

- **Down** pulls up and **Up** dives. Hold either for a loop. **Left** and **Right** roll the wings while you fly straight. Bank and pull down to turn.
- Hold **Q** or **E** to stay banked and slide left or right with the nose steady. Release to level out and fly straight. On touchscreens use the two arrows above the stick.
- Line up with the carrier or runway, slow to about 40 m/s in Classic or 60 m/s in Modern, then center the controls and hold the wings level. The wheels drop and the plane settles. Press **L** for optional landing assist. Hard landings and scenery collisions end the flight.
- **W / S** increase or decrease speed up to 150 m/s. Slow down for tighter turns. When the speed turns orange, you lose altitude. Braking to zero in flight ends the run.
- Clouds reduce visibility between 700 and 1,000 m. At 2,000 m the engine cuts out. Release **W** or **Boost** and press it again below 1,500 m to restart and pull out of the dive.
- Press **C** or tap the camera icon to switch between cockpit and chase views. Hold **A / D** to look out over the left or right wing.
- In Classic, **Space** fires the guns and **Shift** boosts speed.
- With either aircraft, press **B** or tap **Bomb** to drop a bomb at the gold circle. Look for the **Drop bomb** cue over an enemy airfield gun. Destroying it earns 150 points. Fly at least 150 m above the runway to clear its fire. Bombs reload in four seconds.
- In Modern, **Space** fires a missile, **Shift** fires the guns and **Ctrl** intercepts incoming missiles.
- **P** pauses or resumes. **M** toggles sound.

On a touchscreen, hold **Boost** and pull the stick down for takeoff. Drag the stick to steer. Use **Fire** in Classic or **Missile**, **Gun** and **Defend** in Modern. Use **Boost** or **Brake** to change speed. Tap **Assist** for landing help. Hold either side of the scenery to look over that wing. Tap the pause button to restart or switch versions.

## Submission files

Use the [CrazyGames Developer Portal](https://developer.crazygames.com/) for a single-player HTML5 Basic Launch. Use English and enable keyboard and touch. The game supports both portrait and landscape on touch devices.

- Upload only the root `index.html` as the playable build. It includes the game, fonts, enemy pilots and offline mission. It runs without the optional Rust tracking server.
- Use [landscape.jpg](landscape.jpg), [portrait.jpg](portrait.jpg) and [square.jpg](square.jpg) as the three cover images.
- Supply the silent landscape and portrait gameplay previews separately. Keep the media out of the playable build. See the [cover and preview specifications](https://docs.crazygames.com/requirements/game-covers/).

After a rebuild, run `python test/embed.py` to test the single-file game in a simulated third-party iframe. The portal also provides its own QA tool for uploaded builds.

Run `python scripts/crazygames.py` from the repository root to refresh `release/crazygames/`. The `game` folder and `Skystrike.zip` contain the same playable file. Use one of them. The staging script preserves the two locally recorded MP4s in `previews/`. These videos are stored outside Git.
