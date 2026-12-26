import * as THREE from 'three';
import { clamp } from '../math';

const COLOURS = ['#ff5a3c', '#ffc93c', '#3fb8e8', '#ff8fa8', '#fff4e0', '#2aa889'].map(
  (c) => new THREE.Color(c),
);
interface Piece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  turn: THREE.Euler;
  spin: THREE.Vector3;
  /** seconds left to live */
  left: number;
}
const COUNT = 900;
const jitter = () => Math.random() - 0.5;
const scatter = (x: number, y = x, z = x) => new THREE.Vector3(jitter() * x, jitter() * y, jitter() * z);

/** Paper confetti, tumbling, for gates, big landings and the finish. */
export class Confetti {
  readonly mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.055, 0.085),
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }),
    COUNT,
  );
  private pieces: Piece[] = [];
  private next = 0;
  private anyFlying = false;

  constructor() {
    this.mesh.frustumCulled = false;
    for (let i = 0; i < COUNT; i++) {
      this.pieces.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        turn: new THREE.Euler(),
        spin: new THREE.Vector3(),
        left: 0,
      });
      this.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      this.mesh.setColorAt(i, COLOURS[i % COLOURS.length]);
    }
  }

  /** Throws `count` pieces into the air. The oldest ones are used again when they run out. */
  pop(at: THREE.Vector3, vel: THREE.Vector3, count: number) {
    for (let k = 0; k < count; k++) {
      this.next = (this.next + 1) % COUNT;
      const piece = this.pieces[this.next];
      piece.pos.copy(at).add(scatter(0.3));
      piece.vel
        .copy(vel)
        .multiplyScalar(0.82)
        .add(new THREE.Vector3(jitter() * 7.5, Math.random() * 5, jitter() * 7.5));
      piece.turn.setFromVector3(scatter(6));
      piece.spin.copy(scatter(22));
      piece.left = 2.4 + Math.random() * 1.6;
    }
  }

  update(dt: number) {
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const size = new THREE.Vector3();
    const wasFlying = this.anyFlying;
    this.anyFlying = false;
    this.pieces.forEach((piece, i) => {
      if (piece.left <= 0) {
        return;
      }
      this.anyFlying = true;
      piece.left -= dt;
      piece.vel.multiplyScalar(Math.exp(-1.9 * dt));
      piece.vel.y -= 3.4 * dt;
      piece.vel.x += Math.sin(piece.left * 7 + i) * 1.6 * dt;
      piece.pos.addScaledVector(piece.vel, dt);
      piece.turn.x += piece.spin.x * dt;
      piece.turn.y += piece.spin.y * dt;
      piece.turn.z += piece.spin.z * dt;
      size.setScalar(clamp(piece.left * 2, 0, 1)); // shrinks away at the end
      this.mesh.setMatrixAt(i, matrix.compose(piece.pos, turn.setFromEuler(piece.turn), size));
    });
    if (this.anyFlying || wasFlying) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
