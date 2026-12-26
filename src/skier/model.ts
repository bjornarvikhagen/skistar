import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { U } from '../gfx';
import { clamp, damp, lerp } from '../math';
import { Closeness } from './closeness';
import { HIDDEN_PACK, type Loadout, pick } from './gear';
import {
  browMaterial,
  eyeMaterial,
  type KitOptions,
  kitMaterial,
  knitMaterial,
  locksMaterial,
  outfitMaterial,
  paint,
  skinMaterial,
  strapMaterial,
} from './materials';
import { type Pose, restPose } from './pose';
import type { Ragdoll } from './ragdoll';
import { type BoneName, Rig } from './rig';
import { makePoles, makeSkis, skiMaterial } from './skis';

/** Left, then right: everything that comes in pairs is in this order. */
const SIDES = [
  { side: 'L', out: -1 },
  { side: 'R', out: 1 },
] as const;

const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rotation = (x: number, y: number, z: number) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

/**
 * The rider: body, clothes, gear, skis and poles, and how all of it moves.
 *
 * The body is a 3D scan of a real person in snow gear, built into `rider.glb` by the scripts in `tools/rider`.
 * Helmet, goggles, face, boots, gloves and pack are separate meshes that each hang on one bone.
 */
export class SkierModel {
  readonly root = new THREE.Group();
  /** change it with `ease`, or set values directly */
  readonly pose = restPose();
  /** goggles pushed up on the helmet, so you can see the face */
  gogglesUp = false;
  /** takes effect with the next `wear` */
  hairColour = '#4a3020';
  /** where the skis are, relative to the root */
  readonly feet = [vec(-0.14, 0, 0), vec(0.14, 0, 0)];
  readonly skis: THREE.Group[];

  private closeness = new Closeness();
  private outfit = outfitMaterial(this.closeness);
  private helmet = this.kit({
    name: 'helmet',
    recolour: 'bright',
    brightness: 0.86,
  });
  private goggles = this.kit({ name: 'goggles', recolour: 'goggles' });
  private boots = this.kit({ name: 'boot', recolour: 'orange' });
  private gloves = this.kit({ name: 'glove', recolour: 'all' });
  private pack = this.kit({ name: 'pack', recolour: 'all', brightness: 0.13 });
  private beanie = knitMaterial(true, this.closeness);
  private neckWarmer = knitMaterial(false, this.closeness);
  private skin = skinMaterial(this.closeness);
  private eyes = eyeMaterial(this.closeness);
  private brows = browMaterial();
  private locks = locksMaterial(this.closeness);
  private strap = strapMaterial(this.closeness);
  /** everyone moves to their own time */
  private time = Math.random() * 10;
  private topSheet = skiMaterial();

  private rig = new Rig(this.root);
  private meshes: Record<string, THREE.Mesh> = {};
  private gogglesLifted = 0;

