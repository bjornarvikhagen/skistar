import * as THREE from 'three';
import { patch, tex } from '../gfx';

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

/** Shader function: tilts a normal as if the surface had the height `h`. */
const BUMP = /* glsl */ `vec3 bump(vec3 n, float h){ vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition), r1=cross(sy,n), r2=cross(n,sx); float d=dot(sx,r1);
  vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*n-g); }`;

/** Shell jacket and trousers. The folds are real geometry; seams, zips, piping and weave are drawn here. */
export function outfitMaterial() {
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
    /** snow dust on the legs */
    uSnow: { value: 0.35 },
  };
  // vR: distance from the hem (below 0 on the trousers), along the arm, from the piping. vF: shade and light in folds.
  const varyings = 'varying vec3 vB, vBN; varying vec4 vR; varying vec2 vF;';
  const material = patch(
    new THREE.MeshPhysicalMaterial({
      roughness: 0.6,
      side: THREE.DoubleSide,
      sheen: 0.18,
      sheenRoughness: 0.55,
    }),
    {
      uniforms,
      sun: 'mix(vF.x,1.,.5)',
      vertHead: `attribute vec3 color; attribute vec2 uv1; ${varyings}`,
      vert: {
        '#include <begin_vertex>':
          '#include <begin_vertex>\n vB=position; vBN=normal; vR=vec4(uv,uv1); vF=vec2(color.r,color.g*2.);',
      },
      fragHead: `${varyings} uniform vec3 jA,jB,jZ,pA,pB; uniform float uPat,uSnow; uniform sampler2D tFab; float gH, gZip; ${BUMP}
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
          float w=1.-smoothstep(.0021,.0032,abs(pipe)); w*=step(y,.9); c=mix(pA*mix(1.,vF.y,.85),pB,w); gH+=w*.0016;
          seam=max(seam,ln(abs(pipe)-.0065,.0011)*.7); if(y<.115) seam=max(seam,ln(y-.1,.0014)); if(abs(y-.36)<.2&&abs(vBN.z)<.4) seam=max(seam,0.);
        }
        gH-=seam*.0011; c*=1.-seam*.38;
        if(!gl_FrontFacing) c*=.35;
        float dust=smoothstep(.55,1.05,vnoise(vB.xy*70.)*.35+vnoise(vB.zy*190.)*.45+vnoise(vB.xy*420.)*.2+.42*smoothstep(.40,.07,y))*uSnow*(.75*smoothstep(.34,.08,y)+.03);
        diffuseColor.rgb=mix(c*(.5+.5*vF.x),vec3(.88,.91,.95),clamp(dust,0.,.85));`,
        '#include <roughnessmap_fragment>':
          'float roughnessFactor=roughness; roughnessFactor=mix(roughnessFactor,.35,gZip); if(vR.x<0.) roughnessFactor+=.12;',
        '#include <normal_fragment_maps>': /* glsl */ `#include <normal_fragment_maps>
        { vec3 w=abs(vBN); vec2 q=w.x>w.z?vB.zy:vB.xy; vec3 fn=texture2D(tFab,q*(vR.x>0.?14.:8.)).xyz*2.-1.; float fd=1.-smoothstep(2.,8.,length(vViewPosition));
          normal=normalize(normal+vec3(fn.xy*(vR.x>0.?.13:.32)*fd,0.)); if(fd>.02) normal=mix(normal,bump(normal,gH),fd); }`,
        '#include <aomap_fragment>':
          'reflectedLight.indirectDiffuse*=vF.x; reflectedLight.indirectSpecular*=vF.x*vF.x;',
      },
    },
  );
  return { material, uniforms };
}

interface KitOptions {
  /** textures to use, `rider/<name>_col.webp` and `_nrm.webp` */
  name: string;
  /** which part of the photo texture takes the chosen colour */
  recolour: 'all' | 'bright' | 'orange' | 'goggles';
  /** how bright the recoloured part is in the photo */
  brightness?: number;
  roughness: number;
  extra?: THREE.MeshPhysicalMaterialParameters;
}

