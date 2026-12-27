import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { U } from '../gfx';
import { clamp, damp, lerp, smooth } from '../math';
import { Closeness } from './closeness';
import { FarBody } from './far';
import { withFewer } from './fewer';
import { HIDDEN_PACK, type Loadout, pick } from './gear';
import {
  browMaterial,
  eyeMaterial,
  hairMaterial,
  handMaterial,
  type KitOptions,
  kitMaterial,
  knitMaterial,
  locksMaterial,
  mugMaterial,
  outfitMaterial,
  paint,
  skinMaterial,
  strapMaterial,
} from './materials';
import { type Arm, type Leg, OnFoot, type Torso } from './onfoot';
import { type Pose, restPose } from './pose';
import type { Ragdoll } from './ragdoll';
import { type BoneName, GRIP, Rig } from './rig';
import { makeMug, makePoles, makeSkis, skiMaterial } from './skis';
import * as stepIn from './step-in';

/** Left, then right: everything that comes in pairs is in this order. */
const SIDES = [
  { side: 'L', out: -1 },
  { side: 'R', out: 1 },
] as const;

const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rotation = (x: number, y: number, z: number) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

/** Scratch space for skis on the shoulder, and how each one is turned to stand on its edge there. */
const SHOULDER = { at: vec(0, 0, 0), turn: rotation(0, 0, 0), ski: rotation(0, 0, 0) };
const ON_EDGE = [rotation(0, 0, Math.PI / 2), rotation(0, 0, -Math.PI / 2)];
const BROWN = new THREE.Color(0x4a3626);

/** Someone else than the rider: shapes and pictures for head and hands. Made by `src/people/shapes.ts`. */
export interface Head {
  shapes: Record<'face' | 'eyes' | 'hair' | 'brows' | 'handL' | 'handR', THREE.BufferGeometry>;
  maps: Record<'skin' | 'eyes' | 'hair' | 'brows', THREE.Texture>;
  /** the middle of the cheeks */
  tone: THREE.Color;
  /** how thick the neck is, next to the rider's */
  neck: number;
}
export interface ModelOptions {
  shadows?: boolean;
  /** a lighter model for one of many: see `level` */
  crowd?: boolean;
  head?: Head;
  /** has a mug in the right hand when `pose.mug` is up */
  mug?: boolean;
  /** eats and drinks quickly */
  hungry?: boolean;
}

