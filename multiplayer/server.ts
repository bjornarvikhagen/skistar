import { randomInt } from 'node:crypto';
import type { HttpServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { PISTES } from '../src/world/pistes.ts';
import {
  CAPACITY,
  type ClientMessage,
  CODE_LENGTH,
  canBump,
  type Frame,
  PATH,
  type Player,
  type ServerMessage,
  VILLAGE,
  validFrame,
  validPush,
} from './protocol.ts';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

interface Member extends Player {
  socket: WebSocket;
  frame: Frame | null;
  /** when this player last crashed into someone */
  bumped: number;
}

interface Room {
  code: string;
  members: Member[];
  place: number;
  emptySince: number;
}

function send(socket: WebSocket, message: ServerMessage) {
  if (socket.readyState !== WebSocket.OPEN) {
    return;
  }
  if (socket.bufferedAmount > 128 * 1024) {
    socket.terminate();
    return;
  }
  socket.send(JSON.stringify(message));
}

function announce({ members, place }: Room) {
  const players = members.map(({ id, name, waiting }) => ({ id, name, waiting }));
  for (const { socket } of members) {
    send(socket, { type: 'room', players, place });
  }
}

function respond(room: Room, player: Member, msg: ClientMessage) {
  const { members } = room;
  if (msg.type === 'move' && (msg.frame === null || validFrame(msg.frame))) {
    player.frame = msg.frame;
    for (const other of members) {
      if (other !== player) {
        send(other.socket, { type: 'move', id: player.id, frame: player.frame });
      }
    }
    return;
  }
  if (msg.type === 'bump' && validPush(msg.push)) {
    const other = members.find(({ id }) => id === msg.to);
    // one blow at a time, and only between people who are next to each other
    if (other && other !== player && Date.now() - player.bumped > 400 && canBump(player.frame, other.frame)) {
      player.bumped = Date.now();
      send(other.socket, { type: 'bump', id: player.id, push: msg.push });
    }
    return;
  }
  if (msg.type === 'wait' && typeof msg.waiting === 'boolean') {
    player.waiting = msg.waiting;
    // First to open the room chooses the destination, even if the creator leaves.
    members.splice(members.indexOf(player), 1);
    members.push(player);
    announce(room);
    return;
  }
  if (msg.type === 'pick' || msg.type === 'start') {
    if (members.find((p) => p.waiting) !== player) {
      return;
    }
    if (msg.type === 'pick') {
      if (!Number.isInteger(msg.place) || msg.place < VILLAGE || msg.place >= PISTES.length) {
        return;
      }
      room.place = msg.place;
    } else {
      // Enough time for the curtain and the game's three beats, all on one clock.
      const at = Date.now() + 3200;
      for (const p of members) {
        if (p.waiting) {
          p.waiting = false;
          send(p.socket, { type: 'start', place: room.place, at });
        }
      }
    }
    announce(room);
    return;
  }
  player.socket.close(1008, 'Invalid message');
}

/** Share the game's HTTP port. Leave the dev server's own WebSocket upgrades alone. */
export function attachMultiplayer(server: HttpServer) {
  const rooms = new Map<string, Room>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    if (req.url !== PATH) {
      return;
    }
    const { origin, host } = req.headers;
    if ((origin && origin !== `http://${host}` && origin !== `https://${host}`) || wss.clients.size >= 256) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (socket) => {
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.on('error', () => socket.terminate());
    let room: Room | undefined;
    let me: Member | undefined;
    const timeout = setTimeout(() => socket.terminate(), 8000);
    const reject = (message: string) => {
      send(socket, { type: 'error', message });
      socket.close(1008);
    };
    let since = Date.now();
    let count = 0;
    socket.on('message', (data, binary) => {
      if (Date.now() - since >= 1000) {
        since = Date.now();
        count = 0;
      }
      if (binary || ++count > 50) {
        return socket.close(1008);
      }
      let msg: ClientMessage;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return socket.close(1007);
      }
      if (!msg || typeof msg !== 'object') {
        return socket.close(1008);
      }
      if (room && me) {
        return respond(room, me, msg);
      }
      if (
        msg.type !== 'enter' ||
        typeof msg.code !== 'string' ||
        typeof msg.name !== 'string' ||
        typeof msg.waiting !== 'boolean'
      ) {
        return socket.close(1008);
      }
      clearTimeout(timeout);
      if (msg.code) {
        room = rooms.get(msg.code);
        if (!room) {
          return reject('Room not found. Check the code or create a new room.');
        }
        if (room.members.length >= CAPACITY) {
          return reject('This room is full. Try again when a seat opens up.');
        }
      } else {
        let key = code();
        while (rooms.has(key)) {
          key = code();
        }
        room = { code: key, members: [], place: 0, emptySince: 0 };
        rooms.set(key, room);
      }
      const { members } = room;
      let id = 0;
      while (members.some((p) => p.id === id)) {
        id++;
      }
      const base =
        msg.name
          .replace(/[\p{C}\s]+/gu, ' ')
          .trim()
          .slice(0, 16) || `Skier ${id + 1}`;
      let name = base;
      for (let n = 2; members.some((p) => p.name === name); n++) {
        name = `${base} ${n}`;
      }
      me = { id, name, waiting: msg.waiting, frame: null, bumped: 0, socket };
      members.push(me);
      send(socket, { type: 'welcome', id, code: room.code, now: Date.now() });
      announce(room);
      for (const p of members) {
        if (p.frame) {
          send(socket, { type: 'move', id: p.id, frame: p.frame });
        }
      }
    });

    socket.on('close', () => {
      clearTimeout(timeout);
      if (room && me) {
        room.members.splice(room.members.indexOf(me), 1);
        if (!room.members.length) {
          room.emptySince = Date.now();
        }
        announce(room);
      }
    });
  });

  // Reap broken connections even if a laptop disappears without sending a close.
  const pulse = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.delete(socket)) {
        socket.terminate();
      } else {
        socket.ping();
      }
    }
    for (const [key, room] of rooms) {
      if (!room.members.length && Date.now() - room.emptySince > 30000) {
        rooms.delete(key);
      }
    }
  }, 10000);
  pulse.unref();
  server.once('close', () => {
    clearInterval(pulse);
    for (const socket of wss.clients) {
      socket.terminate();
    }
    wss.close();
  });
}
