import * as THREE from 'three';
import { type Patch, patch, tex } from '../gfx';
import { CLOSENESS, type Closeness } from './closeness';

/*
 * What the rider wears. Colours are uniforms, so changing gear only means painting them; see `paint`.
 * Short names in the shaders: vB is the place on the body in the pose it was modelled in, vBN the normal there.
 */
type Uniforms = Record<string, THREE.IUniform>;
const colour = () => ({ value: new THREE.Color() });

/** Sets the named colours. If there are fewer colours than names, the last one fills up. */
export function paint(uniforms: Uniforms, names: string[], colours: readonly string[]) {
  names.forEach((name, i) => {
    uniforms[name].value.set(colours[Math.min(i, colours.length - 1)]);
  });
}

/** `patch` for something on the body: other parts of the body keep light away from it. */
function onBody<T extends THREE.Material>(material: T, closeness: Closeness, p: Patch = {}): T {
  const { frag = {}, fragHead = '' } = p;
  return patch(material, {
    ...p,
    uniforms: { ...closeness.uniforms, ...p.uniforms },
    fragHead: `${CLOSENESS}\n${fragHead}`,
    frag: {
      ...frag,
      '#include <aomap_fragment>': `${frag['#include <aomap_fragment>'] ?? ''}
        { float open=openness(vWPos,inverseTransformDirection(normal,viewMatrix));
          reflectedLight.indirectDiffuse*=open; reflectedLight.indirectSpecular*=open*open; reflectedLight.directDiffuse*=.7+.3*open; }`,
    },
  });
}

/**
 * Remembers the sunlight, with its shadows, for materials that do more with it than three.js does. It is used as `sun` in
 * a patch, and doesn't change the light.
 */
const KEEP_SUN = 'keepSun(directLight.color, directLight.direction)';
const SUN = /* glsl */ `vec3 gSunCol=vec3(0.), gSunDir=vec3(0.,1.,0.); float keepSun(vec3 c, vec3 d){ gSunCol=c; gSunDir=d; return 1.; }`;

/** Shader function: tilts a normal as if the surface had the height `h`. */
const BUMP = /* glsl */ `vec3 bump(vec3 n, float h){ vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition), r1=cross(sy,n), r2=cross(n,sx); float d=dot(sx,r1);
  vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*n-g); }`;