/** Helmet, goggles, boots, gloves and pack. */
export function kitMaterial({ name, recolour, brightness = 0.5, roughness, extra }: KitOptions) {
  const uniforms = { cA: colour(), cB: colour(), cC: colour(), uBase: { value: brightness } };
  const map = tex(`rider/${name}_col.webp`, { srgb: true });
  const normalMap = tex(`rider/${name}_nrm.webp`);
  // c is the photo's colour and l its brightness; the goggles have a lens (A at the top, B below) and a frame (C)
  const recolouring = {
    all: 'c=cA*clamp(l/uBase,.25,1.7);',
    bright: 'c=mix(c*.6,cA*1.,max(smoothstep(.18,.4,l),smoothstep(.19,.2,vB.y)));',
    orange: 'float o=smoothstep(.10,.28,c.r-c.b); c=mix(c*.8,cA*clamp(l/uBase,.35,1.5),o);',
    goggles: `float o=smoothstep(.10,.26,c.r-c.b)*(1.-vK.y); gLens=o; float up=clamp((vB.y-.09)/.06,0.,1.); vec3 lens=mix(cB,cA,clamp(up+dot(normalize(vViewPosition),normalize(vNormal))*-.35+.2,0.,1.)); c=mix(mix(cC,cC*.10+.015,vK.y),lens,o);`,
  }[recolour];
  const material = patch(
    new THREE.MeshPhysicalMaterial({ map, normalMap, roughness, side: THREE.DoubleSide, ...extra }),
    {
      uniforms,
      vertHead: `varying vec3 vB; varying vec3 vK; ${recolour === 'goggles' ? 'attribute vec3 color;' : ''}`,
      vert: {
        '#include <begin_vertex>': `#include <begin_vertex>\n vB=position; vK=${recolour === 'goggles' ? 'color' : 'vec3(1.)'};`,
      },
      fragHead: 'varying vec3 vB; varying vec3 vK; uniform vec3 cA,cB,cC; uniform float uBase; float gLens;',
      frag: {
        '#include <color_fragment>': `{ vec3 c=diffuseColor.rgb; float l=dot(c,vec3(.3,.59,.11)); gLens=0.; ${recolouring} diffuseColor.rgb=c; }`,
        '#include <roughnessmap_fragment>': 'float roughnessFactor=mix(roughness,.05,gLens);',
        '#include <metalnessmap_fragment>': 'float metalnessFactor=mix(metalness,.82,gLens);',
        '#include <normal_fragment_maps>':
          '#include <normal_fragment_maps>\n normal=normalize(mix(normal,nonPerturbedNormal,gLens*.85));',
      },
    },
  );
  return { material, uniforms };
}

/** Photo skin: soft red light bleeding into the shaded side, a little shine on nose and cheekbones. */
export function skinMaterial() {
  const map = tex('rider/face_col.webp', { srgb: true });
  return patch(
    new THREE.MeshPhysicalMaterial({
      map,
      bumpMap: map,
      bumpScale: 0.6,
      roughness: 0.56,
      specularIntensity: 0.6,
      sheen: 0.35,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0xff9a78),
    }),
  );
}

/** Knit and jersey for the hat and neck warmer. */
export function knitMaterial(ribbed: boolean) {
  const uniforms = { cA: colour(), tFab: { value: tex('fabric_nrm.jpg') } };
  const material = patch(
    new THREE.MeshPhysicalMaterial({ roughness: 0.92, sheen: 0.5, sheenRoughness: 0.6 }),
    {
      uniforms,
      vertHead: 'varying vec3 vB, vBN; attribute vec3 color; varying float vE;',
      vert: { '#include <begin_vertex>': '#include <begin_vertex>\n vB=position; vBN=normal; vE=color.g;' },
      fragHead: `varying vec3 vB, vBN; varying float vE; uniform vec3 cA; uniform sampler2D tFab; float gH; ${BUMP}`,
      frag: {
        '#include <color_fragment>': ribbed
          ? `float a=atan(vB.x,-vB.z-.02); float r=abs(sin(a*46.)); float cuff=1.-smoothstep(.052,.055,vE); gH=.0016*r+.0026*cuff+.0005*sin(vB.y*1500.); diffuseColor.rgb=cA*(.62+.38*r)*(1.-.35*smoothstep(.004,.0,abs(vE-.055)));`
          : 'gH=0.; diffuseColor.rgb=cA;',
        '#include <normal_fragment_maps>':
          '#include <normal_fragment_maps>\n { vec3 w=abs(vBN); vec3 fn=texture2D(tFab,(w.x>w.z?vB.zy:vB.xy)*16.).xyz*2.-1.; float fd=1.-smoothstep(1.5,5.,length(vViewPosition)); normal=normalize(normal+vec3(fn.xy*.22*fd,0.)); if(fd>.02) normal=mix(normal,bump(normal,gH),fd); }',
      },
    },
  );
  return { material, uniforms };
}

export function eyeMaterial() {
  return patch(
    new THREE.MeshPhysicalMaterial({
      map: tex('rider/eye_col.webp', { srgb: true }),
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    }),
  );
}

/** Lashes and brows. */
export function hairMaterial() {
  return patch(
    new THREE.MeshStandardMaterial({
      map: tex('rider/hair.webp', { srgb: true }),
      color: 0x6b5140,
      roughness: 0.8,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
}
