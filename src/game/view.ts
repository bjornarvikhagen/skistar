import * as THREE from 'three';
import type { Look } from '../world/looks';
import type { Ground } from '../world/track';
import { Post } from './post';

/** The sharp shadows cover a square around a point ahead of the camera. */
const SHADOW = { pixels: 4096, half: 62, ahead: 44, sunDistance: 200 };
const SLOWEST_FRAME = 0.0195;
const LOWEST_RESOLUTION = 0.75;

/** Everything needed to draw: canvas, camera, sunlight with shadows, and the finishing effects. */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(60, 1, 0.12, 2600);
  readonly post: Post;
  /** Called with the height of the picture in real pixels. */
  onResize = (_pixelHeight: number) => {};
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private resolution = Math.min(devicePixelRatio, 1.5);
  private frameTime = 0;
  private framesSinceChange = 0;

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

  get scale() {
    return this.resolution;
  }
  set scale(value: number) {
    this.resolution = value;
    this.resize();
  }

  resize() {
    this.cam.aspect = innerWidth / innerHeight;
    this.cam.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.resolution);
    this.post.composer.setSize(innerWidth, innerHeight);
    this.onResize(innerHeight * this.resolution);
  }

  /** Lowers the resolution when frames take too long, so slower machines stay smooth. */
  adapt(seconds: number) {
    if (seconds > 0.2) {
      return; // a pause, not a slow frame
    }
    this.frameTime = this.frameTime * 0.96 + seconds * 0.04;
    this.framesSinceChange++;
    if (
      this.framesSinceChange > 90 &&
      this.frameTime > SLOWEST_FRAME &&
      this.resolution > LOWEST_RESOLUTION
    ) {
      this.scale = Math.max(LOWEST_RESOLUTION, this.resolution * 0.86);
      this.framesSinceChange = 0;
    }
  }

  lightFrom(environment: THREE.Texture, look: Look) {
    this.scene.environment = environment;
    this.scene.environmentIntensity = look.env;
    const strength = Math.max(look.sun.r, look.sun.g, look.sun.b);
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

  draw(dt: number, look: { blur: number; exposure: number }) {
    this.post.set(look);
    this.post.composer.render(dt);
  }
}
