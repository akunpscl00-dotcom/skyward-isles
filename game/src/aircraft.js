// The Kestrel K-2: a two-seat high-wing island hopper built from simple solids, with a spinning
// propeller, control surfaces that move with the stick, wheels and navigation lights.
// Local axes match a camera's: forward is -z, up is +y, the right wing is +x.

const THREE = globalThis.THREE;

const CREAM = 0xf1e9d6;
const RED = 0xc9362c;
const NAVY = 0x23324a;
const METAL = 0x8d949c;

function part(geometry, colour, options = {}) {
  const material = new THREE.MeshPhongMaterial({ color: colour, shininess: 40, flatShading: options.flat ?? false, ...options.material });
  return new THREE.Mesh(geometry, material);
}

/** A control surface hinged along its leading edge, so rotating its group swings the trailing edge. */
function hinged(width, depth, thickness, colour) {
  const hinge = new THREE.Group();
  const flap = part(new THREE.BoxGeometry(width, thickness, depth), colour);
  flap.position.z = depth / 2;
  hinge.add(flap);
  return hinge;
}

function buildFuselage(plane) {
  const body = part(new THREE.CylinderGeometry(0.62, 0.34, 7.6, 12), CREAM);
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.4;
  const cowl = part(new THREE.CylinderGeometry(0.66, 0.64, 1.3, 12), RED);
  cowl.rotation.x = Math.PI / 2;
  cowl.position.z = -3.7;
  const stripe = part(new THREE.CylinderGeometry(0.635, 0.6, 0.35, 12), RED);
  stripe.rotation.x = Math.PI / 2;
  stripe.position.z = -1.2;
  const canopy = part(new THREE.SphereGeometry(0.62, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x6fa7d6, {
    material: { transparent: true, opacity: 0.72, shininess: 120, specular: 0xffffff },
  });
  canopy.scale.set(0.95, 0.85, 2.1);
  canopy.position.set(0, 0.38, -1.4);
  plane.add(body, cowl, stripe, canopy);
}

function buildPropeller(plane) {
  const spinner = part(new THREE.ConeGeometry(0.34, 0.8, 12), CREAM);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -4.7;
  const propeller = new THREE.Group();
  for (const angle of [0, Math.PI]) {
    const blade = part(new THREE.BoxGeometry(0.2, 1.25, 0.06), 0x2b2b2b);
    blade.position.y = 0.66;
    const arm = new THREE.Group();
    arm.rotation.z = angle;
    arm.add(blade);
    propeller.add(arm);
  }
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.35, 24),
    new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
  );
  propeller.add(disc);
  propeller.position.z = -4.45;
  plane.add(spinner, propeller);
  return propeller;
}

function buildWings(plane) {
  const surfaces = {};
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    const panel = part(new THREE.BoxGeometry(5.6, 0.22, 1.7), CREAM);
    panel.position.x = side * 2.8;
    const tip = part(new THREE.BoxGeometry(0.9, 0.24, 1.72), RED);
    tip.position.x = side * 5.25;
    const aileron = hinged(2.2, 0.45, 0.14, CREAM);
    aileron.position.set(side * 3.9, 0, 0.85);
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff3030 : 0x30ff60 }));
    light.position.set(side * 5.72, 0, -0.2);
    wing.add(panel, tip, aileron, light);
    wing.rotation.z = side * 0.045;
    wing.position.set(0, 0.62, -0.9);
    plane.add(wing);
    surfaces[side < 0 ? 'aileronLeft' : 'aileronRight'] = aileron;
    const strut = part(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 5), METAL);
    strut.position.set(side * 1.45, -0.05, -0.8);
    strut.rotation.z = side * 1.08;
    plane.add(strut);
  }
  return surfaces;
}

function buildTail(plane) {
  const stabiliser = part(new THREE.BoxGeometry(3.8, 0.12, 0.9), CREAM);
  stabiliser.position.set(0, 0.15, 3.6);
  const elevator = hinged(3.8, 0.45, 0.1, RED);
  elevator.position.set(0, 0.15, 4.05);
  const fin = part(new THREE.BoxGeometry(0.12, 1.5, 1.1), CREAM);
  fin.position.set(0, 0.9, 3.7);
  fin.rotation.x = -0.25;
  const rudder = new THREE.Group();
  const rudderFlap = part(new THREE.BoxGeometry(0.1, 1.5, 0.5), RED);
  rudderFlap.position.z = 0.25;
  rudder.add(rudderFlap);
  rudder.position.set(0, 0.95, 4.25);
  const tailLight = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  tailLight.position.set(0, 1.7, 4.45);
  plane.add(stabiliser, elevator, fin, rudder, tailLight);
  return { elevator, rudder };
}

function buildGear(plane) {
  const tyre = new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12);
  for (const side of [-1, 1]) {
    const leg = part(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 5), METAL);
    leg.position.set(side * 0.8, -0.85, -1.6);
    leg.rotation.z = side * -0.45;
    const wheel = part(tyre, 0x1c1c1c);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 1.08, -1.2, -1.6);
    plane.add(leg, wheel);
  }
  const tailWheel = part(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8), 0x1c1c1c);
  tailWheel.rotation.z = Math.PI / 2;
  tailWheel.position.set(0, -0.35, 4.0);
  plane.add(tailWheel);
}

/** Builds the aircraft and returns its root object and an `animate` to drive its moving parts. */
export function buildAircraft() {
  const plane = new THREE.Group();
  buildFuselage(plane);
  const propeller = buildPropeller(plane);
  const wings = buildWings(plane);
  const tail = buildTail(plane);
  buildGear(plane);
  const markings = part(new THREE.BoxGeometry(0.02, 0.5, 1.6), NAVY);
  markings.position.set(0.6, 0.05, 1.4);
  const markingsLeft = markings.clone();
  markingsLeft.position.x = -0.6;
  plane.add(markings, markingsLeft);

  /** Spin the propeller with the throttle and swing the surfaces with the stick. */
  function animate(dt, controls, throttle) {
    propeller.rotation.z += dt * (12 + throttle * 70);
    wings.aileronLeft.rotation.x = -controls.roll * 0.4;
    wings.aileronRight.rotation.x = controls.roll * 0.4;
    tail.elevator.rotation.x = -controls.pitch * 0.45;
    tail.rudder.rotation.y = -controls.yaw * 0.5;
  }

  return { object: plane, animate };
}
