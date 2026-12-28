# Skystrike

Fly a yellow fighter through a mountain valley, dodge incoming fire, and take down enemy squadrons. Skystrike is an arcade flight game built with Three.js.

![Skystrike gameplay with the player flying over a winding river toward three enemy aircraft](docs/skystrike.png)

## Play

**On Windows, double-click `run.bat`** in the project folder to open Skystrike in your default browser. On macOS, Linux, or Git Bash, run `sh run.sh` from the same folder. Keep the launchers beside `index.html`.

You can also [download index.html](https://github.com/StormRunner06106/Webplane/raw/refs/heads/main/index.html) alone and open it in a browser with WebGL 2 support. The entire game runs offline. Your first flight or fire input starts the action.

| Action | Keyboard |
| --- | --- |
| Bank left or right | Left / Right arrows or A / D |
| Climb or dive | Up / Down arrows or W / S |
| Fire | Hold Space |
| Boost | Hold Shift |
| Pause or resume | Esc or P |
| Toggle sound | M |

On a touchscreen, drag the stick to fly and hold **Fire** or **Boost**. Use the pause menu to restart.

Line up a red fighter with the crosshair. When it turns yellow, your guns will lead the target. Change direction or altitude to dodge enemy fire. You start with three lives. Clearing a wave earns 500 bonus points and restores one missing life before the next wave.

## Development

Use Node.js 22.12 or newer and npm. Run `npm ci` and `npm run dev` to start the development server. Edit files in `src/`, then run `npm run build` to regenerate the portable `index.html` at the project root.

The models and landscape are generated in JavaScript. The release embeds Three.js and the Barlow and Barlow Condensed fonts along with their license notices.