  constructor(
    rider: GLTF,
    private shadows = true,
  ) {
    const shapes: Record<string, THREE.BufferGeometry> = {};
    rider.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        shapes[o.name] = (o as THREE.Mesh).geometry;
      }
    });
    this.addClothes(shapes);
    this.addKit(shapes);
    this.skis = makeSkis(this.topSheet.material, shadows);
    this.root.add(...this.skis);
    const poles = makePoles(shadows);
    this.rig.bone('handL').add(poles.L);
    this.rig.bone('handR').add(poles.R);
  }

  private kit(options: KitOptions) {
    return kitMaterial(options, this.closeness);
  }

  private add<T extends THREE.Mesh>(name: string, mesh: T, parent: THREE.Object3D) {
    mesh.castShadow = mesh.receiveShadow = this.shadows;
    mesh.frustumCulled = false;
    this.meshes[name] = mesh;
    parent.add(mesh);
    return mesh;
  }

  /** What bends with the body. */
  private addClothes(shapes: Record<string, THREE.BufferGeometry>) {
    const bend = (name: string, material: THREE.Material) => {
      const mesh = new THREE.SkinnedMesh(shapes[name], material);
      mesh.bind(this.rig.skeleton, new THREE.Matrix4());
      this.add(name, mesh, this.root);
    };
    bend('body', this.outfit.material);
    bend('strap', this.strap.material);
    bend('pack', this.pack.material);
  }

  /** What hangs on one bone. */
  private addKit(shapes: Record<string, THREE.BufferGeometry>) {
    const hang = (name: string, bone: BoneName, material: THREE.Material, shape = shapes[name]) =>
      this.add(name, new THREE.Mesh(shape, material), this.rig.bone(bone));
    hang('helmet', 'head', this.helmet.material);
    for (const name of ['goggles_helmet', 'goggles_beanie']) {
      const { position, normal } = shapes[`${name}_up`].attributes;
      shapes[name].morphAttributes = { position: [position], normal: [normal] };
      hang(name, 'head', this.goggles.material);
    }
    hang('beanie', 'head', this.beanie.material);
    hang('mask', 'head', this.neckWarmer.material);
    hang('buff', 'head', this.neckWarmer.material);
    hang('face', 'head', this.skin);
    hang('eyes', 'head', this.eyes);
    hang('neck', 'head', this.skin);
    hang('hair', 'head', this.brows).castShadow = false;
    hang('locks', 'head', this.locks.material).castShadow = false; // the shadow map would show whole ribbons
    hang('bootR', 'footR', this.boots.material, shapes.boot);
    hang('bootL', 'footL', this.boots.material, shapes.boot).scale.x = -1;
    hang('gloveR', 'handR', this.gloves.material);
    hang('gloveL', 'handL', this.gloves.material);
  }

  wear(gear: Loadout) {
    const jacket = pick('jacket', gear.jacket);
    const head = pick('head', gear.head);
    const pack = pick('pack', gear.pack);
    const skis = pick('skis', gear.skis);
    const mask = pick('mask', gear.mask);
    paint(this.outfit.uniforms, ['jA', 'jB', 'jZ'], jacket.colours);
    paint(this.outfit.uniforms, ['pA', 'pB'], pick('pants', gear.pants).colours);
    this.outfit.uniforms.uPat.value = jacket.pattern ?? 0;
    paint(this.helmet.uniforms, ['cA'], head.colours);
    paint(this.beanie.uniforms, ['cA'], head.colours);
    paint(this.goggles.uniforms, ['cA', 'cB', 'cC'], pick('lens', gear.lens).colours);
    paint(this.neckWarmer.uniforms, ['cA'], mask.colours);
    paint(this.gloves.uniforms, ['cA'], pick('gloves', gear.gloves).colours);
    paint(this.pack.uniforms, ['cA'], pack.colours);
    paint(this.strap.uniforms, ['cA'], [pack.colours[1] ?? pack.colours[0]]);
    paint(this.topSheet.uniforms, ['cA', 'cB', 'cC'], skis.colours);
    this.topSheet.uniforms.uPat.value = skis.pattern ?? 0;
    paint(this.boots.uniforms, ['cA'], [skis.boot ?? '#2b2e33']);
    paint(this.locks.uniforms, ['cHair'], [this.hairColour]);

    const hasPack = pack.pattern !== HIDDEN_PACK;
    const hasBeanie = head.pattern === 1;
    const hasMask = mask.pattern === 1;
    const { meshes } = this;
    meshes.pack.visible = meshes.strap.visible = hasPack;
    meshes.beanie.visible = meshes.goggles_beanie.visible = hasBeanie;
    meshes.helmet.visible = meshes.goggles_helmet.visible = !hasBeanie;
    meshes.mask.visible = hasMask;
    meshes.buff.visible = !hasMask;
  }

  /** Moves parts of the pose towards new values. */
  ease(to: Partial<Pose>, rate: number, dt: number) {
    for (const [part, value] of Object.entries(to) as [keyof Pose, number][]) {
      this.pose[part] = damp(this.pose[part], value, rate, dt);
    }
  }

  /** Where the ragdoll's joints are, in the world. */
  joints(out: THREE.Vector3[]) {
    this.rig.readJoints(out);
    for (const joint of out) {
      joint.applyQuaternion(this.root.quaternion).add(this.root.position);
    }
  }

  /** Follows the ragdoll. 0 is fully limp, 1 is the normal pose again; the skis have their own share. */
  limp(doll: Ragdoll, keep: number, keepSkis: number) {
    this.rig.follow(doll, this.root, keep);
    const toRoot = this.root.quaternion.clone().invert();
    doll.skis.forEach((loose, i) => {
      const ski = this.skis[i];
      const at = loose.pos.clone().sub(this.root.position).applyQuaternion(toRoot);
      ski.position.copy(at.lerp(ski.position, keepSkis));
      ski.quaternion.copy(toRoot.clone().multiply(loose.turn).slerp(ski.quaternion, keepSkis));
    });
  }

  /** Call right before drawing, once the rider is where they will be drawn. */
  shade() {
    this.root.updateMatrixWorld();
    this.closeness.update(this.rig);
  }

  /** Lets the snow know where this rider is, for the soft shade around the skis. Only one rider can do this. */
  shadeSnow() {
    this.rig.bone('pelvis').getWorldPosition(U.uBody.value);
    this.skis.forEach((ski, i) => {
      ski.getWorldPosition(U.uSkis.value[i]);
      U.uSkiAlong.value[i].set(0, 0, 1).transformDirection(ski.matrixWorld);
    });
  }

  /** Turns the pose into bone rotations. Call once a frame, after changing it. */
  update(dt: number) {
    this.time += dt;
    this.blowHair(dt);
    this.gogglesLifted = damp(this.gogglesLifted, this.gogglesUp ? 1 : 0, 6, dt);
    for (const name of ['goggles_helmet', 'goggles_beanie']) {
      this.meshes[name].morphTargetInfluences![0] = this.gogglesLifted;
    }
    this.poseSkis();
    this.poseTorso();
    this.poseLegs();
    this.poseArms();
  }

  /** Hair streams back with speed, lifts in the air and swings out of a turn. */
  private blowHair(dt: number) {
    const { pose } = this;
    const speed = clamp(pose.speed / 24, 0, 1);
    const wanted = vec(
      -pose.lean * 0.035 - pose.twist * 0.04,
      speed * 0.045 + pose.air * 0.03 - pose.land * 0.02,
      speed * 0.075,
    );
    this.locks.uniforms.uSway.value.lerp(wanted, 1 - Math.exp(-7 * dt));
  }

  /** Edges tip with the lean, and the inside ski slides ahead. */
  private poseSkis() {
    const { pose, time } = this;
    const { lean, grab, push } = pose;
    const gap = lerp(0.135, 0.2, clamp(pose.crouch, 0, 1));
    const lead = clamp(lean * 0.16, -0.12, 0.12);
    const tips = pose.air * (0.1 - pose.land * 0.22 - pose.ball * 0.15) + grab * (0.3 - pose.tail * 0.85);
    SIDES.forEach(({ out }, i) => {
      const inside = Math.max(0, lean * out);
      const stride = Math.sin(time * 4.2 + i * Math.PI) * 0.1 * push;
      this.feet[i].set(out * gap, inside * 0.1 + grab * (i ? 0.1 : 0.2), -lead * out + stride);
      const crossed = grab * out * (0.32 - pose.mute * 0.1) + pose.wobble * out * 0.12;
      this.skis[i].position.copy(this.feet[i]);
      this.skis[i].quaternion.copy(
        rotation(tips * (1 - pose.brake), crossed - pose.brake * out * 0.02, -lean * 0.95),
      );
    });
  }

  /** Hips sit back and drop, moving inside the turn; the upper body stays quiet above them. */
  private poseTorso() {
    const { pose, rig, time } = this;
    const { lean, tuck, wobble, idle, reach, ball } = pose;
    const crouch = clamp(pose.crouch, 0, 1);
    const breath = Math.sin(time * 1.9) * 0.006 * (1 - clamp(pose.speed / 10, 0, 1));
    const chatter =
      Math.sin(time * 31) * Math.sin(time * 17) * 0.006 * clamp(pose.speed / 25, 0, 1) * (1 - pose.air);
    const height = lerp(0.93, 0.5, crouch) + breath + chatter;
    const hips = vec(
      Math.sin(lean * 0.92) * height + wobble * 0.05,
      Math.cos(lean * 0.92) * height + 0.02,
      lerp(0.02, 0.2, crouch) + tuck * 0.05,
    );
    const bend = lerp(0.12, 0.62, crouch) + tuck * 0.32 + ball * 0.3 - reach * 0.62;
    const twist = -pose.twist * 0.5 - pose.wrap * 0.42 - pose.grab * (pose.tail * 0.45 - pose.mute * 0.3);
    const nod = -bend * 0.32 - tuck * 0.02 + idle * Math.sin(time * 0.8) * 0.06;
    rig.put('pelvis', rotation(-bend * 0.55, twist * 0.4, -lean * 0.62), hips);
    rig.put('spine', rotation(-bend * 0.95 - tuck * 0.15, twist * 0.7, -lean * 0.42 + wobble * 0.1));
    rig.put(
      'chest',
      rotation(-bend * 1.25 - tuck * 0.32 + pose.cheer * 0.35, twist, -lean * 0.26 + wobble * 0.18),
    );
    rig.put(
      'head',
      rotation(
        nod - pose.air * 0.18 - pose.land * 0.3 + reach * 0.35 - ball * 0.25,
        twist * 0.3 - pose.wrap * 0.6 + idle * Math.sin(time * 0.47) * 0.35,
        -lean * 0.12,
      ),
    );
  }

  /** Feet stay in the bindings; knees go forwards and into the turn. */
  private poseLegs() {
    const { rig, pose } = this;
    SIDES.forEach(({ side, out }, i) => {
      const boot = this.skis[i].quaternion;
      const ankle = vec(0, 0.128, 0).applyQuaternion(boot).add(this.feet[i]);
      const knee = vec(out * 0.1 + Math.sin(pose.lean) * 0.5, 0.1, -1);
      rig.reach([`thigh${side}`, `shin${side}`, `foot${side}`], ankle, knee);
      rig.put(`foot${side}`, boot);
    });
    rig.updateHelpers('thigh', 'shin');
  }

  private poseArms() {
    const { rig, pose } = this;
    SIDES.forEach(({ side, out }, i) => {
      const elbow = vec(out * lerp(0.75, 0.35, pose.tuck), -0.55, 0.75);
      const wrist = rig.reach([`arm${side}`, `fore${side}`, `hand${side}`], this.handTarget(i, out), elbow);
      // the pole trails behind; it lies flat in a tuck, swings out in the air and hangs down when idle
      const pole = vec(out * 0.1, -0.62, 0.85)
        .lerp(vec(out * 0.03, 0.05, 1), pose.tuck)
        .lerp(vec(out * 0.35, -0.5, 0.8), pose.air * 0.6)
        .lerp(vec(out * 0.12, -1, 0.12), pose.idle * (1 - pose.cheer))
        .normalize();
      rig.aimPole(side, wrist, pole);
    });
    rig.updateHelpers('arm', 'fore');
  }

  /** Where a hand wants to be. Starts from the normal stance; each part of the pose pulls it somewhere else. */
  private handTarget(i: number, out: number) {
    const { pose, time } = this;
    const { lean, wrap } = pose;
    const crouch = clamp(pose.crouch, 0, 1);
    const hips = this.rig.frame('pelvis').at;
    const chest = this.rig.frame('chest');
    const fromHips = (x: number, y: number, z: number) => vec(hips.x + x, hips.y + y, hips.z + z);
    const fromChest = (x: number, y: number, z: number) =>
      vec(x, y, z).applyQuaternion(chest.turn).add(chest.at);
    const free = clamp(pose.air - pose.grab, 0, 1);

    const planting = pose.push * Math.sin(time * 4.2);
    const hand = vec(
      out * lerp(0.36, 0.42, crouch),
      hips.y + lerp(0.12, 0.2, crouch),
      hips.z - lerp(0.36, 0.52, crouch) + planting * out * 0.12,
    );
    hand.lerp(vec(out * 0.31, hips.y + 0.1, hips.z - 0.2), pose.idle);
    hand.x += (hips.x - pose.wobble * 0.05) * 0.35;
    hand.y -= lean * out * 0.16;
    hand.lerp(fromChest(out * 0.11, -0.03, -0.42), pose.tuck); // in front of the chin
    const drift = time * 5 + i * 2.6;
    hand.lerp(
      fromHips(out * 0.54, 0.3 + Math.sin(drift) * 0.07, -0.24 + Math.cos(drift) * 0.06),
      free * 0.85,
    );
    // arms in, spin faster
    hand.lerp(fromChest(out * 0.15 + wrap * 0.1, -0.16, -0.3), free * Math.abs(wrap) * 0.85);
    hand.lerp(fromHips(out * 0.32, 0.98, -0.12), pose.reach); // throw them up to start a flip
    hand.lerp(fromHips(out * 0.21, -0.06, -0.5), pose.ball * free); // hold the shins
    hand.lerp(fromHips(out * 0.5, 0.2, -0.42), pose.land * free); // open up and reach for the snow
    hand.lerp(this.grabTarget(i, fromHips(out * 0.58, 0.72, 0.14)), pose.grab);
    hand.lerp(vec(out * 0.5, 1.5 + Math.sin(time * 7 + i * 0.6) * 0.05, hips.z - 0.22), pose.cheer);
    return hand;
  }

  /** One hand holds the right ski, the other is up in the air. */
  private grabTarget(i: number, inTheAir: THREE.Vector3) {
    const { mute, tail } = this.pose;
    const isHolding = i === 1 ? 1 - mute : mute;
    const ski = this.feet[1];
    const onSki = vec(
      ski.x + lerp(0.07, -0.08, mute),
      ski.y + 0.1,
      ski.z + lerp(lerp(-0.32, -0.4, mute), 0.42, tail),
    );
    return inTheAir.lerp(onSki, isHolding);
  }
}
