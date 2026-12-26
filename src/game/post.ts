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

/** Smears the edges of the picture away from the middle, for speed, and can sharpen what isn't smeared. */
class Focus extends Effect {
  readonly blur: THREE.Uniform<number>;
  readonly sharpness: THREE.Uniform<number>;

  constructor() {
    const blur = new THREE.Uniform(0);
    const sharpness = new THREE.Uniform(0);
    super(
      'Focus',
      /* glsl */ `
      uniform float blur, sharpness;
      uniform vec2 centre;
      // bright light squeezed into 0 to 1, and back
      vec3 squeeze(vec3 x) { x = max(x, 0.); return x / (1. + x); }
      vec3 around(vec2 at) { return squeeze(texture2D(inputBuffer, at).rgb); }
      vec3 sharpen(vec3 c, vec2 uv, float strength) {
        vec3 m = squeeze(c);
        vec3 l = around(uv - vec2(texelSize.x, 0.)), r = around(uv + vec2(texelSize.x, 0.));
        vec3 d = around(uv - vec2(0., texelSize.y)), u = around(uv + vec2(0., texelSize.y));
        // never brighter or darker than its surroundings, so edges get no halo
        vec3 low = min(m, min(min(l, r), min(d, u))), high = max(m, max(max(l, r), max(d, u)));
        vec3 s = clamp(m + (m - (l + r + d + u) * .25) * strength, low, high);
        return s / max(1. - s, 1e-3);
      }
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o) {
        vec2 d = uv - centre;
        float k = blur * smoothstep(.16, .85, length(d * vec2(aspect, 1.) * .8));
        if (k < .0005) {
          o = vec4(sharpness > 0. ? sharpen(c.rgb, uv, sharpness * 2.) : c.rgb, c.a);
          return;
        }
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
          ['blur', blur],
          ['sharpness', sharpness],
          ['centre', new THREE.Uniform(new THREE.Vector2(0.5, 0.52))],
        ]),
      },
    );
    this.blur = blur;
    this.sharpness = sharpness;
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
  private focus = new Focus();
  private grade = new Grade();

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 2 });
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 4.2, // only the sun and its glitter
      luminanceSmoothing: 1.6,
      intensity: 0.75,
      radius: 0.72,
    });
    // One broken pixel (not a number, or endless) would be smeared into a black block over half the screen.
    const { luminanceMaterial } = bloom;
    const read = 'texture2D(inputBuffer,vUv)';
    if (!luminanceMaterial.fragmentShader.includes(read)) {
      throw new Error('the glow reads the picture in another way now');
    }
    const safe = `any(greaterThan(abs(${read}),vec4(6e4)))||any(isnan(${read}))?vec4(0.):${read}`;
    luminanceMaterial.fragmentShader = luminanceMaterial.fragmentShader.replace(read, `(${safe})`);
    this.composer.addPass(new RenderPass(scene, cam));
    // together in one pass, because every pass has to go through all pixels again
    this.composer.addPass(new EffectPass(cam, this.focus, bloom, this.grade));
    this.composer.addPass(new EffectPass(cam, new FXAAEffect()));
  }

  set({ blur, exposure, sharpness }: { blur: number; exposure: number; sharpness: number }) {
    this.focus.blur.value = blur;
    this.focus.sharpness.value = sharpness;
    this.grade.exposure.value = exposure;
  }
}
