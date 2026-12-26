import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { patch, tex } from '../../gfx';
import { FAR_FROM, NEAR_UNTIL, type Tree } from './tree';

/** the most of each kind drawn with real branches */
const MOST = 70;

interface Kind {
  twigs: THREE.InstancedMesh;
  bark: THREE.InstancedMesh;
}

/** Trees close to the camera, with real branches. They fade into the pictures of `FarTrees` with distance. */
export class NearTrees {
  readonly group = new THREE.Group();
  private kinds: Kind[];

  constructor(gltf: GLTF, kinds: number) {
    const { twig, bark } = treeMaterials();
    const make = (name: string, material: THREE.Material) => {
      const { geometry } = gltf.scene.getObjectByName(name) as THREE.Mesh;
      const mesh = new THREE.InstancedMesh(geometry, material, MOST);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    };
    this.kinds = Array.from({ length: kinds }, (_, i) => ({
      twigs: make(`twig${i}`, twig),
      bark: make(`bark${i}`, bark),
    }));
  }

  /** Shows the trees among `trees` that are close enough. */
  show(trees: Iterable<Tree>, cam: THREE.Vector3) {
    const counts = this.kinds.map(() => 0);
    const up = new THREE.Vector3(0, 1, 0);
    const matrix = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const size = new THREE.Vector3();
    for (const tree of trees) {
      at.set(tree.x, tree.y, tree.z);
      if (at.distanceToSquared(cam) > (FAR_FROM + 2) ** 2 || counts[tree.kind] >= MOST) {
        continue;
      }
      matrix.compose(at, turn.setFromAxisAngle(up, tree.turn), size.setScalar(tree.scale));
      const { twigs, bark } = this.kinds[tree.kind];
      twigs.setMatrixAt(counts[tree.kind], matrix);
      bark.setMatrixAt(counts[tree.kind], matrix);
      counts[tree.kind]++;
    }
    this.kinds.forEach(({ twigs, bark }, i) => {
      for (const mesh of [twigs, bark]) {
        mesh.count = counts[i];
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  }
}

function treeMaterials() {
  const fade = `float hh=hash1(floor(gl_FragCoord.xy)+.5); if(hh<vFade) discard;`;
  const vertHead = `varying float vFade; varying float vSky; varying vec3 vWN; varying float vTint;`;
  const vert = {
    '#include <begin_vertex>': /* glsl */ `#include <begin_vertex>
    { vec3 o=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; vFade=smoothstep(${NEAR_UNTIL}.,${FAR_FROM}.,distance(o,cameraPosition)); vTint=hash1(o.xz);
      float sw=position.y*position.y*.00035+length(position.xz)*.008; transformed.x+=sin(uTime*1.3+o.x+position.y*.4)*sw; transformed.z+=cos(uTime*1.1+o.z)*sw;
      #ifdef USE_COLOR
        vSky=color.r;
      #endif
      vWN=normalize(mat3(instanceMatrix)*normal); }`,
  };
  const twigTex = tex('twig.webp', { srgb: true, repeat: false, flip: false });
  const twig = patch(
    new THREE.MeshStandardMaterial({
      map: twigTex,
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.85,
      alphaToCoverage: true,
      transparent: false,
    }),
    {
      vertHead,
      vert,
      fragHead: `varying float vFade; varying float vSky; varying vec3 vWN; varying float vTint;`,
      sun: 'cloudShade(vWPos)',
      frag: {
        '#include <color_fragment>': '',
        '#include <alphatest_fragment>': /* glsl */ `${fade}
        { float a=diffuseColor.a; vec2 tx=vMapUv*1024.; float lod=.5*log2(max(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx))));
          a*=1.+max(lod,0.)*.28; diffuseColor.a=clamp((a-.42)/max(fwidth(a),.0001)+.5,0.,1.); if(diffuseColor.a<.02) discard; }
        float lump=vnoise(vWPos.xz*2.3+vWPos.y*1.7)*.6+vnoise(vWPos.xy*6.)*.4;
        float snow=smoothstep(.62,1.02,vSky*.95+lump*.62)*(gl_FrontFacing==(vWN.y>0.)?1.:.55);
        diffuseColor.rgb=mix(diffuseColor.rgb*mix(vec3(.70,.84,.74),vec3(.92,.98,.82),vTint)*(.35+.65*vSky),vec3(.88,.91,.95),snow);`,
        // needles scatter light: bend card normals towards the shape of the whole tree
        '#include <normal_fragment_maps>': `{ vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); normal=normalize(mix(normal,up,.42)); }`,
      },
    },
  );
  const bark = patch(
    new THREE.MeshStandardMaterial({
      map: tex('bark_col.jpg', { srgb: true }),
      normalMap: tex('bark_nrm.jpg'),
      roughness: 0.95,
    }),
    {
      vertHead,
      vert,
      fragHead: 'varying float vFade;',
      frag: { '#include <alphatest_fragment>': fade },
    },
  );
  return { twig, bark };
}
