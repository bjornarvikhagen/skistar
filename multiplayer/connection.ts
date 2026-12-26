import { type ClientMessage, type Frame, PATH, type Player, type ServerMessage } from './protocol';

interface Events {
  waiting(): boolean;
  status(text: string, pending?: boolean): void;
  room(players: Player[], place: number): void;
  start(place: number, deadline: number): void;
  move(id: number, frame: Frame | null): void;
  bump(id: number, push: number[]): void;
}

/** No socket until the player explicitly creates or joins a room. */
export class Connection {
  id = -1;
  code = '';
  private socket?: WebSocket;
  private retry = 0;
  private timer = 0;
  private offset = 0;
  private name = '';

  constructor(private on: Events) {}

  get connected() {
    return this.id >= 0;
  }

  /** The server's clock, which everyone in the room shares. */
  get now() {
    return performance.now() + this.offset;
  }

  send(message: ClientMessage) {
    const ws = this.socket;
    if (ws?.readyState !== WebSocket.OPEN) {
      return;
    }
    // Later poses replace a skipped pose. Leaving the mountain must always go through.
    if (message.type === 'move' && message.frame && ws.bufferedAmount >= 16384) {
      return;
    }
    ws.send(JSON.stringify(message));
  }

  enter(name: string, code: string) {
    this.name = name;
    this.on.status('Connecting…', true);
    this.connect(code);
  }

  private connect(code: string) {
    const url = new URL(PATH, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url);
    this.socket = ws;
    this.timer = window.setTimeout(() => ws.close(), 8000);
    let sent = 0;
    ws.onopen = () => {
      if (ws === this.socket) {
        sent = performance.now();
        this.send({ type: 'enter', name: this.name, code, waiting: this.on.waiting() });
      }
    };
    ws.onmessage = ({ data }) => {
      if (ws !== this.socket) {
        return;
      }
      const msg: ServerMessage = JSON.parse(data);
      switch (msg.type) {
        case 'welcome':
          clearTimeout(this.timer);
          this.offset = msg.now - (sent + performance.now()) / 2;
          this.id = msg.id;
          this.code = msg.code;
          this.retry = 0;
          this.on.status('');
          break;
        case 'room':
          this.on.room(msg.players, msg.place);
          break;
        case 'move':
          this.on.move(msg.id, msg.frame);
          break;
        case 'bump':
          this.on.bump(msg.id, msg.push);
          break;
        case 'start':
          if (this.on.waiting()) {
            this.on.start(msg.place, msg.at - this.offset);
          }
          break;
        case 'error':
          this.leave();
          this.on.status(msg.message);
          break;
      }
    };
    ws.onclose = () => {
      if (this.socket !== ws) {
        return;
      }
      clearTimeout(this.timer);
      this.id = -1;
      this.on.room([], 0);
      if (this.code && this.retry < 5) {
        this.on.status('Reconnecting…', true);
        this.timer = window.setTimeout(() => this.connect(this.code), 500 * 2 ** this.retry++);
      } else {
        this.leave();
        this.on.status('Couldn’t connect. Check that you’re using the same game server.');
      }
    };
  }

  leave() {
    clearTimeout(this.timer);
    const ws = this.socket;
    this.socket = undefined;
    ws?.close();
    this.retry = 0;
    this.code = '';
    this.id = -1;
    this.on.room([], 0);
    this.on.status('');
  }
}
