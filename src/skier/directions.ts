import * as THREE from 'three';

/** Which way skis point on a slope: `yaw` 0 is straight downhill, positive to the right. */
export function headingOn(normal: THREE.Vector3, yaw: number) {
  const forward = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
  return forward.addScaledVector(normal, -forward.dot(normal)).normalize();
}

/** Turns someone to look along `forward` with their head towards `up`. */
export function facing(forward: THREE.Vector3, up: THREE.Vector3) {
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(right, up, forward.clone().negate()),
  );
}
