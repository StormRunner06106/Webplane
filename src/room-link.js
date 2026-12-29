// The hosted server assigns identities. A BroadcastChannel provides the
// same room protocol for two windows of a standalone copy on one device.
export class RoomLink {
  constructor(endpoint, receive, status) {
    this.receive = receive
    if (!endpoint) {
      this.local = new BroadcastChannel('skystrike.river-pass.1')
      this.id = crypto.getRandomValues(new Uint32Array(2)).join('-')
      this.local.onmessage = ({ data }) => {
        if (!data.to || data.to === this.id) receive(data)
      }
      status('Browser tabs · This device')
      this.send({ type: 'discover' })
      return
    }
    const url = new URL(endpoint, location.href)
    if (url.protocol === 'http:') url.protocol = 'ws:'
    if (url.protocol === 'https:') url.protocol = 'wss:'
    if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password)
      throw Error('Invalid server')
    if (url.pathname === '/') url.pathname = '/rooms'
    status('Connecting…')
    const socket = (this.socket = new WebSocket(url))
    socket.onmessage = ({ data }) => {
      let message
      try {
        message = JSON.parse(data)
      } catch {
        return
      }
      if (message?.type === 'hello') {
        this.id = message.id
        status('Connected · ' + url.host)
      } else if (message?.from) receive(message)
    }
    socket.onclose = () => {
      this.id = null
      status('Disconnected')
      receive({ type: 'disconnect' })
    }
  }

  send(message) {
    if (this.local) this.local.postMessage({ ...message, from: this.id })
    else if (this.socket.readyState === WebSocket.OPEN) {
      if (message.type === 'frame' && !message.state.winner && this.socket.bufferedAmount > 131072)
        return
      this.socket.send(JSON.stringify(message))
    }
  }

  close() {
    this.local?.close()
    if (this.socket) {
      this.socket.onclose = this.socket.onmessage = null
      this.socket.close()
    }
  }
}