/** Shell jacket and trousers. The folds are real geometry; seams, zips, piping and weave are drawn here. */
export function outfitMaterial(closeness: Closeness) {
  const uniforms = {
    // jacket, its second colour and its zips; trousers and their piping
    jA: colour(),
    jB: colour(),
    jZ: colour(),
    pA: colour(),
    pB: colour(),
    /** 0 plain, 1 yoke in the second colour, 2 body in the second colour */
    uPat: { value: 0 },
    tFab: { value: tex('fabric_nrm.jpg') },
    tCrease: { value: tex('rider/creases.webp') },
    /** snow dust on the legs */
    uSnow: { value: 0.35 },
  };
  // vR: distance from the hem (below 0 on the trousers), along the arm, from the piping. vF: shade and light in folds.
  // vAx, vAy: where the x and y of the modelled pose point now
  const varyings = 'varying vec3 vB, vBN, vAx, vAy; varying vec4 vR; varying vec2 vF;';
  const material = onBody(
    new THREE.MeshPhysicalMaterial({
      roughness: 0.58,
      side: THREE.DoubleSide,
      sheen: 0.22,
      sheenRoughness: 0.5,
    }),
    closeness,
    {
      uniforms,
      sun: 'mix(vF.x,1.,.35)',
      vertHead: `attribute vec3 color; attribute vec2 uv1; ${varyings}`,
      vert: {
        '#include <begin_vertex>':
          '#include <begin_vertex>\n vB=position; vBN=normal; vR=vec4(uv,uv1); vF=vec2(color.r,color.g*2.);\n vAx=normalize(normalMatrix*(skinMatrix*vec4(1.,0.,0.,0.)).xyz); vAy=normalize(normalMatrix*(skinMatrix*vec4(0.,1.,0.,0.)).xyz);',
      },
      fragHead: `${varyings} uniform vec3 jA,jB,jZ,pA,pB; uniform float uPat,uSnow; uniform sampler2D tFab, tCrease; float gH, gZip, gFold; ${BUMP}
      // a texture of tilts laid on the cloth from the front and from the side, turned to how the cloth hangs now
      vec3 tilt(sampler2D t, float size, float seed){ vec3 w=abs(vBN); float side=smoothstep(-.12,.12,w.x-w.z);
        vec3 a=texture2D(t,vB.xy*size+seed).xyz, b=texture2D(t,vB.zy*size+seed+.37).xyz; a.xy=a.xy*2.-1.; b.xy=b.xy*2.-1.; vec3 az=cross(vAx,vAy);
        gFold=mix(a.z,b.z,side); return mix(vAx*a.x+vAy*a.y, az*b.x+vAy*b.y, side); }
      // a line where d is 0, and the distance to a line from a to b
      float ln(float d,float w){ return 1.-smoothstep(w*.55,w,abs(d)); }
      float seg(vec2 p,vec2 a,vec2 b){ vec2 q=b-a; return length(p-a-q*clamp(dot(p-a,q)/dot(q,q),0.,1.)); }`,
      frag: {
        '#include <color_fragment>': /* glsl */ `
        float x=vB.x,y=vB.y,hem=vR.x,arm=abs(vR.y),pipe=vR.z; bool front=vBN.z<-.12, sleeve=arm>.02; vec3 c; gH=0.; gZip=0.; float seam=0.;
        if(hem>0.){
          c=jA;
          if(uPat>.5&&uPat<1.5){ float q=sleeve?(.42-arm)*.25:(y-1.315-abs(x)*.12); c=q>0.?jB:jA; seam=max(seam,ln(q,.0022)); }
          if(uPat>1.5){ float q=sleeve?(arm-1.0)*.25:(1.045-y); c=q>0.?jB:jA; seam=max(seam,ln(q,.0022)); }
          if(!sleeve){
            if(front){
              float z=max(abs(x+.004)-.0,0.), top=step(1.255,y); // half zip under a storm flap
              gH+=.0022*top*(1.-smoothstep(.019,.022,abs(x+.012))); seam=max(seam,ln(abs(x+.012)-.0165,.0013)*top);
              gZip=max(gZip,ln(seg(vec2(x,y),vec2(.052,1.155),vec2(.050,1.275)),.0042));                       // chest pocket
              seam=max(seam,ln(seg(vec2(x,y),vec2(.052,1.150),vec2(.050,1.280))-.0085,.0012));
              float f=y-1.092-.10*x*x; gH+=.0020*(smoothstep(.0,.003,f)*(1.-smoothstep(.028,.031,f)))*step(abs(x),.098); // kangaroo pocket flap
              seam=max(seam,max(ln(f,.0016),ln(f-.029,.0011))*step(abs(x),.098));
            } else seam=max(seam,ln(y-1.335,.0016)*.8);
            seam=max(seam,ln(hem-.030,.0012)); gH-=.0010*(1.-smoothstep(.028,.031,hem));
          } else {
            seam=max(seam,max(ln(arm-1.0,.006)*.5,ln((arm-1.80)*.22,.0014)));
            if(vR.y<-.3&&vR.y>-.9&&vBN.x<-.25&&x<-.2) gZip=max(gZip,ln(seg(vec2(vB.z,arm*.27),vec2(.028,.110),vec2(.004,.215)),.0040)); // sleeve pocket
            float tab=smoothstep(1.80,1.815,arm); c=mix(c,c*.86,tab);
          }
          c=mix(c,jZ,gZip); gH+=gZip*.0012*sin((x+y+vB.z)*2600.)*.5+gZip*.001;
        } else {
          float w=1.-smoothstep(.0014,.0022,abs(pipe)); w*=step(y,.9); c=mix(pA*mix(1.,vF.y,.85),pB,w); gH+=w*.0016;
          seam=max(seam,ln(abs(pipe)-.0065,.0011)*.7); if(y<.115) seam=max(seam,ln(y-.1,.0014)); if(abs(y-.36)<.2&&abs(vBN.z)<.4) seam=max(seam,0.);
        }
        gH-=seam*.0011; c*=1.-seam*.38;
        if(!gl_FrontFacing) c*=.7; // the lining
        float dust=smoothstep(.55,1.05,vnoise(vB.xy*70.)*.35+vnoise(vB.zy*190.)*.45+vnoise(vB.xy*420.)*.2+.42*smoothstep(.40,.07,y))*uSnow*(.75*smoothstep(.34,.08,y)+.03);
        diffuseColor.rgb=mix(c*(.5+.5*vF.x),vec3(.88,.91,.95),clamp(dust,0.,.85));`,
        '#include <roughnessmap_fragment>':
          'float roughnessFactor=roughness; roughnessFactor=mix(roughnessFactor,.35,gZip); if(vR.x<0.) roughnessFactor+=.12;',
        '#include <normal_fragment_maps>': /* glsl */ `#include <normal_fragment_maps>
        { bool jacket=vR.x>0.; float fd=1.-smoothstep(2.,8.,length(vViewPosition)), arm=abs(vR.y);
          // cloth creases most where it bends: elbows, waist, knees and over the boots
          float bends=jacket?.55+.45*max(smoothstep(.55,.0,abs(arm-1.)),smoothstep(.16,.0,vR.x)*step(arm,.02)):.45+.55*max(smoothstep(.16,.0,abs(vB.y-.50)),smoothstep(.30,.12,vB.y));
          float face=gl_FrontFacing?1.:-1.;
          vec3 fold=tilt(tCrease,jacket?2.6:1.9,0.)*(jacket?.62:.55)*bends+tilt(tCrease,jacket?6.3:4.7,.21)*.22*bends;
          normal=normalize(normal+fold*face+tilt(tFab,jacket?14.:8.,0.)*(jacket?.13:.30)*fd*face); if(fd>.02) normal=mix(normal,bump(normal,gH),fd); }`,
        '#include <aomap_fragment>':
          'reflectedLight.indirectDiffuse*=vF.x; reflectedLight.indirectSpecular*=vF.x*vF.x;',
      },
    },
  );
  return { material, uniforms };
}

