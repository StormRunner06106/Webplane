const modes = ['form', 'pursue', 'attack', 'evade', 'regroup', 'climb', 'patrol', 'extend']

// Each instance has its own Rust pilot, including the current evasive maneuver.
export function controller(module) {
  let command
  const { decide } = new WebAssembly.Instance(module, {
    env: {
      control(x, y, z, speed, fire, mode) {
        command = { direction: [x, y, z], speed, fire: Boolean(fire), mode: modes[mode] }
      },
    },
  }).exports
  return ({
    age,
    wave,
    slot,
    position,
    velocity,
    target,
    targetVelocity,
    threat,
    floor,
    searching,
    modern,
    fired,
  }) => {
    decide(
      age,
      wave,
      slot,
      ...position,
      ...velocity,
      ...target,
      ...targetVelocity,
      threat,
      floor,
      searching,
      modern,
      fired
    )
    return command
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let think
  self.onmessage = ({ data }) => {
    if (!think) think = controller(data)
    else self.postMessage(think(data))
  }
}