/** About how many triangles each part gets for someone nearby who is not the rider. */
const NEARBY: Record<string, number> = {
  body: 9500,
  strap: 1600,
  pack: 900,
  helmet: 6500,
  goggles_helmet: 1100,
  goggles_beanie: 1100,
  beanie: 900,
  mask: 700,
  buff: 700,
  face: 5200,
  eyes: 420,
  neck: 160,
  locks: 1500,
  boot: 1100,
  gloveR: 700,
  gloveL: 700,
  handR: 1100,
  handL: 1100,
};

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
  /** where skis and poles are: on the feet, on the shoulder, or left somewhere */
  gear: 'on' | 'carried' | 'off' = 'on';
  /** seconds into putting skis on, or null; see `step-in.ts` */
  changing: number | null = null;
  /** for indoors; these take effect with the next `wear` */
  bareHead = false;
  bareHands = false;
  hasGoggles = true;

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
  private skin: ReturnType<typeof skinMaterial>;
  private eyes: ReturnType<typeof eyeMaterial>;
  private brows: ReturnType<typeof browMaterial>;
  private hands: ReturnType<typeof handMaterial> | null = null;
  private hair: ReturnType<typeof hairMaterial> | null = null;
  private locks = locksMaterial(this.closeness);
  private strap = strapMaterial(this.closeness);
  /** everyone moves to their own time */
  private time = Math.random() * 10;
  /** where they are in pushing off or climbing, in radians; it goes faster uphill, but never jumps */
  private rhythm = 0;
  private topSheet = skiMaterial();

  private rig = new Rig(this.root);
  private meshes: Record<string, THREE.Mesh> = {};
  private gogglesLifted = 0;
  private onFoot = new OnFoot(this.rig, this.pose, this.root);
  private poles: { L: THREE.Group; R: THREE.Group };
  private shadows: boolean;
  private crowd: boolean;
  private head: Head | null;
  private far: FarBody | null = null;
  private mug: THREE.Mesh | null = null;
  private torso: Torso = {
    hips: vec(0, 0, 0),
    pelvis: rotation(0, 0, 0),
    spine: rotation(0, 0, 0),
    chest: rotation(0, 0, 0),
    head: rotation(0, 0, 0),
  };

  constructor(
    rider: GLTF,
    { shadows = true, crowd = false, head, mug = false, hungry = false }: ModelOptions = {},
  ) {
    this.onFoot.hungry = hungry;
    this.shadows = shadows;
    this.crowd = crowd;
    this.head = head ?? null;
    this.skin = skinMaterial(this.closeness, head?.maps.skin);
    this.eyes = eyeMaterial(this.closeness, head?.maps.eyes);
    this.brows = browMaterial(head?.maps.brows);
    if (head) {
      this.hands = handMaterial(this.closeness, head.tone);
      this.hair = hairMaterial(this.closeness, head.maps.hair);
    }
    const shapes: Record<string, THREE.BufferGeometry> = {};
    rider.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        shapes[o.name] = (o as THREE.Mesh).geometry;
      }
    });
    this.addClothes(shapes);
    this.addKit(shapes);
    this.skis = makeSkis(this.topSheet.material, shadows && !crowd);
    this.root.add(...this.skis);
    this.poles = makePoles(shadows && !crowd);
    this.rig.bone('handL').add(this.poles.L);
    this.rig.bone('handR').add(this.poles.R);
    if (mug) {
      this.mug = this.add('mug', makeMug(mugMaterial()), this.rig.bone('handR'));
      this.mug.position.copy(GRIP.R.at);
      this.mug.quaternion.setFromUnitVectors(vec(0, -1, 0), GRIP.R.along);
    }
    if (crowd) {
      this.addFarBody();
    }
  }

  private kit(options: KitOptions) {
    return kitMaterial(options, this.closeness);
  }

  private add<T extends THREE.Mesh>(name: string, mesh: T, parent: THREE.Object3D) {
    mesh.receiveShadow = this.shadows;
    mesh.castShadow = this.shadows && !this.crowd; // the simple mesh casts the shadow for a whole person
    mesh.frustumCulled = this.crowd;
    if (mesh instanceof THREE.SkinnedMesh) {
      mesh.boundingSphere = new THREE.Sphere(vec(0, 0.95, 0), 1.2);
    }
    this.meshes[name] = mesh;
    parent.add(mesh);
    return mesh;
  }

  /** Something else to hold and to put to the mouth, instead of the mug. The fist closes around its origin; up is +y. */
  addTreat(name: string, mesh: THREE.Mesh) {
    this.rig.bone('handR').add(mesh);
    // up out of the fist, like the mug
    mesh.position.copy(GRIP.R.at);
    mesh.quaternion.setFromUnitVectors(vec(0, -1, 0), GRIP.R.along);
    mesh.castShadow = mesh.receiveShadow = true;
    this.treats[name] = mesh;
    this.showHeld();
  }
  private treats: Record<string, THREE.Mesh> = {};
  /** what is in the right hand while `pose.mug` is up, and how much of it is left */
  holds = 'mug';
  left = 1;
  /** what is held is at the mouth, 0 to 1 */
  get sip() {
    return this.onFoot.sip;
  }

  private showHeld() {
    const isUp = this.shown === 'near' && this.pose.mug > 0.3;
    if (this.mug) {
      this.mug.visible = isUp && this.holds === 'mug';
    }
    for (const [name, treat] of Object.entries(this.treats)) {
      treat.visible = isUp && this.holds === name;
      treat.scale.setScalar(this.left);
    }
  }

  /** Something else to wear on the head, made for this head. */
  addToHead(name: string, mesh: THREE.Mesh) {
    this.add(name, mesh, this.rig.bone('head'));
    this.extras.push(name);
    this.worn.add(name);
    this.showParts();
  }
  private extras: string[] = [];

  /** The shape itself for the rider, and one with fewer triangles for everyone else. */
  private fit(name: string, shape: THREE.BufferGeometry) {
    return this.crowd && NEARBY[name] ? withFewer(shape, NEARBY[name]) : shape;
  }

  /** What bends with the body. */
  private addClothes(shapes: Record<string, THREE.BufferGeometry>) {
    const bend = (name: string, material: THREE.Material) => {
      const mesh = new THREE.SkinnedMesh(this.fit(name, shapes[name]), material);
      mesh.bind(this.rig.skeleton, new THREE.Matrix4());
      this.add(name, mesh, this.root);
    };
    bend('body', this.outfit.material);
    bend('strap', this.strap.material);
    bend('pack', this.pack.material);
  }

  /** What hangs on one bone. */
  private addKit(shapes: Record<string, THREE.BufferGeometry>) {
    const { head, hair, hands } = this;
    const hang = (name: string, bone: BoneName, material: THREE.Material, shape = shapes[name]) =>
      this.add(
        name,
        new THREE.Mesh(this.fit(shape === shapes.boot ? 'boot' : name, shape), material),
        this.rig.bone(bone),
      );
    hang('helmet', 'head', this.helmet.material);
    for (const name of ['goggles_helmet', 'goggles_beanie']) {
      const { position, normal } = shapes[`${name}_up`].attributes;
      shapes[name].morphAttributes = { position: [position], normal: [normal] };
      const mesh = hang(name, 'head', this.goggles.material);
      mesh.geometry.morphAttributes = shapes[name].morphAttributes;
      mesh.updateMorphTargets();
    }
    hang('beanie', 'head', this.beanie.material);
    hang('mask', 'head', this.neckWarmer.material);
    hang('buff', 'head', this.neckWarmer.material);
    hang('face', 'head', this.skin, head?.shapes.face);
    hang('eyes', 'head', this.eyes, head?.shapes.eyes);
    const neck = hang('neck', 'head', this.skin);
    hang('hair', 'head', this.brows, head?.shapes.brows).castShadow = false;
    if (head && hair && hands) {
      neck.scale.set(head.neck, 1, head.neck);
      hang('hairdo', 'head', hair.material, head.shapes.hair).castShadow = false;
      hang('handR', 'handR', hands.material, head.shapes.handR);
      hang('handL', 'handL', hands.material, head.shapes.handL);
    } else {
      hang('locks', 'head', this.locks.material).castShadow = false; // the shadow map would show whole ribbons
    }
    hang('bootR', 'footR', this.boots.material, shapes.boot);
    hang('bootL', 'footL', this.boots.material, shapes.boot).scale.x = -1;
    hang('gloveR', 'handR', this.gloves.material);
    hang('gloveL', 'handL', this.gloves.material);
  }

  /** One simple mesh for the whole person, for when they are far away and for the shadow of those who are not. */
  private addFarBody() {
    const { meshes, rig, skis, poles, head } = this;
    this.far = new FarBody(rig, meshes, skis, poles, head?.maps.skin, {
      jacket: [this.outfit.uniforms.jA.value, this.outfit.uniforms.jB.value],
      pants: this.outfit.uniforms.pA.value,
      pattern: this.outfit.uniforms.uPat,
      helmet: this.helmet.uniforms.cA.value,
      beanie: this.beanie.uniforms.cA.value,
      lens: this.goggles.uniforms.cB.value,
      hair: this.locks.uniforms.cHair.value,
      scarf: this.neckWarmer.uniforms.cA.value,
      pack: this.pack.uniforms.cA.value,
      boots: this.boots.uniforms.cA.value,
      gloves: this.gloves.uniforms.cA.value,
      skin: head?.tone ?? new THREE.Color(0xc79a80),
      skis: this.topSheet.uniforms.cA.value,
    });
    this.far.mesh.castShadow = this.far.mesh.receiveShadow = this.shadows;
    this.root.add(this.far.mesh);
  }

  /** How much of a crowd model to draw. It costs nothing to change. */
  set level(level: 'near' | 'far') {
    if (this.far && level !== this.shown) {
      this.shown = level;
      this.showParts();
    }
  }
  get level() {
    return this.shown;
  }
  private shown: 'near' | 'far' = 'near';
  /** what the gear of this person includes, for the near version */
  private worn = new Set<string>();

  private showParts() {
    const { meshes, worn, far, shown } = this;
    const isNear = shown === 'near';
    for (const [name, mesh] of Object.entries(meshes)) {
      mesh.visible = isNear && worn.has(name);
    }
    this.showHeld();
    const hasGear = this.gear !== 'off';
    for (const part of [...this.skis, this.poles.L, this.poles.R]) {
      part.visible = hasGear && isNear;
    }
    far?.show(isNear, hasGear);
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

    if (this.hair) {
      paint(this.hair.uniforms, ['cHair'], [this.hairColour]);
      this.hair.uniforms.uUnderHat.value = this.bareHead ? 0 : 1;
      this.brows.color.set(this.hairColour).lerp(BROWN, 0.35);
    }

    const hasBeanie = head.pattern === 1;
    const hasMask = mask.pattern === 1;
    const { meshes, worn } = this;
    const hands = this.bareHands && this.hands ? 'hand' : 'glove';
    const goggles = hasBeanie ? 'goggles_beanie' : 'goggles_helmet';
    worn.clear();
    for (const name of ['body', 'bootL', 'bootR', 'face', 'eyes', 'neck', 'hair', 'hairdo', 'locks']) {
      worn.add(name);
    }
    for (const name of this.extras) {
      worn.add(name);
    }
    worn.add(`${hands}L`).add(`${hands}R`);
    worn.add(hasMask ? 'mask' : 'buff');
    if (pack.pattern !== HIDDEN_PACK) {
      worn.add('pack').add('strap');
    }
    if (!this.bareHead) {
      worn.add(hasBeanie ? 'beanie' : 'helmet');
      if (this.hasGoggles) {
        worn.add(goggles);
      }
    }
    this.far?.wear(worn, meshes, this.gogglesUp);
    this.showParts();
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

  /** The height of the ground, for the feet of someone who walks. Without it they walk on the level of the root. */
  set ground(ground: ((x: number, z: number) => number) | null) {
    this.onFoot.ground = ground;
  }
  /** Metres from what you sit on down to the soles, where the root is. For `pose.sit`. */
  set seat(height: number) {
    this.onFoot.seat = height;
  }
  /** A place in the world to look at, or null to look around. */
  set lookAt(at: THREE.Vector3 | null) {
    this.onFoot.look = at;
  }
  /** Beats since the music began, for `pose.dance`. */
  set beat(beat: number) {
    this.onFoot.beat = beat;
  }
  /** How to dance: 0 bounces, 1 steps from side to side, 2 twists. */
  set danceStyle(style: number) {
    this.onFoot.style = style;
  }
  /** Everyone with another number looks around, shifts their weight and drinks at other times. */
  set habits(seed: number) {
    this.onFoot.seed = seed;
    this.time = seed * 3.7;
    this.rhythm = seed;
  }
  /** How many steps have been taken, for the sound. */
  get footfalls() {
    return this.onFoot.footfalls;
  }
  /** How many times they would have pushed off by now, in the rhythm of `pose.push` and `pose.climb`. */
  get pushes() {
    return Math.floor(this.rhythm / Math.PI);
  }
  /** Where a foot stands, in the world. 0 is left. */
  sole(i: number) {
    return this.onFoot.sole(i);
  }

  /** Turns the pose into bone rotations. Call once a frame, after changing it and moving the root. */
  update(dt: number) {
    this.time += dt;
    this.rhythm += dt * lerp(4.2, 7, this.pose.climb);
    this.blowHair(dt);
    this.gogglesLifted = this.crowd
      ? Number(this.gogglesUp)
      : damp(this.gogglesLifted, this.gogglesUp ? 1 : 0, 6, dt);
    for (const name of ['goggles_helmet', 'goggles_beanie']) {
      this.meshes[name].morphTargetInfluences![0] = this.gogglesLifted;
    }
    this.moveGear(dt);
    const { onFoot } = this;
    onFoot.hanging = this.gear === 'on';
    onFoot.isChanging = this.changing !== null;
    if (onFoot.active) {
      onFoot.update(dt, this.time);
    }
    const isWalking = this.pose.walk > 0.5 || this.pose.sit > 0.5;
    this.boots.uniforms.uCuff.value = isWalking ? 0.085 : 1;
    this.poseSkis();
    this.poseTorso(dt);
    this.poseLegs();
    this.poseArms();
    this.showHeld();
    if (this.head) {
      this.moveFace();
    }
  }

  /** Lifts skis to the shoulder and moves both poles to the left hand, or the other way. */
  private moveGear(dt: number) {
    const { gear, onFoot, poles, rig, skis } = this;
    if (gear === this.gearWas && onFoot.carrying === Number(gear === 'carried')) {
      return;
    }
    if (gear !== this.gearWas) {
      this.gearWas = gear;
      const isCarried = gear === 'carried';
      rig.bone(isCarried ? 'handL' : 'handR').add(poles.R);
      for (const side of ['L', 'R'] as const) {
        const hand = isCarried ? GRIP.L : GRIP[side];
        poles[side].position.copy(hand.at).addScaledVector(hand.along, isCarried ? -0.46 : 0);
        poles[side].quaternion.setFromUnitVectors(vec(0, 0, 1), hand.along);
      }
      if (isCarried) {
        poles.R.position.y += 0.016;
        poles.R.rotateX(0.03);
      }
      for (const part of [...skis, poles.L, poles.R]) {
        part.visible = gear !== 'off';
      }
      if (this.far) {
        this.showParts();
      }
    }
    const to = Number(gear === 'carried');
    if (this.changing !== null) {
      onFoot.carrying = to; // `step-in.ts` moves everything
      return;
    }
    const eased = damp(onFoot.carrying, to, 5, dt);
    onFoot.carrying = Math.abs(eased - to) < 0.002 ? to : eased;
  }
  private gearWas: 'on' | 'carried' | 'off' = 'on';

  /** Ends all slow changes at once, for someone who has just been placed. */
  settle() {
    this.moveGear(1e3);
    this.onFoot.carrying = Number(this.gear === 'carried');
  }

  /** Blinks, and lips that move while talking. */
  private moveFace() {
    const { time, pose } = this;
    const { uBlink, uTalk } = this.skin.userData.uniforms;
    const since = (time * 0.29) % 1; // about every three and a half seconds, sometimes twice
    const isTwice = Math.sin(Math.floor(time * 0.29) * 12.9) > 0.5;
    const blink = (at: number) => Math.max(0, 1 - Math.abs(since - at) / 0.024);
    uBlink.value = Math.max(blink(0.1), isTwice ? blink(0.19) : 0);
    this.brows.userData.uniforms.uBlink.value = uBlink.value;
    const words = Math.max(0, Math.sin(time * 1.9) + 0.75) * 0.6; // breaks between sentences
    const syllables = 0.5 + 0.32 * Math.sin(time * 17) + 0.28 * Math.sin(time * 11.3 + 1);
    uTalk.value = pose.talk * clamp(words, 0, 1) * clamp(syllables, 0, 1) * 0.55;
    if (this.hands) {
      this.hands.uniforms.uMug.value = pose.mug;
      this.hands.uniforms.uOpen.value = Math.max(pose.warm, pose.wave);
    }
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
    const { pose, rhythm, onFoot } = this;
    const { lean, grab, push, climb } = pose;
    const gap = lerp(lerp(0.135, 0.2, clamp(pose.crouch, 0, 1)), 0.3, climb);
    const lead = clamp(lean * 0.16, -0.12, 0.12);
    const tips = pose.air * (0.1 - pose.land * 0.22 - pose.ball * 0.15) + grab * (0.3 - pose.tail * 0.85);
    SIDES.forEach(({ out }, i) => {
      const inside = Math.max(0, lean * out);
      const swing = Math.sin(rhythm + i * Math.PI);
      const stride = swing * lerp(0.1 * push, 0.17, climb);
      const lift = Math.max(0, Math.cos(rhythm + i * Math.PI)) * 0.09 * climb;
      this.feet[i].set(out * gap, inside * 0.1 + grab * (i ? 0.1 : 0.2) + lift, -lead * out + stride);
      const crossed = grab * out * (0.32 - pose.mute * 0.1) + pose.wobble * out * 0.12;
      this.skis[i].position.copy(this.feet[i]);
      this.skis[i].quaternion.copy(
        rotation(tips * (1 - pose.brake), crossed - (pose.brake * 0.02 + climb * 0.32) * out, -lean * 0.95),
      );
      if (pose.sit > 0) {
        onFoot.hang(i, this.skis[i].position, this.skis[i].quaternion);
        this.feet[i].copy(this.skis[i].position);
      }
    });
  }

  /** Lays the skis against each other on the shoulder. Call when the torso is in place; the legs don't need them then. */
  private shoulderSkis() {
    const { onFoot, skis, changing } = this;
    if (onFoot.carrying <= 0 && changing === null) {
      return;
    }
    const share = changing === null ? smooth(0, 1, onFoot.carrying) : 1;
    onFoot.shoulderSki(SHOULDER.at, SHOULDER.turn);
    skis.forEach((ski, i) => {
      ski.position.lerp(SHOULDER.at, share);
      ski.quaternion.slerp(SHOULDER.ski.copy(SHOULDER.turn).multiply(ON_EDGE[i]), share);
      if (changing !== null) {
        stepIn.placeSki(changing, i, ski.position, ski.quaternion);
      }
    });
  }

  /** Hips sit back and drop, moving inside the turn; the upper body stays quiet above them. */
  private poseTorso(dt: number) {
    const { pose, rig, time, torso, onFoot } = this;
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
    torso.hips.copy(hips);
    torso.pelvis.copy(rotation(-bend * 0.55, twist * 0.4, -lean * 0.62));
    torso.spine.copy(rotation(-bend * 0.95 - tuck * 0.15, twist * 0.7, -lean * 0.42 + wobble * 0.1));
    torso.chest.copy(
      rotation(-bend * 1.25 - tuck * 0.32 + pose.cheer * 0.35, twist, -lean * 0.26 + wobble * 0.18),
    );
    torso.head.copy(
      rotation(
        nod - pose.air * 0.18 - pose.land * 0.3 + reach * 0.35 - ball * 0.25,
        twist * 0.3 - pose.wrap * 0.6 + idle * Math.sin(time * 0.47) * 0.35,
        -lean * 0.12,
      ),
    );
    if (onFoot.active) {
      onFoot.torso(torso, dt);
    }
    if (this.changing !== null) {
      stepIn.bendTorso(this.changing, torso);
    }
    rig.put('pelvis', torso.pelvis, torso.hips);
    rig.put('spine', torso.spine);
    rig.put('chest', torso.chest);
    rig.put('head', torso.head);
  }

  /** Feet stay in the bindings; knees go forwards and into the turn. */
  private poseLegs() {
    const { rig, pose, onFoot, changing } = this;
    if (changing !== null) {
      this.shoulderSkis();
    }
    SIDES.forEach(({ side, out }, i) => {
      const boot = this.skis[i].quaternion.clone();
      const ankle = vec(0, 0.128, 0).applyQuaternion(boot).add(this.feet[i]);
      const knee = vec(out * 0.1 + Math.sin(pose.lean) * 0.5, 0.1, -1);
      const leg: Leg = { ankle, boot, knee };
      if (onFoot.active) {
        onFoot.leg(i, leg);
      }
      if (changing !== null) {
        const { position, quaternion } = this.skis[i];
        const binding = vec(0, 0.128, 0).applyQuaternion(quaternion).add(position);
        stepIn.placeAnkle(changing, i, ankle, binding);
        boot.slerp(quaternion, stepIn.isIn(changing, i));
      }
      rig.reach([`thigh${side}`, `shin${side}`, `foot${side}`], ankle, knee);
      rig.put(`foot${side}`, boot);
    });
    rig.updateHelpers('thigh', 'shin');
    if (changing === null) {
      this.shoulderSkis();
    }
  }

  private poseArms() {
    const { rig, pose, onFoot } = this;
    SIDES.forEach(({ side, out }, i) => {
      const elbow = vec(out * lerp(0.75, 0.35, pose.tuck), -0.55, 0.75);
      // the pole trails behind; it lies flat in a tuck, swings out in the air and hangs down when idle
      const grip = vec(out * 0.1, -0.62, 0.85)
        .lerp(vec(out * 0.03, 0.05, 1), pose.tuck)
        .lerp(vec(out * 0.35, -0.5, 0.8), pose.air * 0.6)
        .lerp(vec(out * 0.12, -1, 0.12), pose.idle * (1 - pose.cheer));
      const arm: Arm = { wrist: this.handTarget(i, out), elbow, grip };
      if (onFoot.active) {
        onFoot.arm(i, arm);
      }
      if (this.changing !== null) {
        const { position, quaternion } = this.skis[i];
        stepIn.placeHand(this.changing, i, arm, onFoot.holding(), position, quaternion);
      }
      const wrist = rig.reach([`arm${side}`, `fore${side}`, `hand${side}`], arm.wrist, elbow);
      rig.aimPole(side, wrist, grip.normalize());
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

    const planting = pose.push * Math.sin(this.rhythm);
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
