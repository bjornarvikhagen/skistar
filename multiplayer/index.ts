import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { bump } from '../src/game/bumps';
import type { Game } from '../src/game/game';
import type { Loadout } from '../src/skier/gear';
import type { Skier } from '../src/skier/skier';
import { drawMap } from '../src/ui/piste-map';
import { Connection } from './connection';
import { Lobby } from './lobby';
import { type Frame, type Player, STEP_MS, VILLAGE } from './protocol';
import { capture, liftSeat, Rider } from './rider';

export class Multiplayer {
  private lobby: Lobby;
  private map;
  private riders = new Map<number, Rider>();
  private spare: Rider[] = [];
  private nextSend = 0;
  private last: Frame | null = null;

  constructor(
    private game: Game,
    private skier: GLTF,
  ) {
    this.map = drawMap(game.mountain, 110, 300);
    this.lobby = new Lobby(this.connection, (text) => game.ui.toast(text));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.last) {
        this.connection.send({
          type: 'move',
          frame: { ...this.last, time: this.connection.now, vel: [0, 0, 0], paused: true },
        });
      }
    });
    addEventListener('pagehide', () => this.connection.leave());
  }

  private connection = new Connection({
    waiting: () => this.lobby.waiting,
    status: (text, pending) => this.lobby.status(text, pending),
    room: (players, place) => this.room(players, place),
    move: (id, frame) => {
      this.riders.get(id)?.receive(frame, this.connection.now);
      this.lobby.update(id, frame);
    },
    bump: (id, [x, z]) => {
      const rider = this.riders.get(id);
      if (rider) {
        this.game.knock(x, z, `Crashed into ${rider.name}`);
      }
    },
    start: (place, deadline) => {
      this.lobby.close(true);
      // Line up the chair schedules after separate pauses or skips.
      const lift = this.game.world.props.lift;
      lift.skip(lift.untilBoarding(0));
      if (place === VILLAGE) {
        void this.game.startInVillage();
      } else {
        void this.game.ride(place, deadline);
      }
    },
  });

  get connected() {
    return this.connection.connected;
  }

  get seat() {
    return liftSeat(this.connection.id);
  }

  /** Start side by side. The middle pair of seats fills first. */
  get offset() {
    return this.connected ? (this.seat - 1.5) * 2 : 0;
  }

  /** One physics step of the player on skis against everyone else. */
  collide(me: Skier, dt: number) {
    for (const [to, rider] of this.riders) {
      rider.at.addScaledVector(rider.vel, dt);
      const push = bump(me, rider);
      if (push) {
        this.connection.send({ type: 'bump', to, push });
      }
    }
  }
  /** Keeps someone on foot from walking through the others. */
  push(p: THREE.Vector3, radius: number) {
    for (const { isSolid, at } of this.riders.values()) {
      const [dx, dz] = [p.x - at.x, p.z - at.z];
      const away = Math.hypot(dx, dz);
      const room = radius + 0.25;
      if (isSolid && away < room && away > 0.001 && Math.abs(p.y - at.y) < 1.5) {
        p.x = at.x + (dx / away) * room;
        p.z = at.z + (dz / away) * room;
      }
    }
  }
  /** What a falling body runs into, and what you don't stand up inside. */
  bodies(visit: (x: number, z: number, radius: number, top: number) => void) {
    for (const { isSolid, isDown, at } of this.riders.values()) {
      if (isSolid) {
        visit(at.x, at.z, 0.22, at.y + (isDown ? 0.4 : 1.7));
      }
    }
  }

  nearDoor(doorway: THREE.Vector3, reach: number) {
    for (const { latest, model } of this.riders.values()) {
      if (latest?.mode === 'walk' && model.root.position.distanceTo(doorway) < reach) {
        return true;
      }
    }
    return false;
  }

  private room(players: Player[], place: number) {
    const { lobby, connection, riders, game } = this;
    lobby.room(players, place);
    for (const [id, rider] of riders) {
      if (!players.some((p) => p.id === id)) {
        rider.leave();
        riders.delete(id);
        this.spare.push(rider);
      }
    }
    if (!players.length) {
      this.last = null;
    }
    for (const player of players) {
      const { id } = player;
      if (id === connection.id) {
        lobby.update(id, this.last);
        continue;
      }
      let rider = riders.get(id);
      if (!rider) {
        rider = this.spare.pop() ?? new Rider(game, this.skier, this.map);
        riders.set(id, rider);
        rider.join(player);
      }
      lobby.update(id, rider.latest);
    }
  }

  tick(dt: number, gear: Loadout, onMountain: boolean) {
    if (!this.connected) {
      return;
    }
    const now = performance.now();
    if (now >= this.nextSend) {
      this.nextSend = now + STEP_MS - 1;
      const result = this.game.ui.showsResult && this.last?.finished ? this.last.score : null;
      const frame = onMountain ? capture(this.game, gear, result, this.connection.now) : null;
      if (frame || this.last) {
        this.connection.send({ type: 'move', frame });
        this.lobby.update(this.connection.id, frame);
      }
      this.last = frame;
    }
    if (this.riders.size) {
      this.game.view.cam.updateMatrixWorld();
      for (const [id, rider] of this.riders) {
        rider.draw(id, dt, this.connection.now, onMountain);
      }
    }
  }
}
