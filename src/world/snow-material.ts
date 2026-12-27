import * as THREE from 'three';
import { patch, tex } from '../gfx';
import { LENGTH } from './pistes';
import { drawStreets, MAPPED } from './village/streets';

/** Metres from the camera where the sharp shadows end and the painted ones take over. */
const SHADOW_FAR = 68;

/** Paving, where cars drive, and trampled snow, from above. */
function streets() {
  const { pixels, width, height } = drawStreets();
  const map = new THREE.DataTexture(pixels, width, height);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}
/** Everything between the snow and the light in the village. `way_` is the colour of the picture above. */
const PAVING = /* glsl */ `
  if(way_.r+way_.g>.01){
    float paved=way_.r*(1.-way_.g), driven=way_.g;
    // granite setts, half a stone further along in every other row
    vec2 q=p/vec2(.27,.18); q.x+=.5*mod(floor(q.y),2.); vec2 cell=floor(q), f=abs(fract(q)-.5);
    float blur=smoothstep(.12,.55,max(fwidth(q.x),fwidth(q.y))), tone=mix(hash1(cell),.5,blur);
    float joint=mix(smoothstep(.36,.46,max(f.x,f.y*.93)),.2,blur);
    vec3 sett=mix(vec3(.25,.235,.225),vec3(.43,.405,.375),tone)*(.8+.4*a.z);
    // snow stays in the joints, along the edges and in patches
    float patches=vnoise(p*.33)*.55+vnoise(p*1.4)*.3+b.z*.3;
    float covered=smoothstep(.62,.86,patches+(1.-paved)*1.1);
    covered=max(covered,joint*.72);
    vec3 street=mix(sett,snow*.93,covered*.92);
    // wet asphalt and gritty slush, with tracks along the lane
    float lane=smoothstep(.45,.0,abs(abs(mod(p.y+.35,3.4)-1.7)-.75));
    vec3 tar=mix(vec3(.105,.108,.115),vec3(.19,.185,.18),a.z*.7+hash1(floor(p*28.))*.3*(1.-blur));
    float slush=smoothstep(.5,.95,patches+(1.-driven)*1.1-lane*.22);
    vec3 road=mix(tar,snow*vec3(.8,.79,.78),slush*.85);
    float most=max(paved,driven), here=smoothstep(.02,.35,most);
    snow=mix(snow,mix(street,road,driven),here);
    gBare=here*(1.-mix(covered,slush,driven));
    vec3 tilt=vec3((hash1(cell+3.)-.5)*.13,0.,(hash1(cell+9.)-.5)*.13)*(1.-blur);
    gSnowN=normalize(mix(gSnowN,vWN+tilt*paved,gBare));
  }`;

/**
 * The snow itself. The attribute `groom` says how groomed it is, and `across` is the distance from the middle of the
 * run. `shade` is a picture of the whole mountain from above that says how much sun reaches each place.
 */
