import {
  BloomEffect,
  Effect,
  EffectAttribute,
  EffectComposer,
  EffectPass,
  FXAAEffect,
  RenderPass,
} from 'postprocessing';
import * as THREE from 'three';

/** Smears the edges of the picture away from the middle, for speed. */
class SpeedBlur extends Effect {
  readonly amount: THREE.Uniform<number>;

  constructor() {
    const amount = new THREE.Uniform(0);
    super(
      'SpeedBlur',
      /* glsl */ `
      uniform float amount;
      uniform vec2 centre;
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o) {
        vec2 d = uv - centre;
        float k = amount * smoothstep(.16, .85, length(d * vec2(aspect, 1.) * .8));
        if (k < .0005) { o = c; return; }
        // a random start per pixel hides the steps between the samples
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 s = vec3(0.);
        for (int i = 0; i < 9; i++) {
          float t = (float(i) + j) / 9. - .5;
          s += min(texture2D(inputBuffer, uv - d * t * k).rgb, vec3(9.));
        }
        o = vec4(s / 9., c.a);
      }`,
      {
        attributes: EffectAttribute.CONVOLUTION,
        uniforms: new Map<string, THREE.Uniform>([
          ['amount', amount],
          ['centre', new THREE.Uniform(new THREE.Vector2(0.5, 0.52))],
        ]),
      },
    );
    this.amount = amount;
  }
}

/** Turns light into a picture: exposure, a film-like curve, darker corners, and slightly warm highlights. */
class Grade extends Effect {
  readonly exposure: THREE.Uniform<number>;

  constructor() {
    const exposure = new THREE.Uniform(0.4);
    super(
      'Grade',
      /* glsl */ `
      uniform float exposure, vignette, saturation;
      uniform vec3 warm;
      const vec3 LUMA = vec3(.2126, .7152, .0722);
      vec3 film(vec3 x) { return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o) {
        vec3 x = max(c.rgb, 0.) * exposure * .92;
        vec2 d = (uv - .5) * vec2(min(aspect, 1.8) / 1.6, 1.);
        x *= 1. - vignette * smoothstep(.3, 1.05, length(d));
        // partly per channel, which is softer, and partly by brightness, which keeps the hue
        float l = dot(x, LUMA);
        vec3 a = film(x), b = x / max(l, 1e-4) * film(vec3(l));
        vec3 y = mix(a, clamp(b, 0., 1.), .35);
        float m = dot(y, LUMA);
        y = mix(vec3(m), y, saturation);
        y *= mix(vec3(.985, .995, 1.02), warm, smoothstep(.1, .85, m));
        o = vec4(clamp(y, 0., 1.), 1.);
      }`,
      {
        uniforms: new Map<string, THREE.Uniform>([
          ['exposure', exposure],
          ['vignette', new THREE.Uniform(0.34)],
          ['saturation', new THREE.Uniform(1.14)],
          ['warm', new THREE.Uniform(new THREE.Color(1.015, 1.0, 0.985))],
        ]),
      },
    );
    this.exposure = exposure;
  }
}

/** What happens to the picture after the mountain is drawn. */
export class Post {
  readonly composer: EffectComposer;
  private blur = new SpeedBlur();
  private grade = new Grade();

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 4.2, // only the sun and its glitter
      luminanceSmoothing: 1.6,
      intensity: 0.75,
      radius: 0.72,
    });
    this.composer.addPass(new RenderPass(scene, cam));
    this.composer.addPass(new EffectPass(cam, this.blur));
    this.composer.addPass(new EffectPass(cam, bloom, this.grade));
    this.composer.addPass(new EffectPass(cam, new FXAAEffect()));
  }

  set({ blur, exposure }: { blur: number; exposure: number }) {
    this.blur.amount.value = blur;
    this.grade.exposure.value = exposure;
  }
}
