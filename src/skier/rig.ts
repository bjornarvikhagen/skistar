import * as THREE from 'three';
import { clamp } from '../math';
import { JOINTS, type Joint, type Ragdoll } from './ragdoll';
import rig from './rig.json';

/*
 * The skeleton. Positions and rotations are kept relative to the skier's root ("root space"), which makes posing
 * simple: say where a bone should be, and `put` works out what that means relative to its parent.
 * "Bind" is the pose the body was modelled in.
 */
export type Side = 'L' | 'R';
type Limb = 'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot';
/** Helper bones turn half as far as their joint, which keeps cloth from collapsing. */
type Helper = 'armH' | 'foreH' | 'thighH' | 'shinH';
export type BoneName = 'pelvis' | 'spine' | 'chest' | 'head' | `${Limb | Helper}${Side}`;

const BONES = rig.bones as { name: BoneName; parent: BoneName | null; at: number[] }[];
const fromBones = <T>(value: (bone: (typeof BONES)[number], index: number) => T) =>
  Object.fromEntries(BONES.map((bone, i) => [bone.name, value(bone, i)])) as Record<BoneName, T>;
const INDEX = fromBones((_, i) => i);
const PARENT = fromBones((bone) => bone.parent);
const BIND = fromBones((bone) => new THREE.Vector3().fromArray(bone.at));

/** How the closed gloves hold the poles: where, and in which direction. */
export const GRIP = {
  L: { at: vector(rig.grip.L.grip), along: vector(rig.grip.L.axis) },
  R: { at: vector(rig.grip.R.grip), along: vector(rig.grip.R.axis) },
};
function vector(xyz: number[]) {
  return new THREE.Vector3().fromArray(xyz);
}

/** Which bone each ragdoll joint sits on. */
const BONE_AT: Record<Joint, BoneName> = {
  hipL: 'thighL',
  hipR: 'thighR',
  shL: 'armL',
  shR: 'armR',
  waist: 'chest',
  head: 'head',
  elL: 'foreL',
  elR: 'foreR',
  haL: 'handL',
  haR: 'handR',
  knL: 'shinL',
  knR: 'shinR',
  anL: 'footL',
  anR: 'footR',
};
/** The head's joint is in the middle of the skull, its bone at the neck. */
const fromBone = (joint: Joint) => new THREE.Vector3(0, joint === 'head' ? 0.16 : 0, 0);
export const BIND_JOINTS = () => JOINTS.map((joint) => BIND[BONE_AT[joint]].clone().add(fromBone(joint)));

const middle = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().add(b).multiplyScalar(0.5);
/** The rotation that takes the world's axes to these three. */
const rotationTo = (x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) =>
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
/** The same for a direction `y` and a rough front, which is straightened. */
function rotationAlong(y: THREE.Vector3, front: THREE.Vector3) {
  const z = front.clone().addScaledVector(y, -front.dot(y)).normalize();
  return rotationTo(new THREE.Vector3().crossVectors(y, z), y, z);
}
/** The same for a torso, from its two sides and the way up. */
function rotationOfTorso(left: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3) {
  const x = right.clone().sub(left).normalize();
  const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
  return rotationTo(x, y, new THREE.Vector3().crossVectors(x, y));
}

interface Frame {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}

export class Rig {
  readonly skeleton: THREE.Skeleton;
  private bones: THREE.Bone[] = [];
  /** where every bone is now, in root space */
  private frames: Frame[] = BONES.map(({ name }) => ({
    at: BIND[name].clone(),
    turn: new THREE.Quaternion(),
  }));