export interface KitOptions {
  /** textures to use, `rider/<name>_col.webp` (colour), `_nrm` (tilt) and `_orm` (green roughness, blue metal) */
  name: string;
  /** which part of the photo texture takes the chosen colour */
  recolour: 'all' | 'bright' | 'orange' | 'goggles';
  /** how bright the recoloured part is in the photo */
  brightness?: number;
  /** multiplies the roughness in the texture */
  roughness?: number;
  extra?: THREE.MeshPhysicalMaterialParameters;
}

/** Helmet, goggles, boots, gloves and pack. */
export function kitMaterial(
  { name, recolour, brightness = 0.5, roughness = 1, extra }: KitOptions,
  closeness: Closeness,
) {
  const uniforms = {
    cA: colour(),
    cB: colour(),
    cC: colour(),
    uBase: { value: brightness },
    /** boots: nothing is drawn above this height, so that a stiff cuff doesn't cut through walking trousers */
    uCuff: { value: 1 },
  };
  const map = tex(`rider/${name}_col.webp`, { srgb: true });
  const normalMap = tex(`rider/${name}_nrm.webp`);
  const surface = tex(`rider/${name}_orm.webp`);
  // c is the photo's colour and l its brightness; the goggles have a lens (A at the top, B below) and a frame (C)
  const recolouring = {
    all: 'c=cA*clamp(l/uBase,.25,1.7);',
    bright: 'c=mix(c*.6,cA*1.,max(smoothstep(.18,.4,l),smoothstep(.19,.2,vB.y)));',
    orange:
      'if(vB.y>uCuff) discard; float o=smoothstep(.10,.28,c.r-c.b); c=mix(c*.8,cA*clamp(l/uBase,.35,1.5),o);',
    goggles: `float o=smoothstep(.10,.26,c.r-c.b)*(1.-vK.y); gLens=o; float up=clamp((vB.y-.09)/.06,0.,1.); vec3 lens=mix(cB,cA,clamp(up+dot(normalize(vViewPosition),normalize(vNormal))*-.35+.2,0.,1.)); c=mix(mix(cC,cC*.10+.015,vK.y),lens,o);`,
  }[recolour];
  const material = onBody(
    new THREE.MeshPhysicalMaterial({
      map,
      normalMap,
      roughnessMap: surface,
      metalnessMap: surface,
      roughness,
      metalness: 1,
      side: THREE.DoubleSide,
      ...extra,
    }),
    closeness,
    {
      uniforms,
      vertHead: `varying vec3 vB; varying vec3 vK; ${recolour === 'goggles' ? 'attribute vec3 color;' : ''}`,
      vert: {
        '#include <begin_vertex>': `#include <begin_vertex>\n vB=position; vK=${recolour === 'goggles' ? 'color' : 'vec3(1.)'};`,
      },
      fragHead:
        'varying vec3 vB; varying vec3 vK; uniform vec3 cA,cB,cC; uniform float uBase, uCuff; float gLens;',
      frag: {
        '#include <color_fragment>': `{ vec3 c=diffuseColor.rgb; float l=dot(c,vec3(.3,.59,.11)); gLens=0.; ${recolouring} diffuseColor.rgb=c; }`,
        '#include <roughnessmap_fragment>':
          '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.05,gLens);',
        '#include <metalnessmap_fragment>':
          '#include <metalnessmap_fragment>\n metalnessFactor=mix(metalnessFactor,.82,gLens);',
        '#include <normal_fragment_maps>':
          '#include <normal_fragment_maps>\n normal=normalize(mix(normal,nonPerturbedNormal,gLens*.85));',
      },
    },
  );
  return { material, uniforms };
}

