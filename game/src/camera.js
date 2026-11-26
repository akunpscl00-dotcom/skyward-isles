// Two ways to watch the Kestrel: a chase camera that trails the tail on a soft spring and never
// rolls with the wings more than halfway, and a cockpit seat that looks over the cowling.
import { CAMERA } from './config.js';

const THREE = globalThis.THREE;

export const VIEW_CHASE = 'chase';
export const VIEW_COCKPIT = 'cockpit';

export class FlightCamera {
  constructor(aspect) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, aspect, 0.3, 21000);
    this.view = VIEW_CHASE;
    this.smoothedUp = new THREE.Vector3(0, 1, 0);
    this.target = new THREE.Vector3();
    this.lookPoint = new THREE.Vector3();
    this.initialised = false;
  }

  toggle() {
    this.view = this.view === VIEW_CHASE ? VIEW_COCKPIT : VIEW_CHASE;
    this.camera.fov = this.view === VIEW_CHASE ? CAMERA.fov : CAMERA.cockpitFov;
    this.camera.updateProjectionMatrix();
    this.initialised = false;
  }

  setView(view) {
    if (view !== this.view) this.toggle();
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Follow the flight model. `snap` jumps straight to the resting position (for a new sortie or a screenshot). */
  update(dt, flight, snap = false) {
    if (this.view === VIEW_COCKPIT) return this.updateCockpit(flight);
    const along = flight.speed > 3 ? flight.velocity.clone().normalize().lerp(flight.forward, 0.6).normalize() : flight.forward.clone();
    const desired = flight.position.clone()
      .addScaledVector(along, -CAMERA.chaseDistance)
      .addScaledVector(this.smoothedUp, CAMERA.chaseHeight);
    const blend = snap || !this.initialised ? 1 : 1 - Math.exp(-CAMERA.stiffness * dt);
    const halfwayUp = flight.up.clone().lerp(new THREE.Vector3(0, 1, 0), 0.55).normalize();
    this.smoothedUp.lerp(halfwayUp, blend).normalize();
    this.target.lerp(desired, blend);
    if (blend === 1) this.target.copy(desired);
    this.initialised = true;
    this.camera.position.copy(this.target);
    this.lookPoint.copy(flight.position).addScaledVector(flight.forward, 14).addScaledVector(flight.up, 1.2);
    this.camera.up.copy(this.smoothedUp);
    this.camera.lookAt(this.lookPoint);
  }

  updateCockpit(flight) {
    this.camera.position.copy(flight.position).addScaledVector(flight.up, 0.95).addScaledVector(flight.forward, -1.0);
    this.camera.quaternion.copy(flight.quaternion);
    this.camera.rotateX(-0.06);
    this.initialised = true;
  }
}