  constructor(root: THREE.Object3D) {
    for (const { name, parent } of BONES) {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.copy(BIND[name]);
      if (parent) {
        bone.position.sub(BIND[parent]);
      }
      (parent ? this.bone(parent) : root).add(bone);
      this.bones.push(bone);
    }
    root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);
  }

  bone(name: BoneName) {
    return this.bones[INDEX[name]];
  }
  frame(name: BoneName) {
    return this.frames[INDEX[name]];
  }

  /** Where a leg starts, for the hips as they are now. 0 is left. */
  hip(i: number, out: THREE.Vector3) {
    const pelvis = this.frame('pelvis');
    return out
      .copy(BIND[i ? 'thighR' : 'thighL'])
      .sub(BIND.pelvis)
      .applyQuaternion(pelvis.turn)
      .add(pelvis.at);
  }
  /** Between the eyes, as the head was last posed. */
  headAt(out: THREE.Vector3) {
    const head = this.frame('head');
    return out.set(0, 0.14, -0.06).applyQuaternion(head.turn).add(head.at);
  }

  /** Turns one bone, and moves it if `at` is given. Parents go first: children build on where they ended up. */
  put(name: BoneName, turn: THREE.Quaternion, at?: THREE.Vector3) {
    const frame = this.frame(name);
    const bone = this.bone(name);
    const parentName = PARENT[name];
    frame.turn.copy(turn);
    if (!parentName) {
      if (at) {
        frame.at.copy(at);
      }
      bone.quaternion.copy(turn);
      bone.position.copy(frame.at);
      return;
    }
    const parent = this.frame(parentName);
    const toParent = parent.turn.clone().invert();
    if (at) {
      frame.at.copy(at);
      bone.position.copy(at).sub(parent.at).applyQuaternion(toParent);
    } else {
      bone.position.copy(BIND[name]).sub(BIND[parentName]);
      frame.at.copy(bone.position).applyQuaternion(parent.turn).add(parent.at);
    }
    bone.quaternion.copy(toParent).multiply(turn);
  }

  /** Two-bone reach: puts the end of a limb at `target`, with the elbow or knee towards `pole`. */
  reach(
    [upper, lower, end]: [BoneName, BoneName, BoneName],
    target: THREE.Vector3,
    pole: THREE.Vector3,
  ): THREE.Vector3 {
    const parent = this.frame(PARENT[upper]!);
    const start = BIND[upper].clone().sub(BIND[PARENT[upper]!]).applyQuaternion(parent.turn).add(parent.at);
    if (upper.startsWith('arm')) {
      start.add(this.shoulderLift(upper, start, target, parent.turn));
    }
    const upperLength = BIND[upper].distanceTo(BIND[lower]);
    const lowerLength = BIND[lower].distanceTo(BIND[end]);
    const towards = target.clone().sub(start);
    const distance = clamp(
      towards.length(),
      Math.abs(upperLength - lowerLength) + 0.02,
      upperLength + lowerLength - 0.004,
    );
    towards.normalize();
    // how far along the line, and how far off it, the elbow or knee is
    const along = (upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * distance);
    const off = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
    const front = pole.clone().addScaledVector(towards, -pole.dot(towards)).normalize();
    const joint = start.clone().addScaledVector(towards, along).addScaledVector(front, off);
    const tip = start.clone().addScaledVector(towards, distance);
    this.put(upper, this.along(upper, lower, start, joint, front), start);
    this.put(lower, this.along(lower, end, joint, tip, front));
    return tip;
  }

  /** The collarbone lifts with the arm. */
  private shoulderLift(arm: BoneName, start: THREE.Vector3, target: THREE.Vector3, chest: THREE.Quaternion) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(chest);
    const raised = target.clone().sub(start).normalize().dot(up);
    const inwards = -Math.sign(BIND[arm].x) * 0.022;
    return new THREE.Vector3(inwards, 0.05, 0)
      .multiplyScalar(clamp((raised + 0.35) / 1.2, 0, 1))
      .applyQuaternion(chest);
  }

  /** The rotation for a limb bone going from `start` to `end`, with its front kept so that sleeves and knees don't roll. */
  private along(
    from: BoneName,
    to: BoneName,
    start: THREE.Vector3,
    end: THREE.Vector3,
    front: THREE.Vector3,
  ) {
    const isLeg = from.startsWith('thigh') || from.startsWith('shin');
    const bindFront = new THREE.Vector3(0, 0, isLeg ? -1 : 1); // knees bend forwards, elbows back
    const bind = rotationAlong(BIND[to].clone().sub(BIND[from]).normalize(), bindFront);
    return rotationAlong(end.clone().sub(start).normalize(), front).multiply(bind.invert());
  }

  /** Turns a hand so that its pole points along `pole`, as far as the wrist allows. */
  aimPole(side: Side, wrist: THREE.Vector3, pole: THREE.Vector3) {
    const elbow = this.frame(`fore${side}`).at;
    const arm = wrist.clone().sub(elbow).normalize();
    const z = pole
      .clone()
      .addScaledVector(arm, -pole.dot(arm) * 0.85)
      .normalize();
    const y = arm.clone().addScaledVector(z, -arm.dot(z)).normalize();
    const now = rotationTo(new THREE.Vector3().crossVectors(y, z), y, z);
    const bindY = BIND[`hand${side}`].clone().sub(BIND[`fore${side}`]).normalize();
    const bindZ = GRIP[side].along.clone();
    const bind = rotationTo(new THREE.Vector3().crossVectors(bindY, bindZ), bindY, bindZ);
    this.put(`hand${side}`, now.multiply(bind.invert()));
  }

  /** Call after posing the arms or legs. */
  updateHelpers(...limbs: ('arm' | 'fore' | 'thigh' | 'shin')[]) {
    for (const side of ['L', 'R'] as const) {
      for (const limb of limbs) {
        const joint = this.frame(`${limb}${side}`);
        const parent = this.frame(PARENT[`${limb}${side}`]!);
        this.put(`${limb}H${side}`, parent.turn.clone().slerp(joint.turn, 0.5), joint.at);
      }
    }
  }

  /** Where the ragdoll's joints are, in root space. */
  readJoints(out: THREE.Vector3[]) {
    JOINTS.forEach((joint, i) => {
      const { at, turn } = this.frame(BONE_AT[joint]);
      out[i].copy(fromBone(joint)).applyQuaternion(turn).add(at);
    });
  }

  /** Bends the body to match the ragdoll. At `keep` 0 it is fully limp, at 1 the pose stays as it was. */
  follow(doll: Ragdoll, root: THREE.Object3D, keep: number) {
    const toRoot = root.quaternion.clone().invert();
    const joints = doll.p.map((p) => p.clone().sub(root.position).applyQuaternion(toRoot));
    const at = (joint: Joint) => joints[JOINTS.indexOf(joint)];

    const hips = middle(at('hipL'), at('hipR'));
    const shoulders = middle(at('shL'), at('shR'));
    const bindHips = middle(BIND.thighL, BIND.thighR);
    const bindShoulders = middle(BIND.armL, BIND.armR);
    const pelvis = rotationOfTorso(at('hipL'), at('hipR'), at('waist').clone().sub(hips)).multiply(
      rotationOfTorso(BIND.thighL, BIND.thighR, BIND.chest.clone().sub(bindHips)).invert(),
    );
    const chest = rotationOfTorso(at('shL'), at('shR'), shoulders.sub(at('waist'))).multiply(
      rotationOfTorso(BIND.armL, BIND.armR, bindShoulders.sub(BIND.chest)).invert(),
    );
    const neck = BIND.head.clone().sub(BIND.chest).applyQuaternion(chest).add(at('waist'));
    const headUp = at('head').clone().sub(neck).normalize();
    const headRight = new THREE.Vector3(1, 0, 0).applyQuaternion(chest);
    headRight.addScaledVector(headUp, -headRight.dot(headUp)).normalize();

    const turns: Partial<Record<BoneName, THREE.Quaternion>> = {
      pelvis,
      spine: pelvis.clone().slerp(chest, 0.5),
      chest,
      head: rotationTo(headRight, headUp, new THREE.Vector3().crossVectors(headRight, headUp)),
    };
    const bend = (
      joints: [Joint, Joint, Joint],
      bones: [BoneName, BoneName, BoneName],
      front: THREE.Vector3,
    ) => {
      const [start, joint, end] = joints.map(at);
      const [upper, lower, tip] = bones;
      const line = end.clone().sub(start).normalize();
      const across = (v: THREE.Vector3) => v.addScaledVector(line, -v.dot(line));
      // a straight limb has no bend to go by, so lean a little on where its front should be
      const pole = across(joint.clone().sub(start)).addScaledVector(across(front), 0.06).normalize();
      turns[upper] = this.along(upper, lower, start, joint, pole);
      turns[lower] = this.along(lower, tip, joint, end, pole);
      turns[tip] = turns[lower].clone();
    };
    for (const side of ['L', 'R'] as const) {
      bend(
        [`sh${side}`, `el${side}`, `ha${side}`],
        [`arm${side}`, `fore${side}`, `hand${side}`],
        new THREE.Vector3(0, 0, 1).applyQuaternion(chest),
      );
      bend(
        [`hip${side}`, `kn${side}`, `an${side}`],
        [`thigh${side}`, `shin${side}`, `foot${side}`],
        new THREE.Vector3(0, 0, -1).applyQuaternion(pelvis),
      );
    }

    const pelvisAt = BIND.pelvis.clone().sub(bindHips).applyQuaternion(pelvis).add(hips);
    pelvisAt.lerp(this.frame('pelvis').at, keep);
    for (const { name } of BONES) {
      const turn = turns[name];
      if (turn) {
        turn.slerp(this.frame(name).turn, keep);
        this.put(name, turn, name === 'pelvis' ? pelvisAt : undefined);
      }
    }
    this.updateHelpers('thigh', 'shin', 'arm', 'fore');
  }
}