export function snowMaterial(shade: THREE.Texture, area: THREE.Vector4) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0,
    envMapIntensity: 1,
  });
  return patch(mat, {
    uniforms: {
      tSnow: { value: tex('snow.jpg') },
      tRough: { value: tex('snow_rough.jpg') },
      tCliff: { value: tex('cliff_col.jpg', { srgb: true }) },
      tCliffN: { value: tex('cliff_nrm.jpg') },
      tShade: { value: shade },
      /** left and top edge in metres, and one over the size */
      uArea: { value: area },
      tStreets: { value: streets() },
      /** the corner of the streets' picture in the world, and one over its size */
      uStreets: {
        value: new THREE.Vector4(
          MAPPED.left,
          -(LENGTH + MAPPED.from),
          1 / (MAPPED.right - MAPPED.left),
          -1 / (MAPPED.to - MAPPED.from),
        ),
      },
    },
    vertHead: `attribute float groom; varying float vGroom; varying float vAcross; attribute float across; varying vec3 vWN;`,
    vert: {
      '#include <begin_vertex>': `#include <begin_vertex>\n vGroom=groom; vAcross=across; vWN=normalize(mat3(modelMatrix)*normal);`,
    },
    fragHead: /* glsl */ `
      uniform sampler2D tSnow,tRough,tCliff,tCliffN,tShade,tStreets; uniform vec4 uArea,uStreets; varying float vGroom; varying float vAcross; varying vec3 vWN;
      uniform vec3 uBody, uSkis[2], uSkiAlong[2];
      // how much light from the sky reaches the snow next to the skier
      float contact(vec3 p){
        vec3 d=uBody-p; float l2=dot(d,d); if(l2>16.) return 1.;
        float open=1.-.55*clamp(d.y/sqrt(l2),0.,1.)*min(1.,.16/l2*2.2);
        for(int i=0;i<2;i++){ vec3 q=p-uSkis[i]; q-=uSkiAlong[i]*clamp(dot(q,uSkiAlong[i]),-.82,.82); float away=max(length(q.xz)-.04,0.), up=max(-q.y,0.); 
          float buried=smoothstep(.01,.04,q.y); // the end of a loose ski can be under the snow
          open*=1.-.62*(1.-buried)*exp(-away*away/(.0035+up*up*.8))*exp(-up*7.); }
        return open; }
      vec3 gSnowN; float gRock=0.; float gBare=0.; float gCav=1.; float gDist;`,
    sun: `mix(1., texture2D(tShade,(vec2(vWPos.x,-vWPos.z)-uArea.xy)*uArea.zw).r, smoothstep(${(SHADOW_FAR * 0.6).toFixed(1)}, ${SHADOW_FAR.toFixed(1)}, gDist)) * cloudShade(vWPos)`,
    frag: {
      '#include <map_fragment>': /* glsl */ `
        gDist=distance(vWPos,cameraPosition);
        vec2 p=vWPos.xz; float groom=vGroom;
        vec2 inTown=(p-uStreets.xy)*uStreets.zw; vec4 way_=texture2D(tStreets,inTown);
        way_*=step(0.,inTown.x)*step(inTown.x,1.)*step(0.,inTown.y)*step(inTown.y,1.);
        groom*=1.-way_.b*.9;
        vec3 a=texture2D(tSnow,p*.42).xyz, b=texture2D(tRough,p*.13+.3).xyz, c=texture2D(tSnow,p.yx*.031).xyz;
        vec2 fine=(a.xy-.5)*2., mid=(b.xy-.5)*2., wide=(c.xy-.5)*2.;
        float nearF=1.-smoothstep(12.,70.,gDist);
        vec2 bump=mix(fine*.34*nearF+mid*.5+wide*.42, fine*.16*nearF+mid*.10+wide*.20, groom);
        // corduroy left by the groomer, with the seams between its passes
        float u=vAcross/.13, w=fwidth(u);
        float cord=sin(u*6.2831)*(1.-smoothstep(.18,.55,w))*groom;
        float seam=abs(fract(vAcross/5.2+.5)-.5)*5.2; seam=exp(-seam*seam*90.)*groom;
        bump.x+=cord*.30*(.6+.4*b.z)+seam*.25*sign(fract(vAcross/5.2+.5)-.5);
        gCav=mix(.86+.14*a.z,1.,.5)*(.9+.1*b.z)-seam*.05;
        gSnowN=normalize(vWN+vec3(bump.x,0.,bump.y));
        vec3 snow=vec3(.90,.925,.95)*gCav;
        // steep faces shed their snow
        float steep=1.-vWN.y;
        gRock=smoothstep(.36,.47,steep+(b.z-.5)*.22+(vnoise(p*.35)-.5)*.12)*(1.-groom);
        if(gRock>.001){
          vec2 q=abs(vWN.x)>abs(vWN.z)?vWPos.zy:vWPos.xy;
          vec3 rk=texture2D(tCliff,q*.16).rgb*.8; vec3 rn=texture2D(tCliffN,q*.16).xyz*2.-1.;
          snow=mix(snow,rk,gRock); gSnowN=normalize(mix(gSnowN,normalize(vWN+vec3(rn.x,rn.y,rn.x)*.7),gRock));
        }
        ${PAVING}
        diffuseColor.rgb=snow;`,
      '#include <aomap_fragment>':
        '{ float open=contact(vWPos); reflectedLight.indirectDiffuse*=open; reflectedLight.indirectSpecular*=open; }',
      '#include <roughnessmap_fragment>': `float roughnessFactor=mix(mix(.72,.95,gRock),.62,gBare);`,
      '#include <normal_fragment_maps>': `normal=normalize((viewMatrix*vec4(gSnowN,0.)).xyz);`,
      '#include <emissivemap_fragment>': /* glsl */ `
        { // ice crystals: each cell holds a tiny mirror with its own tilt
          vec3 V=normalize(cameraPosition-vWPos), H=normalize(V+uSun);
          float lit=smoothstep(.0,.25,dot(gSnowN,uSun))*(1.-gRock)*(1.-gBare);
          for(int i=0;i<2;i++){
            float sc=i==0?70.:34.; float dd=i==0?11.:38.;
            vec2 cell=floor(vWPos.xz*sc); vec3 r=hash3(cell+float(i)*71.);
            vec3 m=normalize(gSnowN+(r-.5)*1.5);
            vec2 f=fract(vWPos.xz*sc)-.5;
            float g=smoothstep(.9965,.9995,dot(m,H))*smoothstep(.42,.12,length(f))*(1.-smoothstep(dd*.45,dd,gDist));
            totalEmissiveRadiance+=uSunCol*g*lit*(i==0?1.5:1.1);
          }
          // light that sinks in and comes back out
          totalEmissiveRadiance+=vec3(.55,.75,1.)*uSunCol*.012*(1.-gRock)*(1.-gBare)*(1.-smoothstep(0.,.5,dot(gSnowN,uSun)));
        }`,
    },
  });
}