/**
 * Photo skin. Light goes a little way into skin and comes out redder, so the edge of a shadow glows and nothing gets
 * quite black. Pores and fine lines break up the shine, which is strongest on forehead, nose and lips.
 */
export function skinMaterial(closeness: Closeness, someoneElse?: THREE.Texture) {
  // the others can blink and talk; the rider's face has none of the shapes for it
  const face = { uBlink: { value: 0 }, uTalk: { value: 0 } };
  const lively = {
    vertHead: 'varying vec3 vB, vBN; attribute vec3 blink, talk; uniform float uBlink, uTalk;',
    vert: {
      '#include <begin_vertex>':
        '#include <begin_vertex>\n vB=position; vBN=normal; transformed+=blink*uBlink+talk*uTalk;',
    },
  };
  const material = onBody(
    new THREE.MeshPhysicalMaterial({
      map: someoneElse ?? tex('rider/face_col.webp', { srgb: true }),
      roughness: 0.5,
      specularIntensity: 0.75,
      sheen: 0.25,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color(0xffc3a8),
    }),
    closeness,
    {
      uniforms: { tPores: { value: tex('rider/pores.webp') }, ...face },
      sun: KEEP_SUN,
      vertHead: 'varying vec3 vB, vBN;',
      vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vBN=normal;' },
      ...(someoneElse && lively),
      fragHead: `varying vec3 vB, vBN; uniform sampler2D tPores; float gPore; ${SUN}`,
      frag: {
        '#include <color_fragment>': /* glsl */ `
        { vec3 w=abs(vBN); gPore=texture2D(tPores,(w.x>w.z?vB.zy:vB.xy)*34.).z;
          float patchy=vnoise(vB.xy*70.)*.5+vnoise(vB.xy*190.+vB.z*60.)*.5;
          vec3 c=diffuseColor.rgb; float l=dot(c,vec3(.3,.59,.11));
          c=mix(vec3(l),c,1.12)*vec3(.86,.80,.77); // a little sun and cold air
          diffuseColor.rgb=c*(.90+.14*patchy)*mix(vec3(1.),vec3(1.,.92,.90),patchy*.5)*(.88+.12*gPore); }`,
        '#include <roughnessmap_fragment>': /* glsl */ `
        float oily=exp(-pow(abs(vB.x)/.026,2.))*step(vB.z,-.05); // down the middle of the face
        float roughnessFactor=clamp(roughness-.10*oily+(.5-gPore)*.18,.3,.8);`,
        '#include <normal_fragment_maps>': /* glsl */ `
        vec3 smoothNormal=normal;
        { vec3 w=abs(vBN); vec2 p=texture2D(tPores,(w.x>w.z?vB.zy:vB.xy)*34.).xy*2.-1.; float fd=1.-smoothstep(1.,3.5,length(vViewPosition)); normal=normalize(normal+vec3(p*.42*fd,0.)); }`,
        '#include <aomap_fragment>': /* glsl */ `
        { float f=dot(smoothNormal,gSunDir); vec3 reach=vec3(.42,.16,.09);
          vec3 soaked=clamp((f+reach)/(1.+reach),0.,1.); soaked*=soaked;
          reflectedLight.directDiffuse+=gSunCol*diffuseColor.rgb*RECIPROCAL_PI*max(soaked-max(f,0.),0.)*vec3(1.,.72,.6); }`,
      },
    },
  );
  material.userData.uniforms = face;
  return material;
}

