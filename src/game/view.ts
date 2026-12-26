import * as THREE from 'three';
import { clamp } from '../math';
import type { Look } from '../world/looks';
import type { Ground } from '../world/mountain';
import { Post } from './post';
import { Resolution } from './resolution';

/** The sharp shadows cover a square around a point ahead of the camera. */
const SHADOW = { pixels: 3072, half: 48, ahead: 34, sunDistance: 200 };
/** Real pixels per CSS pixel. More than this costs a lot and is hard to see. */
const SHARPEST = 1.5;

/** Everything needed to draw: canvas, camera, sunlight with shadows, and the finishing effects. */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(60, 1, 0.12, 2600);
  readonly post: Post;
  /** Called with the height of the picture in real pixels. */
  onResize = (_pixelHeight: number) => {};
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private resolution = new Resolution(Math.min(devicePixelRatio, SHARPEST));

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.post = new Post(this.renderer, this.scene, this.cam);

    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW.pixels, SHADOW.pixels);
    sun.shadow.normalBias = 0.05;
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 2.2;
    const { half } = SHADOW;
    Object.assign(sun.shadow.camera, {
      left: -half,
      right: half,
      top: half,
      bottom: -half,
      near: 1,
      far: 420,
    });
    this.scene.add(sun, sun.target);
    addEventListener('resize', () => this.resize());
  }

  /** true when the screen is empty and has to be drawn again */
  wiped = true;

  get scale() {
    return this.resolution.scale;
  }
  set scale(value: number) {
    this.resolution.scale = value;
    this.resize();
  }

  /** seconds between frames, on a screen that refreshes every `refresh` seconds */
  frameTime(refresh: number) {
    return refresh * this.resolution.every;
  }

  /** Changing the size wipes the picture. Until the next `draw` there is nothing on the screen. */
  resize() {
    this.wiped = true;
    this.cam.aspect = innerWidth / innerHeight;
    this.cam.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.scale);
    this.post.composer.setSize(innerWidth, innerHeight);
    this.onResize(innerHeight * this.scale);
  }

  /** Changes the resolution to keep up with a screen that refreshes every `period` seconds. */
  adapt(seconds: number, period: number) {
    if (this.resolution.frame(seconds, period)) {
      this.resize();
    }
  }

  /** Call every frame, because the sun moves. */
  lightFrom(environment: THREE.Texture, look: Look) {
    this.scene.environment = environment;
    this.scene.environmentIntensity = look.env;
    const strength = Math.max(look.sun.r, look.sun.g, look.sun.b, 1e-4);
    this.sun.color.copy(look.sun).multiplyScalar(1 / strength);
    this.sun.intensity = strength;
  }

  /** Keeps the shadows just ahead of the camera, moving in whole shadow pixels so their edges don't crawl. */
  aimShadows(ground: Ground, toSun: THREE.Vector3) {
    const { cam, sun } = this;
    const forward = cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const centre = cam.position.clone().addScaledVector(forward, SHADOW.ahead);
    centre.y = ground(centre.x, -centre.z);
    const pixel = (SHADOW.half * 2) / SHADOW.pixels;
    const right = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
    const up = new THREE.Vector3().crossVectors(toSun, right);
    const x = centre.dot(right);
    const y = centre.dot(up);
    centre
      .addScaledVector(right, Math.round(x / pixel) * pixel - x)
      .addScaledVector(up, Math.round(y / pixel) * pixel - y);
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(toSun, SHADOW.sunDistance);
  }

  /**
   * Draws everything once, whether it can be seen or not. The graphics chip then has all shapes, pictures and shaders,
   * and nothing has to be fetched in the middle of the game when it first comes into view.
   */
  async warmUp() {
    const before: [THREE.Object3D, boolean, boolean][] = [];
    this.scene.traverse((o) => {
      before.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    // all shaders at the same time, for the kind of picture that `post` draws into; one by one they take far longer
    const { renderer, post } = this;
    renderer.setRenderTarget(post.composer.inputBuffer);
    const ready = renderer.compileAsync(this.scene, this.cam);
    renderer.setRenderTarget(null);
    await ready;
    this.draw(0, { blur: 0, exposure: 1 });
    for (const [o, visible, frustumCulled] of before) {
      Object.assign(o, { visible, frustumCulled });
    }
  }

  draw(dt: number, look: { blur: number; exposure: number }) {
    // the browser stretches the picture to fill the screen; sharpening makes up for some of that
    this.post.set({ ...look, sharpness: clamp(1 - this.scale / devicePixelRatio, 0, 0.5) });
    this.post.composer.render(dt);
    this.wiped = false;
  }
}
