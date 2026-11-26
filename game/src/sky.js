// The sky over the archipelago: a painted dome from deep blue to a warm horizon, the sun and its
// light, haze that swallows the far islands, and drifting clusters of low-poly cloud.
import { PALETTE, WORLD } from './config.js';
import { makeRandom } from './noise.js';

const THREE = globalThis.THREE;

export const SUN_DIRECTION = new THREE.Vector3(-0.45, 0.42, -0.78).normalize();

function buildDome() {
  const geometry = new THREE.SphereGeometry(16000, 32, 16);
  const position = geometry.attributes.position;
  const colours = new Float32Array(position.count * 3);
  const top = new THREE.Color(PALETTE.skyTop);
  const horizon = new THREE.Color(PALETTE.skyHorizon);
  const below = new THREE.Color(PALETTE.fog);
  const colour = new THREE.Color();
  const point = new THREE.Vector3();
  for (let index = 0; index < position.count; index += 1) {
    point.fromBufferAttribute(position, index).normalize();
    const up = point.y;
    if (up < 0) colour.copy(below);
    else colour.copy(horizon).lerp(top, Math.pow(up, 0.55));
    const glow = Math.max(0, point.dot(SUN_DIRECTION));
    colour.lerp(new THREE.Color(0xfff0c8), Math.pow(glow, 12) * 0.8);
    colour.toArray(colours, index * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const dome = new THREE.Mesh(geometry, material);
  dome.renderOrder = -1;
  return dome;
}

function buildSun() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255,255,240,1)');
  glow.addColorStop(0.18, 'rgba(255,244,200,0.95)');
  glow.addColorStop(0.45, 'rgba(255,214,150,0.25)');
  glow.addColorStop(1, 'rgba(255,200,140,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), fog: false, depthWrite: false, transparent: true }));
  sprite.scale.setScalar(2600);
  sprite.position.copy(SUN_DIRECTION).multiplyScalar(14000);
  return sprite;
}

/** Puffy cumulus: each cloud is a cluster of flat-shaded blobs, flattened underneath. */
function buildClouds() {
  const random = makeRandom(WORLD.seed * 53);
  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa6b4, flatShading: true, transparent: true, opacity: 0.93 });
  const blob = new THREE.IcosahedronGeometry(1, 1);
  for (let index = 0; index < 70; index += 1) {
    const cloud = new THREE.Group();
    const puffs = 4 + Math.floor(random() * 5);
    for (let puff = 0; puff < puffs; puff += 1) {
      const mesh = new THREE.Mesh(blob, material);
      const size = 40 + random() * 70;
      mesh.scale.set(size, size * 0.6, size);
      mesh.position.set((random() - 0.5) * 220, random() * 30, (random() - 0.5) * 140);
      cloud.add(mesh);
    }
    cloud.position.set((random() - 0.5) * WORLD.size * 1.3, 700 + random() * 900, (random() - 0.5) * WORLD.size * 1.3);
    cloud.rotation.y = random() * Math.PI;
    group.add(cloud);
  }
  return group;
}

/** Sky, sun, lights and fog, added to the scene. Returns the clouds so the game can drift them. */
export function buildSky(scene) {
  scene.fog = new THREE.Fog(PALETTE.fog, 1800, 9500);
  scene.background = new THREE.Color(PALETTE.fog);
  scene.add(buildDome());
  scene.add(buildSun());
  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a6b4a, 0.75));
  const sun = new THREE.DirectionalLight(0xfff0d6, 1.05);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(1000);
  scene.add(sun);
  const clouds = buildClouds();
  scene.add(clouds);
  return { clouds };
}

/** Clouds drift slowly with the wind and wrap round the edge of the map. */
export function driftClouds(clouds, dt) {
  const half = WORLD.size * 0.65;
  for (const cloud of clouds.children) {
    cloud.position.x += 4 * dt;
    if (cloud.position.x > half) cloud.position.x -= half * 2;
  }
}