/** Bare hands. They hang loosely, and can close around a handle or open up. */
export function handMaterial(closeness: Closeness, tone: THREE.Color) {
  const uniforms = { uMug: { value: 0 }, uOpen: { value: 0 } };
  const material = onBody(
    new THREE.MeshPhysicalMaterial({
      color: tone,
      vertexColors: true,
      roughness: 0.55,
      specularIntensity: 0.6,
      sheen: 0.2,
      sheenColor: new THREE.Color(0xffc3a8),
    }),
    closeness,
    {
      uniforms,
      vertHead: 'attribute vec3 mug, open; uniform float uMug, uOpen; varying vec3 vB;',
      vert: {
        '#include <begin_vertex>':
          '#include <begin_vertex>\n vB=position; transformed+=mug*uMug+open*uOpen*(1.-uMug);',
      },
      fragHead: 'varying vec3 vB;',
      frag: {
        '#include <color_fragment>':
          '#include <color_fragment>\n diffuseColor.rgb*=vec3(.86,.79,.75)*(.92+.16*vnoise(vB.xy*170.+vB.z*90.));',
      },
    },
  );
  return { material, uniforms };
}

/** A whole head of hair, for people without a hat. Under a hat only what comes out below it is drawn. */
export function hairMaterial(closeness: Closeness, strands: THREE.Texture) {
  const uniforms = { cHair: colour(), tStrands: { value: strands }, uUnderHat: { value: 0 } };
  const material = onBody(
    new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide, alphaToCoverage: true }),
    closeness,
    {
      uniforms,
      vertHead: 'varying vec3 vB; varying vec2 vHairUv; varying float vRim; uniform float uUnderHat;',
      vert: {
        // vRim: how far above the rim of the hat. Up there hair is pressed to the head.
        '#include <begin_vertex>': /* glsl */ `#include <begin_vertex>
        { vB=position; vHairUv=uv; vRim=position.y-mix(.158,.108,smoothstep(-.09,.09,position.z));
          float r=length(position.xz), flat_=min(r,mix(.074,.082,smoothstep(.03,.09,abs(position.z)))); 
          transformed.xz*=mix(1.,flat_/max(r,1e-4),uUnderHat*smoothstep(-.045,.0,vRim)); }`,
      },
      fragHead:
        'varying vec3 vB; varying vec2 vHairUv; varying float vRim; uniform vec3 cHair; uniform sampler2D tStrands; uniform float uUnderHat; float gStrand;',
      frag: {
        '#include <map_fragment>': /* glsl */ `
        if(uUnderHat>.5&&vRim>.012) discard;
        vec4 strand=texture2D(tStrands,vHairUv); gStrand=strand.r;
        diffuseColor.a=clamp((strand.a-.42)/max(fwidth(strand.a),.001)+.5,0.,1.); if(diffuseColor.a<.02) discard;
        diffuseColor.rgb=cHair*(.30+1.35*strand.r*strand.r*1.6)*mix(.72,1.12,smoothstep(.02,.22,vB.y));
        if(!gl_FrontFacing) diffuseColor.rgb*=.55;`,
        '#include <roughnessmap_fragment>': 'float roughnessFactor=clamp(roughness+(.5-gStrand)*.5,.32,.9);',
      },
    },
  );
  return { material, uniforms };
}

