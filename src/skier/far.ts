import * as THREE from 'three';
import { patch } from '../gfx';
import { withFewer } from './fewer';
import type { Rig } from './rig';

/*
 * A person far away: one mesh of about 5,000 triangles instead of some thirty meshes. It is put together from the parts
 * the person wears, once for each set of parts, and shared by everyone who wears the same.
 */

/** What a part is made of, and how many triangles it gets. */
const PARTS: Record<string, { zone: number; triangles: number }> = {
  body: { zone: 0, triangles: 2300 },
  helmet: { zone: 1, triangles: 480 },
  beanie: { zone: 2, triangles: 220 },
  goggles_helmet: { zone: 3, triangles: 170 },
  goggles_beanie: { zone: 3, triangles: 170 },
  face: { zone: 4, triangles: 480 },
  hairdo: { zone: 5, triangles: 420 },
  locks: { zone: 5, triangles: 160 },
  buff: { zone: 6, triangles: 120 },
  mask: { zone: 6, triangles: 160 },
  pack: { zone: 7, triangles: 240 },
  strap: { zone: 12, triangles: 120 },
  bootL: { zone: 8, triangles: 150 },
  bootR: { zone: 8, triangles: 150 },
  gloveL: { zone: 9, triangles: 90 },
  gloveR: { zone: 9, triangles: 90 },
  handL: { zone: 10, triangles: 130 },
  handR: { zone: 10, triangles: 130 },
  ski: { zone: 11, triangles: 110 },
  binding: { zone: 12, triangles: 60 },
  pole: { zone: 12, triangles: 60 },
};

export interface Colours {
  jacket: [THREE.Color, THREE.Color];
  pants: THREE.Color;
  pattern: { value: number };
  helmet: THREE.Color;
  beanie: THREE.Color;
  lens: THREE.Color;
  hair: THREE.Color;
  scarf: THREE.Color;
  pack: THREE.Color;
  boots: THREE.Color;
  gloves: THREE.Color;
  skin: THREE.Color;
  skis: THREE.Color;
}

const BLACK = new THREE.Color(0x1d1f22);
/** Draws nothing itself, but still casts a shadow. Made with the first person. */
let shadowOnly: THREE.Material | undefined;

interface Shape {
  /** the person alone, and with skis and poles; both use the same points */
  person: THREE.BufferGeometry;
  geared: THREE.BufferGeometry;
}
const made = new Map<string, Shape>();

/** Collects parts into one skinned mesh. */
class Collector {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  /** what it is, distance from the hem, along the arm, shade */
  part: number[] = [];
  bones: number[] = [];
  weights: number[] = [];
  index: number[] = [];

  /** `at` takes the part to where it is on the body when nothing is bent. */
  add(shape: THREE.BufferGeometry, zone: number, bone: number, at: THREE.Matrix4) {
    const { position, normal, uv, color, skinIndex, skinWeight } = shape.attributes;
    const known = new Map<number, number>();
    const p = new THREE.Vector3();
    const turn = new THREE.Matrix3().getNormalMatrix(at);
    const flips = at.determinant() < 0;
    const corners = Array.from(shape.index!.array);
    for (let t = 0; t < corners.length; t += 3) {
      const triangle = [corners[t], corners[t + 1], corners[t + 2]];
      for (const old of flips ? triangle.reverse() : triangle) {
        let now = known.get(old);
        if (now === undefined) {
          now = this.position.length / 3;
          known.set(old, now);
          this.position.push(...p.fromBufferAttribute(position, old).applyMatrix4(at).toArray());
          this.normal.push(...p.fromBufferAttribute(normal, old).applyMatrix3(turn).normalize().toArray());
          this.uv.push(uv ? uv.getX(old) : 0, uv ? uv.getY(old) : 0);
          // on goggles the second number tells the lens, which is in front, from the strap
          const isLens = zone === 3 && this.position[now * 3 + 2] < -0.098;
          this.part.push(zone, zone === 0 ? uv.getX(old) : Number(isLens));
          this.part.push(zone === 0 ? Math.abs(uv.getY(old)) : 0);
          this.part.push(zone === 0 && color ? color.getX(old) : 1);
          for (let k = 0; k < 4; k++) {
            this.bones.push(skinIndex ? skinIndex.getComponent(old, k) : k ? 0 : bone);
            this.weights.push(skinWeight ? skinWeight.getComponent(old, k) : k ? 0 : 1);
          }
        }
        this.index.push(now);
      }
    }
  }

  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('part', new THREE.Float32BufferAttribute(this.part, 4));
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.bones, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weights, 4));
    g.setIndex(this.index);
    return g;
  }
}

