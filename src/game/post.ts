import * as THREE from 'three';
import { BlendFunction, BloomEffect, Effect, EffectAttribute, EffectComposer, EffectPass, RenderPass, FXAAEffect } from 'postprocessing';

class Blur extends Effect {
  constructor() {
    super('SpeedBlur', /* glsl */ `uniform float amt; uniform vec2 centre;
      void mainImage(const in vec4 c,const in vec2 uv,out vec4 o){ vec2 d=uv-centre; float r=smoothstep(.16,.85,length(d*vec2(aspect,1.)*.8)); float k=amt*r; if(k<.0005){o=c;return;}
        float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); vec3 s=vec3(0.); for(int i=0;i<9;i++){ float t=(float(i)+j)/9.-.5; s+=min(texture2D(inputBuffer,uv-d*t*k).rgb,vec3(9.)); } o=vec4(s/9.,c.a); }`,
      { attributes: EffectAttribute.CONVOLUTION, uniforms: new Map<string, THREE.Uniform>([['amt', new THREE.Uniform(0)], ['centre', new THREE.Uniform(new THREE.Vector2(0.5, 0.52))]]) });
  }
}
class Grade extends Effect {
  constructor() {
    super('Grade', /* glsl */ `uniform float exposure,vig,sat; uniform vec3 warm;
      vec3 film(vec3 x){ return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.); }
      void mainImage(const in vec4 c,const in vec2 uv,out vec4 o){ vec3 x=max(c.rgb,0.)*exposure*.92; vec2 d=(uv-.5)*vec2(min(aspect,1.8)/1.6,1.); x*=1.-vig*smoothstep(.3,1.05,length(d));
        float l=dot(x,vec3(.2126,.7152,.0722)); vec3 a=film(x), b=x/max(l,1e-4)*film(vec3(l)); vec3 y=mix(a,clamp(b,0.,1.),.35);           // half per-channel, half hue-true
        float m=dot(y,vec3(.2126,.7152,.0722)); y=mix(vec3(m),y,sat); y*=mix(vec3(.985,.995,1.02),warm,smoothstep(.1,.85,m));
        o=vec4(clamp(y,0.,1.),1.); }`,
      { blendFunction: BlendFunction.NORMAL, uniforms: new Map<string, THREE.Uniform>([['exposure', new THREE.Uniform(0.4)], ['vig', new THREE.Uniform(0.34)], ['sat', new THREE.Uniform(1.14)], ['warm', new THREE.Uniform(new THREE.Color(1.015, 1.0, 0.985))]]) });
  }
}
export class Post {
  composer: EffectComposer; private blur = new Blur(); private grade = new Grade(); bloom: BloomEffect; private rp: RenderPass;
  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) {
    this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    this.rp = new RenderPass(scene, cam); this.composer.addPass(this.rp);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 4.2, luminanceSmoothing: 1.6, intensity: 0.75, radius: 0.72 });
    this.composer.addPass(new EffectPass(cam, this.blur)); this.composer.addPass(new EffectPass(cam, this.bloom, this.grade)); this.composer.addPass(new EffectPass(cam, new FXAAEffect()));
  }
  set(o: { blur: number; exposure: number }) { this.blur.uniforms.get('amt')!.value = o.blur; this.grade.uniforms.get('exposure')!.value = o.exposure; }
}