/** Head hair: ribbons with painted strands that shine along their length and sway with the movement. */
export function locksMaterial(closeness: Closeness) {
  const uniforms = {
    cHair: colour(),
    tLocks: { value: tex('rider/locks.webp', { repeat: false }) },
    /** how far the tips are blown, in the space of the head */
    uSway: { value: new THREE.Vector3() },
  };
  // vL: how far along the strand, how deep in the hair, and a number for each ribbon. vT: the way the strand runs.
  const varyings = 'varying vec3 vL, vT; varying vec2 vLockUv;';
  const material = onBody(
    new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.DoubleSide, alphaToCoverage: true }),
    closeness,
    {
      uniforms,
      sun: KEEP_SUN,
      vertHead: `attribute vec3 color; attribute vec4 tangent; uniform vec3 uSway; ${varyings}`,
      vert: {
        '#include <begin_vertex>': /* glsl */ `#include <begin_vertex>
        { vL=color; vLockUv=uv; vT=normalize(normalMatrix*tangent.xyz); float t=color.r*color.r, blown=length(uSway);
          vec3 flutter=vec3(sin(uTime*9.+color.b*40.+color.r*4.),sin(uTime*11.+color.b*70.+color.r*5.),sin(uTime*7.+color.b*23.))*(.002+blown*.13);
          transformed+=(uSway*(.6+.8*color.b)+flutter)*t; }`,
      },
      fragHead: `${varyings} uniform vec3 cHair; uniform sampler2D tLocks; ${SUN}`,
      frag: {
        '#include <map_fragment>': /* glsl */ `
        vec4 lock=texture2D(tLocks,vLockUv); float cover=lock.a;
        diffuseColor.a=clamp((cover-.36)/max(fwidth(cover),.001)+.5,0.,1.); if(diffuseColor.a<.02) discard;
        // darker at the root and deep inside, bleached by the sun at the tips
        diffuseColor.rgb=cHair*(.45+.75*lock.r)*mix(.55,1.35,smoothstep(0.,.9,vL.r))*(.45+.65*vL.g)*(.85+.3*vL.b);`,
        '#include <aomap_fragment>': /* glsl */ `
        { vec3 T=normalize(vT+normal*(lock.r-.6)*.35), V=normalize(vViewPosition), H=normalize(V+gSunDir);
          float th=dot(T,H), s1=pow(sqrt(max(1.-th*th,0.)),90.), th2=dot(normalize(T+normal*.14),H), s2=pow(sqrt(max(1.-th2*th2,0.)),22.);
          float lit=smoothstep(-.3,.6,dot(normal,gSunDir)); float through=pow(max(dot(-V,gSunDir),0.),5.);
          reflectedLight.directSpecular=gSunCol*lit*(vec3(.030)*s1+diffuseColor.rgb*.34*s2)*(.4+.6*vL.g);
          reflectedLight.directDiffuse+=gSunCol*diffuseColor.rgb*RECIPROCAL_PI*(max(lit*.45-max(dot(normal,gSunDir),0.)*.4,0.)+through*.9); }`,
      },
    },
  );
  return { material, uniforms };
}

/** Pack straps: padded mesh with webbing down the middle, stitched along both sides. */
export function strapMaterial(closeness: Closeness) {
  const uniforms = { cA: colour(), tFab: { value: tex('fabric_nrm.jpg') } };
  const material = onBody(new THREE.MeshStandardMaterial({ roughness: 0.82 }), closeness, {
    uniforms,
    vertHead: 'varying vec3 vB, vBN;',
    vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vBN=normal;' },
    fragHead: `varying vec3 vB, vBN; uniform vec3 cA; uniform sampler2D tFab; float gH; ${BUMP}`,
    frag: {
      '#include <color_fragment>': /* glsl */ `
      { float middle=mix(.111,.103,smoothstep(1.04,1.26,vB.y)); float d=abs(abs(vB.x)-middle); // from the middle of the strap
        float webbing=1.-smoothstep(.0085,.0095,d), weave=.5+.5*sin(vB.y*2600.)*sin(vB.x*2100.);
        vec2 cell=vec2(vB.x,vB.y)*330.; cell.x+=step(1.,mod(cell.y,2.))*.5; float hole=1.-smoothstep(.22,.34,length(fract(cell)-.5));
        float stitches=(1.-smoothstep(.0006,.0011,abs(d-.0185)))*step(.4,fract(vB.y*190.));
        float fade=1.-smoothstep(.4,1.2,fwidth(cell.y));
        gH=.0016*webbing+.0003*weave*webbing-.0008*hole*(1.-webbing)*fade;
        diffuseColor.rgb=cA*mix(1.-.55*hole*fade,1.45+.5*weave*fade,webbing)+stitches*.10; }`,
      '#include <normal_fragment_maps>':
        '#include <normal_fragment_maps>\n if(length(vViewPosition)<6.) normal=bump(normal,gH);',
    },
  });
  return { material, uniforms };
}