/** Goggles in their other place, pushed up on the hat. */
function lifted(goggles: THREE.BufferGeometry) {
  const { position, normal } = goggles.morphAttributes as Record<string, THREE.BufferAttribute[]>;
  const g = new THREE.BufferGeometry().setIndex(goggles.index);
  return g.setAttribute('position', position[0]).setAttribute('normal', normal[0]);
}

function farMaterial(colours: Colours, face: THREE.Texture | undefined) {
  const { jacket, pants, pattern, ...c } = colours;
  const zones = [
    ...[
      pants,
      c.helmet,
      c.beanie,
      c.lens,
      c.skin,
      c.hair,
      c.scarf,
      c.pack,
      c.boots,
      c.gloves,
      c.skin,
      c.skis,
    ],
    BLACK,
  ];
  const varyings = 'varying vec3 vB; varying vec4 vPart; varying vec2 vFaceUv;';
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.DoubleSide }), {
    uniforms: {
      uZones: { value: zones },
      uJacket: { value: jacket },
      uPattern: pattern,
      tFace: { value: face ?? null },
      uHasFace: { value: face ? 1 : 0 },
    },
    vertHead: `attribute vec4 part; ${varyings}`,
    vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vPart=part; vFaceUv=uv;' },
    fragHead: `${varyings} uniform vec3 uZones[${zones.length}]; uniform vec3 uJacket[2]; uniform float uPattern, uHasFace; uniform sampler2D tFace; float gShine;`,
    frag: {
      '#include <color_fragment>': /* glsl */ `
      { int zone=int(vPart.x+.5); vec3 c=uZones[zone]; gShine=0.;
        if(zone==0){
          if(vPart.y>0.){ bool sleeve=vPart.z>.02; float q=-1.;
            if(uPattern>.5&&uPattern<1.5) q=sleeve?(.42-vPart.z):(vB.y-1.315-abs(vB.x)*.12);
            if(uPattern>1.5) q=sleeve?(vPart.z-1.):(1.045-vB.y);
            c=q>0.?uJacket[1]:uJacket[0]; }
          else c*=1.12;
          c*=.45+.5*vPart.w;
          c=mix(c,vec3(.84,.88,.93),.75*smoothstep(.34,.08,vB.y)*smoothstep(.35,.75,vnoise(vB.xy*38.)*.6+vnoise(vB.zy*70.)*.5)); // snow dust
        }
        if(zone==1) c*=.92; if(zone==2) c*=.72; if(zone==3){ gShine=step(.5,vPart.y); c=mix(vec3(.03),c*.7,gShine); }
        if(zone==4){ if(uHasFace>.5) c=texture2D(tFace,vFaceUv).rgb; c*=vec3(.82,.75,.72); }
        if(zone==5) c*=.75; if(zone==6) c*=.8; if(zone==9) c*=.8; if(zone==10) c*=vec3(.82,.75,.72);
        diffuseColor.rgb=c; }`,
      '#include <roughnessmap_fragment>': 'float roughnessFactor=mix(roughness,.12,gShine);',
      '#include <aomap_fragment>':
        '{ float open=.62+.38*smoothstep(-.7,.5,inverseTransformDirection(normal,viewMatrix).y); reflectedLight.indirectDiffuse*=open; reflectedLight.indirectSpecular*=open; }',
    },
  });
}

