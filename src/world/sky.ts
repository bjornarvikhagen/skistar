import * as THREE from 'three';

/** Uniforms every sky shader needs: the shared ones, plus two photos to mix and where the sun's disc is. */
export type SkyUniforms = Record<string, THREE.IUniform>;

/**
 * Shader function: the colour of the sky in a direction. Each photo covers the upper half of a sphere. One turns into the
 * other during the day, `uTint` makes it dark at night, and clouds cover it.
 */
export const SKY_AT = /* glsl */ `
uniform sampler2D tSkyA, tSkyB; uniform vec2 uTurns; uniform float uBlend, uCloud; uniform vec3 uTint, uGrey;
vec3 photoAt(sampler2D t, float turn, vec3 d){ float u=atan(d.x,-d.z)/6.28318530718+turn; float v=1.-acos(clamp(d.y,0.,1.))/1.57079632679;
  return pow(textureLod(t,vec2(fract(u),clamp(v,.002,.998)),0.).rgb,vec3(2.4))*6.; }
vec3 skyAt(vec3 d){ vec3 c=photoAt(tSkyA,uTurns.x,d); if(uBlend>.002) c=mix(c,photoAt(tSkyB,uTurns.y,d),uBlend);
  return mix(c*uTint, uGrey*(1.12-.3*d.y), uCloud); }`;

/** Stars, the moon and northern lights, for directions above the horizon. */
const NIGHT_SKY = /* glsl */ `
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
vec3 stars(vec3 d){
  vec2 p=vec2(atan(d.x,-d.z)*60.*max(.2,sqrt(max(0.,1.-d.y*d.y))), d.y*70.); vec2 c=floor(p), f=fract(p)-.5; float h=h2(c);
  vec2 at=(vec2(h2(c+7.),h2(c+13.))-.5)*.7; float size=.035+.07*pow(h2(c+3.),8.);
  float twinkle=.75+.25*sin(uTime*(2.+h*5.)+h*90.);
  vec3 tone=mix(vec3(.75,.85,1.),vec3(1.,.86,.7),h2(c+21.));
  return tone*step(.62,h)*smoothstep(size,size*.25,length(f-at))*twinkle*(.25+2.2*pow(h2(c+5.),6.)); }
vec3 aurora(vec3 d){
  // curtains hanging over the far side of the fjord; every step up the ray is one layer of light
  vec3 sum=vec3(0.); float t=uTime*.035;
  for(int i=0;i<14;i++){ float k=float(i)/14.; float y=.55+k*1.3; vec2 p=d.xz/(d.y+.12)*y;
    float bend=n2(p*.55+vec2(t,3.))*2.6+n2(p*1.7-vec2(t*1.6,0.))*.8;
    float curtain=pow(max(0.,1.-abs(fract(p.y*.17+bend*.33)-.5)*5.),3.)*(.35+.65*n2(vec2(p.x*3.1+bend*5.,t*7.)));
    sum+=mix(vec3(.12,1.,.48),vec3(.5,.2,.95),smoothstep(.15,.95,k))*curtain*pow(1.-k,1.35); }
  return sum*.05*smoothstep(.03,.2,d.y)*(.55+.45*sin(uTime*.05)); }`;

/** The sky itself, far behind everything. */
export function makeDome(uniforms: SkyUniforms) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), domeMaterial(uniforms));
  dome.frustumCulled = false;
  dome.renderOrder = 10; // after everything solid, so that only what is still empty gets filled in
  return dome;
}

/** The light that comes from all around: the sky as `uniforms` have it above, snow of the colour `ground` below. */
export function makeSkyLight(renderer: THREE.WebGLRenderer, uniforms: SkyUniforms, ground: THREE.Color) {
  const material = domeMaterial(uniforms, ground);
  const shape = new THREE.SphereGeometry(1000, 48, 32);
  const scene = new THREE.Scene().add(new THREE.Mesh(shape, material));
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.01, 1, 2000);
  generator.dispose();
  material.dispose();
  shape.dispose();
  return target;
}

/**
 * Mixes several lights from all around into one, which is much cheaper than making a new one. Such a light is a cube with
 * smaller and blurrier copies of itself for rougher things, and all of those are mixed.
 */
export class LightMixer {
  private shares: number[];
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uniforms: SkyUniforms;

