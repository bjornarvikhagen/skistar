import * as THREE from 'three';
import { patch, tex, U } from '../../gfx';
import { FAR_FROM, groupTrees, KINDS, NEAR_UNTIL, type Tree } from './tree';

/** size in metres of the squares the trees are drawn in; squares off screen are skipped */
const SQUARE = 96;

/** Shared by the visible picture and its shadow: which of the 8 photographed sides faces the viewer. */
const CARD = /* glsl */ `
attribute vec4 inst; attribute vec3 look; varying vec2 vCard; varying float vFade; varying vec3 vR; varying vec3 vF; varying float vTint;
vec3 placeCard(vec3 toEye){
  float H=look.y; vec2 f=normalize(toEye.xz); vec3 R=vec3(-f.y,0.,f.x)*-1.;
  vR=R; vF=vec3(f.x,0.,f.y);
  float az=atan(f.x,f.y)-look.x; float side=mod(floor(az/.7853982+.5),8.);
  vCard=vec2((side+uv.x)/8.,1.-(look.z+1.-uv.y)/4.);
  float h=H*1.06*inst.w; vec3 p=inst.xyz+R*(position.x*h*.5);
  p.y+=(uv.y-.5)*h+H*.5*inst.w; return p; }`;

/** Trees further away: flat pictures that always turn towards the camera. */
export function makeFarTrees(trees: Tree[]) {
  const group = new THREE.Group();
  const { material, depth } = pictureMaterials();
  const quad = new THREE.PlaneGeometry(1, 1);
  for (const list of groupTrees(trees, SQUARE).values()) {
    const mesh = new THREE.Mesh(pictureGeometry(list, quad), material);
    mesh.castShadow = true;
    mesh.customDepthMaterial = depth;
    group.add(mesh);
  }
  return group;
}

function pictureGeometry(trees: Tree[], quad: THREE.PlaneGeometry) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  for (const name of ['position', 'uv', 'normal']) {
    geometry.setAttribute(name, quad.attributes[name]);
  }
  const perTree = (values: (tree: Tree) => number[], size: number) =>
    new THREE.InstancedBufferAttribute(new Float32Array(trees.flatMap(values)), size);
  geometry.instanceCount = trees.length;
  geometry.setAttribute(
    'inst',
    perTree((t) => [t.x, t.y, t.z, t.scale], 4),
  );
  geometry.setAttribute(
    'look',
    perTree((t) => [t.turn, KINDS[t.kind].height, t.kind], 3),
  );
  const box = new THREE.Box3();
  for (const { x, y, z } of trees) {
    box.expandByPoint(new THREE.Vector3(x - 4, y - 1, z - 4));
    box.expandByPoint(new THREE.Vector3(x + 4, y + 15, z + 4));
  }
  geometry.boundingBox = box;
  geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

/** One material to see and one for the shadow map. */
function pictureMaterials() {
  const col = tex('trees_far.webp', { srgb: true, repeat: false });
  const nrm = tex('trees_far_nrm.jpg', { repeat: false });
  const alpha = /* glsl */ `vec4 t=texture2D(tCol,vCard); vec2 tx=vCard*2048.; float lod=.5*log2(max(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx))));
    float a=t.a*(1.+max(lod,0.)*.2);`;
  const material = patch(
    new THREE.MeshStandardMaterial({ roughness: 0.9, alphaToCoverage: true, side: THREE.DoubleSide }),
    {
      uniforms: { tCol: { value: col }, tNrm: { value: nrm } },
      vertHead: CARD,
      sun: 'cloudShade(vWPos)',
      vert: {
        '#include <begin_vertex>': /* glsl */ `vec3 transformed=placeCard(cameraPosition-inst.xyz); vTint=hash1(inst.xz);
      vFade=smoothstep(${NEAR_UNTIL}.,${FAR_FROM}.,distance(inst.xyz,cameraPosition));`,
      },
      fragHead: `uniform sampler2D tCol,tNrm; varying vec2 vCard; varying float vFade; varying vec3 vR,vF; varying float vTint; vec3 gN;`,
      frag: {
        '#include <map_fragment>': /* glsl */ `${alpha}
        float hh=hash1(floor(gl_FragCoord.xy)+.5); if(hh>=vFade) discard;
        diffuseColor.a=clamp((a-.42)/max(fwidth(a),.0001)+.5,0.,1.); if(diffuseColor.a<.02) discard;
        vec3 n=texture2D(tNrm,vCard).xyz; vec2 q=(n.xy-.5)*2.;
        gN=normalize(vR*q.x+vec3(0,1,0)*(q.y*.6+.55)+vF*sqrt(max(0.,1.-dot(q,q))));
        float white=smoothstep(.25,.6,min(t.r,t.b));
        diffuseColor.rgb=mix(t.rgb*mix(vec3(.70,.84,.74),vec3(.92,.98,.82),vTint)*mix(.62,1.12,smoothstep(.05,.75,n.z)),t.rgb,white);`,
        '#include <normal_fragment_maps>': `normal=normalize((viewMatrix*vec4(gN,0.)).xyz);`,
      },
    },
  );
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.tCol = { value: col };
    sh.uniforms.uSun = U.uSun;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSun;\n${CARD}`)
      .replace('#include <begin_vertex>', 'vec3 transformed=placeCard(uSun);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tCol; varying vec2 vCard;')
      .replace('#include <map_fragment>', `${alpha} if(a<.45) discard;`);
  };
  return { material, depth };
}