export class FarBody {
  readonly mesh: THREE.SkinnedMesh;
  private material: THREE.Material;
  private shape: Shape | null = null;

  constructor(
    private rig: Rig,
    parts: Record<string, THREE.Mesh>,
    private skis: THREE.Group[],
    private poles: { L: THREE.Group; R: THREE.Group },
    face: THREE.Texture | undefined,
    colours: Colours,
  ) {
    this.material = farMaterial(colours, face);
    shadowOnly ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.mesh = new THREE.SkinnedMesh(parts.body.geometry, this.material);
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
    // skis and poles act as four more bones
    const { bones, boneInverses } = rig.skeleton;
    const loose = [...skis, poles.L, poles.R] as THREE.Object3D[] as THREE.Bone[];
    const skeleton = new THREE.Skeleton(
      [...bones, ...loose],
      [...boneInverses, ...loose.map(() => new THREE.Matrix4())],
    );
    this.mesh.bind(skeleton, new THREE.Matrix4());
  }

  /** Puts on the parts named in `worn`. */
  wear(worn: Set<string>, parts: Record<string, THREE.Mesh>, gogglesUp: boolean) {
    const names = Object.keys(PARTS).filter((name) => worn.has(name) && parts[name]);
    const key = names.map((name) =>
      name === 'hairdo' || name === 'face' ? parts[name].geometry.uuid : name,
    );
    key.push(String(gogglesUp));
    const shape = made.get(key.join()) ?? this.build(names, parts, gogglesUp);
    made.set(key.join(), shape);
    this.shape = shape;
  }

  private build(names: string[], parts: Record<string, THREE.Mesh>, gogglesUp: boolean): Shape {
    const { bones, boneInverses } = this.rig.skeleton;
    const all = new Collector();
    for (const name of names) {
      const { zone, triangles } = PARTS[name];
      const { parent, matrix } = parts[name];
      const isLifted = gogglesUp && name.startsWith('goggles');
      const geometry = isLifted ? lifted(parts[name].geometry) : parts[name].geometry;
      parts[name].updateMatrix();
      const bone = Math.max(0, bones.indexOf(parent as THREE.Bone));
      const at =
        zone === 0 || name === 'pack' || name === 'strap'
          ? new THREE.Matrix4()
          : boneInverses[bone].clone().invert();
      all.add(withFewer(geometry, triangles, true), zone, bone, at.multiply(matrix));
    }
    const person = all.index.length;
    this.skis.forEach((ski, i) => {
      ski.children.slice(0, 2).forEach((part, k) => {
        const { zone, triangles } = k ? PARTS.binding : PARTS.ski;
        part.updateMatrix();
        all.add(
          withFewer((part as THREE.Mesh).geometry, triangles, true),
          zone,
          bones.length + i,
          part.matrix,
        );
      });
    });
    [this.poles.L, this.poles.R].forEach((pole, i) => {
      const shaft = pole.children[2] as THREE.Mesh;
      shaft.updateMatrix();
      all.add(
        withFewer(shaft.geometry, PARTS.pole.triangles),
        PARTS.pole.zone,
        bones.length + 2 + i,
        shaft.matrix,
      );
    });
    const geared = all.finish();
    const alone = new THREE.BufferGeometry();
    Object.assign(alone.attributes, geared.attributes);
    alone.setIndex(all.index.slice(0, person));
    return { person: alone, geared };
  }

  /** Draws it, or with `onlyShadow` only its shadow. The number of draw calls stays at one. */
  show(onlyShadow: boolean, hasGear: boolean) {
    this.mesh.material = onlyShadow ? shadowOnly! : this.material;
    if (this.shape) {
      this.mesh.geometry = hasGear ? this.shape.geared : this.shape.person;
    }
  }
}