/** Knit and jersey for the hat and neck warmer. */
export function knitMaterial(ribbed: boolean, closeness: Closeness) {
  const uniforms = { cA: colour(), tFab: { value: tex('fabric_nrm.jpg') } };
  const material = onBody(
    new THREE.MeshPhysicalMaterial({ roughness: 0.92, sheen: 0.5, sheenRoughness: 0.6 }),
    closeness,
    {
      uniforms,
      vertHead: 'varying vec3 vB, vBN; attribute vec3 color; varying float vE;',
      vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vBN=normal; vE=color.g;' },
      fragHead: `varying vec3 vB, vBN; varying float vE; uniform vec3 cA; uniform sampler2D tFab; float gH; ${BUMP}`,
      frag: {
        '#include <color_fragment>': ribbed
          ? `float a=atan(vB.x,-vB.z-.02); gH=0.; float r=abs(sin(a*46.)); float cuff=1.-smoothstep(.052,.055,vE); gH=.0016*r+.0026*cuff+.0005*sin(vB.y*1500.); diffuseColor.rgb=cA*(.62+.38*r)*(1.-.35*smoothstep(.004,.0,abs(vE-.055)));`
          : /* glsl */ `{ // fine rib knit, stretched a little by every fold
            float a=atan(vB.x,-vB.z+.01), y=vB.y*420.; float rib=.5+.5*sin(a*150.+sin(vB.y*60.)*.6), stitch=.5+.5*sin(y*6.2831*.5+sin(a*150.)*1.2);
            gH=.0007*rib+.00025*stitch; float fade=1.-smoothstep(.5,1.6,fwidth(a*150.));
            diffuseColor.rgb=cA*mix(.86,.62+.30*rib+.12*stitch,fade)*(.92+.16*vnoise(vB.xy*160.)); }`,
        '#include <normal_fragment_maps>':
          '#include <normal_fragment_maps>\n { vec3 w=abs(vBN); vec3 fn=texture2D(tFab,(w.x>w.z?vB.zy:vB.xy)*16.).xyz*2.-1.; float fd=1.-smoothstep(1.5,5.,length(vViewPosition)); normal=normalize(normal+vec3(fn.xy*.22*fd,0.)); if(fd>.02) normal=mix(normal,bump(normal,gH),fd); }',
      },
    },
  );
  return { material, uniforms };
}

export function eyeMaterial(closeness: Closeness, someoneElse?: THREE.Texture) {
  return onBody(
    new THREE.MeshPhysicalMaterial({
      map: someoneElse ?? tex('rider/eye_col.webp', { srgb: true }),
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    }),
    closeness,
  );
}

/** Lashes and brows. */
export function browMaterial(someoneElse?: THREE.Texture) {
  const uniforms = { uBlink: { value: 0 } };
  const material = patch(
    new THREE.MeshStandardMaterial({
      map: someoneElse ?? tex('rider/hair.webp', { srgb: true }),
      color: 0x6b5140,
      roughness: 0.8,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    someoneElse && {
      uniforms,
      vertHead: 'attribute vec3 blink; uniform float uBlink;',
      vert: { '#include <begin_vertex>': '#include <begin_vertex>\n transformed+=blink*uBlink;' },
    },
  );
  material.userData.uniforms = uniforms;
  return material;
}

/** Glazed stoneware: speckled, and bare clay at the foot. */
export const mugMaterial = () =>
  patch(new THREE.MeshPhysicalMaterial({ color: 0xe9e2d2, roughness: 0.35, clearcoat: 0.6 }), {
    vertHead: 'varying vec3 vB;',
    vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position;' },
    fragHead: 'varying vec3 vB;',
    frag: {
      '#include <color_fragment>':
        '{ float dots=step(.80,vnoise(vec2(atan(vB.x+.062,vB.z)*22.,vB.y*520.))); diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.45*dots),vec3(.42,.27,.18),1.-smoothstep(-.036,-.032,vB.y)); }',
    },
  });
