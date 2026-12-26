import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { PATH, POSE, SLOTS } from './protocol.ts';
import { attachMultiplayer } from './server.ts';

async function mountain(t) {
  const http = createServer();
  attachMultiplayer(http);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = `ws://127.0.0.1:${http.address().port}${PATH}`;
  const clients = new Set();
  t.after(() => {
    for (const ws of clients) {
      ws.terminate();
    }
    http.close();
  });
  return async (code = '', name = 'Lars') => {
    const socket = new WebSocket(url);
    clients.add(socket);
    const events = on(socket, 'message', { signal: t.signal, close: ['close'] });
    const send = (msg) => socket.send(JSON.stringify(msg));
    const next = async (type) => {
      const event = await events.next();
      assert.ok(!event.done, 'unexpected disconnect');
      const msg = JSON.parse(event.value[0].toString());
      assert.equal(msg.type, type);
      return msg;
    };
    await once(socket, 'open');
    send({ type: 'enter', name, code, waiting: true });
    return { socket, send, next };
  };
}

const frame = {
  time: 1000,
  pos: [15, 1, -10],
  vel: [0, -2, -12],
  edge: 0.2,
  skid: 0,
  air: false,
  turn: [0, 0, 0, 1],
  pose: POSE.map(() => 0),
  gear: 'on',
  changing: null,
  outfit: Object.fromEntries(SLOTS.map((k) => [k, 0])),
  goggles: false,
  mode: 'ski',
  chair: null,
  fall: null,
  score: 422,
  paused: false,
  finished: false,
};

test('rooms isolate movement, cache positions for late joiners and start only waiting players', {
  timeout: 5000,
}, async (t) => {
  const enter = await mountain(t);
  const host = await enter();
  const { code, id } = await host.next('welcome');
  assert.equal((await host.next('room')).players.length, 1);
  const stranger = await enter();
  assert.notEqual((await stranger.next('welcome')).code, code);
  await stranger.next('room');
  host.send({ type: 'move', id: 99, frame });
  host.send({ type: 'pick', place: 2 });
  await host.next('room');
  const friend = await enter(code);
  await friend.next('welcome');
  const lobby = await friend.next('room');
  assert.equal(lobby.place, 2);
  assert.deepEqual(
    lobby.players.map((p) => p.name),
    ['Lars', 'Lars 2'],
  );
  assert.deepEqual(await friend.next('move'), { type: 'move', id, frame });
  await host.next('room');
  friend.send({ type: 'pick', place: 0 });
  friend.send({ type: 'start' });
  friend.send({ type: 'wait', waiting: false });
  assert.equal((await friend.next('room')).players[1].waiting, false);
  await host.next('room');
  host.send({ type: 'start' });
  assert.equal((await host.next('start')).place, 2);
  await host.next('room');
  await friend.next('room');
  stranger.send({ type: 'start' });
  assert.equal((await stranger.next('start')).place, 0);
  friend.send({ type: 'wait', waiting: true });
  await friend.next('room');
  await host.next('room');
  host.send({ type: 'wait', waiting: true });
  await host.next('room');
  await friend.next('room');
  friend.send({ type: 'start' });
  assert.deepEqual(await host.next('start'), await friend.next('start'));
});

test('unknown and full rooms, disconnects, freed slots and invalid frames', { timeout: 5000 }, async (t) => {
  const enter = await mountain(t);
  assert.match((await (await enter('BAD000')).next('error')).message, /not found/);
  const host = await enter();
  const { code } = await host.next('welcome');
  await host.next('room');
  let last;
  for (let i = 1; i < 4; i++) {
    last = await enter(code);
    assert.equal((await last.next('welcome')).id, i);
    assert.equal((await host.next('room')).players.length, i + 1);
  }
  assert.match((await (await enter(code)).next('error')).message, /full/);
  last.socket.close();
  assert.equal((await host.next('room')).players.length, 3);
  const guest = await enter(code);
  assert.equal((await guest.next('welcome')).id, 3);
  await host.next('room');
  guest.send({ type: 'move', frame: { ...frame, pos: [null, 0, -2] } });
  assert.equal((await once(guest.socket, 'close'))[0], 1008);
  assert.equal((await host.next('room')).players.length, 3);
});

test('a crash reaches the other player, but only from someone close by', { timeout: 5000 }, async (t) => {
  const enter = await mountain(t);
  const a = await enter();
  const { code } = await a.next('welcome');
  await a.next('room');
  const b = await enter(code);
  await b.next('welcome');
  await b.next('room');
  await a.next('room');
  const push = [3, -4];
  a.send({ type: 'bump', to: 1, push }); // nobody has moved yet
  a.send({ type: 'move', frame });
  await b.next('move');
  b.send({ type: 'move', frame: { ...frame, pos: [200, 1, -10] } });
  await a.next('move');
  a.send({ type: 'bump', to: 1, push }); // far away
  b.send({ type: 'move', frame: { ...frame, pos: [16, 1, -10], mode: 'lift' } });
  await a.next('move');
  a.send({ type: 'bump', to: 1, push }); // up on the lift
  b.send({ type: 'move', frame: { ...frame, pos: [16, 1, -10] } });
  await a.next('move');
  a.send({ type: 'bump', to: 1, push });
  a.send({ type: 'bump', to: 1, push }); // the same crash again
  a.send({ type: 'bump', to: 0, push }); // into themselves
  a.send({ type: 'move', frame });
  assert.deepEqual(await b.next('bump'), { type: 'bump', id: 0, push });
  await b.next('move');
  a.send({ type: 'bump', to: 1, push: [1e9, 0] });
  assert.equal((await once(a.socket, 'close'))[0], 1008);
});
