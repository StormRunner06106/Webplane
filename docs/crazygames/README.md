# Skystrike

## Short description

Chase enemy fighters through an alpine river valley. Pull a loop, roll past incoming fire and clear the next wave before you run out of lives.

## How to play

You're flying the yellow fighter. Find the red planes on your radar and line up a shot. When the crosshair turns yellow, the guns aim ahead of the target for you. Shoot down five fighters to clear the first wave.

You start with three lives. Each wave you clear earns 500 bonus points and restores one missing life. A dive gives you speed, but you'll need room to pull up. If an enemy slips past, look out over either wing before you bank into pursuit.

## Controls

- **Arrow keys** pitch and turn. Hold Up or Down for a loop.
- **W / S** increase or decrease throttle. Hold **Shift** for a temporary boost.
- **Q / E** roll left or right.
- **A / D** look out over the left or right wing while held.
- **Space** fires the guns.
- **P** pauses or resumes. **M** toggles sound.

On a touchscreen, drag the stick to steer and hold **Fire** to shoot. Use **Boost** or **Brake** to change speed. Touch and hold either side of the scenery to look over that wing. Tap the pause button to restart.

## Submission files

Use the [CrazyGames Developer Portal](https://developer.crazygames.com/) for a single-player HTML5 Basic Launch. Use English and enable keyboard and touch. The game supports both portrait and landscape on touch devices.

- Upload only the root `index.html` as the playable build. It includes the game, fonts, enemy pilots and offline mission. It runs without the optional Rust tracking server.
- Use [landscape.jpg](landscape.jpg), [portrait.jpg](portrait.jpg) and [square.jpg](square.jpg) as the three cover images.
- Supply the silent landscape and portrait gameplay previews separately. Keep the media out of the playable build. See the [cover and preview specifications](https://docs.crazygames.com/requirements/game-covers/).

After a rebuild, run `python test/embed.py` to test the single-file game in a simulated third-party iframe. The portal also provides its own QA tool for uploaded builds.

Run `python scripts/crazygames.py` from the repository root to refresh `release/crazygames/`. The `game` folder and `Skystrike.zip` contain the same playable file. Use one of them. The staging script preserves the two locally recorded MP4s in `previews/`. These videos are stored outside Git.
