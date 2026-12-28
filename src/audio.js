// A small Web Audio engine for the propeller, gun reports, and impacts.
let ctx, master, motor, rumble, noise, rotor, volume
let on = true
export function unlockAudio() {
  if (!on || !window.AudioContext) return
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume()
    return
  }
  ctx = new AudioContext()
  master = ctx.createGain()
  master.gain.value = 0.65
  master.connect(ctx.destination)
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  motor = ctx.createGain()
  motor.gain.value = 0
  motor.connect(master)
  rumble = ctx.createBiquadFilter()
  rumble.type = 'lowpass'
  rumble.frequency.value = 310
  rumble.connect(motor)
  const wind = ctx.createBufferSource()
  wind.buffer = noise
  wind.loop = true
  wind.connect(rumble)
  wind.start()
  rotor = ctx.createOscillator()
  rotor.type = 'triangle'
  rotor.frequency.value = 71
  volume = ctx.createGain()
  volume.gain.value = 0.14
  rotor.connect(volume).connect(motor)
  rotor.start()
}
export function toggleAudio() {
  on = !on
  if (on) unlockAudio()
  if (ctx) master.gain.setTargetAtTime(on ? 0.65 : 0, ctx.currentTime, 0.02)
  return on
}
export function engine(speed, jet = false) {
  if (!ctx) return
  const t = ctx.currentTime
  motor.gain.setTargetAtTime(speed ? 0.38 : 0, t, 0.12)
  volume.gain.setTargetAtTime(jet ? 0.025 : 0.14, t, 0.1)
  rotor.frequency.setTargetAtTime(jet ? 380 + speed * 2 : 18 + speed * 0.85, t, 0.1)
  rumble.frequency.setTargetAtTime(jet ? 440 + speed * 6 : 100 + speed * 3.75, t, 0.1)
}
export function report(type, volumeScale = 1) {
  if (!on || !ctx) return
  const heavy = type === 'boom'
  const launch = type === 'launch'
  const release = type === 'release'
  const splash = type === 'splash'
  const impact = type === 'impact' || splash
  const t = ctx.currentTime,
    duration = heavy ? 0.85 : launch ? 0.62 : splash ? 0.38 : 0.13
  const src = ctx.createBufferSource()
  src.buffer = noise
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(heavy ? 2300 : launch ? 650 : release ? 780 : impact ? 1350 : 3600, t)
  filter.frequency.exponentialRampToValueAtTime(heavy ? 64 : launch ? 4800 : 175, t + duration)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime((heavy ? 0.92 : impact ? 0.24 : 0.34) * volumeScale, t)
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
  src.connect(filter).connect(gain).connect(master)
  src.start(t)
  src.stop(t + duration)
}
