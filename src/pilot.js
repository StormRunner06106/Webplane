import wasm from './pilot.wasm?url&inline'
import PilotWorker from './pilot-worker.js?worker&inline'
import { controller } from './pilot-worker.js'

// Compile once and share the compiled code, never the pilots' mutable state.
const bytes = Uint8Array.from(atob(wasm.split(',')[1]), (c) => c.charCodeAt(0))
const module = new WebAssembly.Module(bytes)

export class Pilot {
  next = 0
  pendingSince = null

  constructor(id, local = false) {
    // Large escort battles stagger synchronous decisions instead of
    // starting a worker for every aircraft at the same time.
    if (local) {
      this.useLocalController()
      return
    }
    try {
      this.worker = new PilotWorker({ name: 'pilot-' + id })
      this.worker.onmessage = ({ data }) => {
        this.command = data
        this.pendingSince = null
      }
      this.worker.onerror = this.worker.onmessageerror = () => this.useLocalController()
      this.worker.postMessage(module)
    } catch {
      // Some browsers restrict workers for local files.
      this.useLocalController()
    }
  }

  useLocalController() {
    this.worker?.terminate()
    this.worker = null
    this.pendingSince = null
    this.local = controller(module)
  }

  decide(observation) {
    // Sample at 12 Hz, retaining at most one in-flight observation per pilot.
    if (observation.time < this.next && this.command) return this.command
    this.next = observation.time + 1 / 12
    if (this.pendingSince !== null && observation.time - this.pendingSince > 0.75) {
      this.useLocalController()
    }
    if (this.local) this.command = this.local(observation)
    else if (this.pendingSince === null) {
      this.pendingSince = observation.time
      this.worker.postMessage(observation)
    }
    // Preserve the actual spawn heading while the worker starts.
    if (!this.command) {
      const speed = Math.hypot(...observation.velocity)
      const direction = speed ? observation.velocity.map((v) => v / speed) : [0, 0, -1]
      this.command = { direction, speed: speed || 68, fire: false, mode: 'form' }
    }
    return this.command
  }

  dispose() {
    this.worker?.terminate()
    this.worker = this.local = null
  }
}