  constructor(
    private renderer: THREE.WebGLRenderer,
    lights: THREE.WebGLRenderTarget[],
    /** one more of the same kind, to write over */
    private target: THREE.WebGLRenderTarget,
  ) {
    this.shares = lights.map(() => -1);
    this.uniforms = { share: { value: this.shares }, face: { value: 0 }, level: { value: 0 } };
    lights.forEach((light, i) => {
      this.uniforms[`t${i}`] = { value: light.texture };
    });
    const names = lights.map((_, i) => `t${i}`);
    const add = names.map((name, i) => `if(share[${i}]>0.) c+=share[${i}]*textureLod(${name},d,level).rgb;`);
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        depthTest: false,
        depthWrite: false,
        vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=vec4(position.xy,0.,1.); }',
        fragmentShader: /* glsl */ `uniform samplerCube ${names.join(',')}; uniform float share[${lights.length}],level; uniform int face; varying vec2 vP;
          void main(){ vec2 p=vP; vec3 d=face==0?vec3(1.,-p.y,-p.x):face==1?vec3(-1.,-p.y,p.x):face==2?vec3(p.x,1.,p.y):face==3?vec3(p.x,-1.,-p.y):face==4?vec3(p.x,-p.y,1.):vec3(-p.x,-p.y,-1.);
            vec3 c=vec3(0.); ${add.join(' ')} gl_FragColor=vec4(c,1.); }`,
      }),
    );
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  get texture() {
    return this.target.texture;
  }

  /** Only does something when the shares have changed enough to see. */
  mix(shares: number[]) {
    if (shares.every((share, i) => Math.abs(share - this.shares[i]) < 0.006)) {
      return;
    }
    shares.forEach((share, i) => {
      this.shares[i] = share;
    });
    const { renderer, target, uniforms, scene, camera } = this;
    const before = renderer.getRenderTarget();
    const { width } = target;
    for (let level = 0; level < target.texture.mipmaps!.length; level++) {
      uniforms.level.value = level;
      target.viewport.set(0, 0, width >> level, width >> level);
      for (let face = 0; face < 6; face++) {
        uniforms.face.value = face;
        renderer.setRenderTarget(target, face, level);
        renderer.render(scene, camera);
      }
    }
    target.viewport.set(0, 0, width, width);
    renderer.setRenderTarget(before);
  }
}

/** With `ground` it draws the version for `makeSkyLight`: no sun disc, and that colour below the horizon. */
function domeMaterial(uniforms: SkyUniforms, ground?: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uGround: { value: ground ?? new THREE.Color(0) },
      uEnv: { value: ground ? 1 : 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; gl_Position.z=.99995*p.w; }`,
    fragmentShader: /* glsl */ `${SKY_AT} uniform vec3 uFog,uFogSun,uSun,uSunCol,uDisc,uGround; uniform float uEnv,uTime,uNight,uMoon; varying vec3 vD; ${NIGHT_SKY}
    void main(){ vec3 d=normalize(vD); vec3 c=skyAt(d);
      float s=max(dot(d,uDisc),0.), open=1.-uCloud;
      if(uEnv<.5){
        if(uNight>.01&&d.y>0.){ float dark=uNight*open; c+=(stars(d)*smoothstep(.0,.25,d.y)+aurora(d))*dark; }
        if(uMoon>.5){ // the moon with its seas, and a ring of light
          vec3 side=normalize(cross(vec3(0.,1.,0.),uDisc)); vec2 m=vec2(dot(d,side),dot(d,cross(uDisc,side)))/.021; float r=length(m);
          float face=smoothstep(1.,.93,r)*step(0.,dot(d,uDisc));
          c=mix(c,vec3(1.,.97,.9)*(1.25-.55*smoothstep(.35,.7,n2(m*1.6+4.))-.2*n2(m*5.)),face*open*uNight);
          c+=vec3(.45,.6,1.)*(pow(s,900.)*.35+pow(s,60.)*.05)*open*uNight;
        } else c+=uSunCol*(smoothstep(.99993,.99997,s)*14.+pow(s,1400.)*.7+pow(s,90.)*.07)*open*open;
        c=mix(mix(uFog,uFogSun,pow(max(dot(d,uSun),0.),6.)),c,smoothstep(-.01,mix(.10,.5,uCloud),d.y));
      } else c=mix(uGround,min(c,vec3(4.)),smoothstep(-.03,.03,d.y));
      gl_FragColor=vec4(c,1.); }`,
  });
}
