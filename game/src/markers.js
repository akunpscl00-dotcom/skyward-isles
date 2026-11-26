// What a mission puts in the sky and on the ground: gold rings to thread, light-column beacons to
// drop supplies on, and the falling crates themselves.

const THREE = globalThis.THREE;

const RING_GOLD = 0xffc23d;
const RING_DONE = 0x6fd36a;
const RING_LATER = 0xd8e6f0;

/** A ring the plane must fly through: a torus facing along `normal`. */
export function buildRing(radius) {
  const group = new THREE.Group();
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 1.6, 8, 40),
    new THREE.MeshLambertMaterial({ color: RING_LATER, emissive: 0x332200 }),
  );
  group.add(torus);
  for (let spoke = 0; spoke < 8; spoke += 1) {
    const angle = (spoke / 8) * Math.PI * 2;
    const tab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 1.2), new THREE.MeshBasicMaterial({ color: 0xfff4d0 }));
    tab.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
    tab.rotation.z = angle + Math.PI / 2;
    group.add(tab);
  }
  group.userData.torus = torus;
  return group;
}

/** Colour a ring by its state: the next one glows gold, passed ones turn green, later ones stay pale. */
export function paintRing(ring, state, time) {
  const material = ring.userData.torus.material;
  if (state === 'next') {
    material.color.setHex(RING_GOLD);
    material.emissive.setHex(0x664400).multiplyScalar(0.6 + 0.4 * Math.sin(time * 5));
    ring.scale.setScalar(1 + 0.04 * Math.sin(time * 5));
  } else {
    material.color.setHex(state === 'done' ? RING_DONE : RING_LATER);
    material.emissive.setHex(state === 'done' ? 0x0c3a10 : 0x1a1a22);
    ring.scale.setScalar(1);
  }
}

/** A drop zone: a glowing column of light over a target circle on the ground. */
export function buildBeacon(radius) {
  const group = new THREE.Group();
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.35, radius * 0.35, 420, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x7ef0ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false }),
  );
  column.position.y = 210;
  const disc = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.8, radius, 40),
    new THREE.MeshBasicMaterial({ color: 0x7ef0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 1.5;
  const bull = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.25, 24),
    new THREE.MeshBasicMaterial({ color: 0xff7a3a, side: THREE.DoubleSide }),
  );
  bull.rotation.x = -Math.PI / 2;
  bull.position.y = 1.6;
  group.add(column, disc, bull);
  group.userData.column = column;
  return group;
}

/** A supply crate with a small orange parachute. */
export function buildCrate() {
  const group = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshLambertMaterial({ color: 0x9a6a3a }));
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xff7a2a, side: THREE.DoubleSide }),
  );
  canopy.position.y = 6;
  canopy.visible = false;
  group.add(box, canopy);
  group.userData.canopy = canopy;
  return group;
}
