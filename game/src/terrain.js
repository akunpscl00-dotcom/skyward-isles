// The archipelago: island shapes, the height field the plane collides with, the runways cut into
// it, and the meshes that draw it (flat-shaded land, sea, trees, villages and a lighthouse).
import { WORLD, PALETTE } from './config.js';
import { fbm, makeRandom, smoothstep, clamp, lerp } from './noise.js';

const THREE = globalThis.THREE;

/** The islands, by name: centre, radius and how tall their high ground rises. */
export const ISLANDS = [
  { name: 'Harbor Isle', x: 0, z: 0, radius: 1350, peak: 170 },
  { name: 'Pinecrest', x: 2650, z: -1850, radius: 1150, peak: 390 },
  { name: 'Ember Peak', x: -2550, z: -2350, radius: 1300, peak: 860, crater: true },
  { name: 'Gull Rocks', x: -1900, z: 1950, radius: 640, peak: 95 },
  { name: 'Cinder Key', x: 2750, z: 2050, radius: 850, peak: 230 },
];

/** Runways: centre, compass heading of the landing direction, size and the elevation they sit at. */
export const RUNWAYS = [
  { id: 'HBR', name: 'Harbor Field', x: -120, z: 260, heading: 0.35, length: 900, width: 34, elevation: 14 },
  { id: 'PNC', name: 'Pinecrest Strip', x: 2330, z: -1520, heading: 1.92, length: 760, width: 34, elevation: 18 },
  { id: 'CDK', name: 'Cinder Key Strip', x: 2600, z: 2190, heading: 1.05, length: 800, width: 32, elevation: 12 },
];

/** Unit vector along a compass heading: 0 is north (-z), a quarter turn is east (+x). */
export function headingVector(heading) {
  return { x: Math.sin(heading), z: -Math.cos(heading) };
}

/** Where a point lies in a runway's frame: metres along its centre line and across it. */
export function runwayLocal(runway, x, z) {
  const dir = headingVector(runway.heading);
  const dx = x - runway.x;
  const dz = z - runway.z;
  return { along: dx * dir.x + dz * dir.z, across: dx * -dir.z + dz * dir.x };
}

/** The runway under a point, or null. `slack` widens the paved area by that many metres. */
export function runwayAt(x, z, slack = 0) {
  for (const runway of RUNWAYS) {
    const local = runwayLocal(runway, x, z);
    if (Math.abs(local.along) <= runway.length / 2 + slack && Math.abs(local.across) <= runway.width / 2 + slack) return runway;
  }
  return null;
}

/** Terrain height before runways are cut in: the tallest island profile at the point, or the sea floor. */
function naturalHeight(x, z) {
  const seed = WORLD.seed;
  let height = -34;
  for (const island of ISLANDS) {
    const dx = x - island.x;
    const dz = z - island.z;
    const wobble = 0.78 + 0.44 * fbm(x / 700 + 11, z / 700 - 4, seed + 3, 4);
    const t = 1 - Math.sqrt(dx * dx + dz * dz) / (island.radius * wobble);
    if (t <= 0) continue;
    const shore = 34 * smoothstep(0, 0.1, t);
    const lowland = 16 * smoothstep(0.04, 0.3, t);
    const ridges = 0.45 + 0.95 * fbm(x / 380, z / 380, seed + 9, 5);
    let mountain = island.peak * Math.pow(smoothstep(0.22, 1, t), 1.45) * ridges;
    if (island.crater) mountain -= island.peak * 0.32 * smoothstep(0.9, 1, t);
    height = Math.max(height, -34 + shore + lowland + mountain);
  }
  return height;
}

/** Terrain height with the runways levelled into it. */
function shapedHeight(x, z) {
  let height = naturalHeight(x, z);
  for (const runway of RUNWAYS) {
    const local = runwayLocal(runway, x, z);
    const outside = Math.max(Math.abs(local.along) - runway.length / 2 - 70, Math.abs(local.across) - runway.width / 2 - 70);
    const blend = 1 - smoothstep(0, 140, outside);
    if (blend > 0) height = lerp(height, runway.elevation, blend);
  }
  return height;
}

/** The sampled height field: a (grid+1)^2 array the mesh and the collision both read. */
export class Terrain {
  constructor() {
    this.size = WORLD.size;
    this.grid = WORLD.grid;
    this.cell = this.size / this.grid;
    const count = this.grid + 1;
    this.heights = new Float32Array(count * count);
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        this.heights[row * count + col] = shapedHeight(col * this.cell - this.size / 2, row * this.cell - this.size / 2);
      }
    }
  }

  sample(col, row) {
    const count = this.grid + 1;
    return this.heights[clamp(row, 0, this.grid) * count + clamp(col, 0, this.grid)];
  }

  /** Ground or sea-floor height under a world point, bilinear between grid samples. */
  heightAt(x, z) {
    const gx = (x + this.size / 2) / this.cell;
    const gz = (z + this.size / 2) / this.cell;
    const col = Math.floor(gx);
    const row = Math.floor(gz);
    const fx = gx - col;
    const fz = gz - row;
    const a = this.sample(col, row);
    const b = this.sample(col + 1, row);
    const c = this.sample(col, row + 1);
    const d = this.sample(col + 1, row + 1);
    const height = lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
    const runway = runwayAt(x, z, 2);
    return runway ? runway.elevation : height;
  }

  /** What the plane would hit here: the ground, or the sea where the ground lies under water. */
  surfaceAt(x, z) {
    const ground = this.heightAt(x, z);
    return ground > WORLD.seaLevel ? { height: ground, water: false } : { height: WORLD.seaLevel, water: true };
  }

  /** The island a point belongs to, or null over open sea. */
  islandNear(x, z) {
    let best = null;
    let bestDistance = Infinity;
    for (const island of ISLANDS) {
      const distance = Math.hypot(x - island.x, z - island.z) / island.radius;
      if (distance < bestDistance) {
        best = island;
        bestDistance = distance;
      }
    }
    return bestDistance < 1.15 ? best : null;
  }
}

function landColour(height, slope, x, z, colour) {
  const tint = fbm(x / 160, z / 160, WORLD.seed + 21, 3);
  if (height < -2) colour.setHex(PALETTE.seaShallow).lerp(new THREE.Color(PALETTE.sand), 0.35);
  else if (height < 4.5) colour.setHex(PALETTE.sand);
  else if (height > 520 + tint * 120) colour.setHex(PALETTE.snow);
  else if (slope < 0.72) colour.setHex(PALETTE.rock);
  else if (tint > 0.56 && height < 330) colour.setHex(PALETTE.forest);
  else colour.setHex(PALETTE.grass);
  return colour.offsetHSL(0, 0, (tint - 0.5) * 0.08);
}

/** The land mesh: one flat-shaded sheet, each triangle coloured by its height and steepness. */
export function buildTerrainMesh(terrain) {
  const geometry = new THREE.PlaneGeometry(terrain.size, terrain.size, terrain.grid, terrain.grid);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let index = 0; index < position.count; index += 1) {
    const col = index % (terrain.grid + 1);
    const row = Math.floor(index / (terrain.grid + 1));
    position.setY(index, terrain.sample(col, row));
  }
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  const positions = flat.attributes.position;
  const normals = flat.attributes.normal;
  const colours = new Float32Array(positions.count * 3);
  const colour = new THREE.Color();
  for (let index = 0; index < positions.count; index += 3) {
    const x = (positions.getX(index) + positions.getX(index + 1) + positions.getX(index + 2)) / 3;
    const y = (positions.getY(index) + positions.getY(index + 1) + positions.getY(index + 2)) / 3;
    const z = (positions.getZ(index) + positions.getZ(index + 1) + positions.getZ(index + 2)) / 3;
    landColour(y, normals.getY(index), x, z, colour);
    for (let corner = 0; corner < 3; corner += 1) colour.toArray(colours, (index + corner) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(flat, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

/** The sea: a wide sheet, deep blue offshore, glassy so the shallows show through near the coast. */
export function buildSea() {
  const geometry = new THREE.PlaneGeometry(WORLD.size * 4, WORLD.size * 4, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshPhongMaterial({
    color: PALETTE.seaDeep,
    specular: 0xfff1d0,
    shininess: 90,
    transparent: true,
    opacity: 0.8,
  });
  const sea = new THREE.Mesh(geometry, material);
  sea.position.y = WORLD.seaLevel;
  return sea;
}

/** A painted runway surface: tarmac, threshold bars, centre dashes and its two numbers. */
function runwayTexture(runway) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3a3c42';
  ctx.fillRect(0, 0, 128, 1024);
  ctx.fillStyle = '#f2f0e8';
  for (let bar = 0; bar < 8; bar += 1) {
    ctx.fillRect(10 + bar * 14, 14, 8, 60);
    ctx.fillRect(10 + bar * 14, 950, 8, 60);
  }
  for (let dash = 120; dash < 900; dash += 56) ctx.fillRect(61, dash, 6, 30);
  ctx.fillRect(4, 0, 3, 1024);
  ctx.fillRect(121, 0, 3, 1024);
  const number = Math.round((runway.heading * 180) / Math.PI / 10) % 36 || 36;
  const opposite = ((number + 17) % 36) + 1;
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(number).padStart(2, '0'), 64, 112);
  ctx.save();
  ctx.translate(64, 912);
  ctx.rotate(Math.PI);
  ctx.fillText(String(opposite).padStart(2, '0'), 0, 0);
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

/** Runway strips, their approach lights and a windsock at each field. */
export function buildRunways() {
  const group = new THREE.Group();
  for (const runway of RUNWAYS) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(runway.width, runway.length),
      new THREE.MeshLambertMaterial({ map: runwayTexture(runway) }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = -runway.heading;
    strip.position.set(runway.x, runway.elevation + 0.12, runway.z);
    group.add(strip);
    const dir = headingVector(runway.heading);
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    const lamp = new THREE.SphereGeometry(0.9, 6, 4);
    for (let step = 1; step <= 6; step += 1) {
      for (const side of [-1, 1]) {
        const back = runway.length / 2 + step * 30;
        const light = new THREE.Mesh(lamp, lampMaterial);
        light.position.set(runway.x - dir.x * back + -dir.z * side * 6, runway.elevation + 1.5, runway.z - dir.z * back + dir.x * side * 6);
        group.add(light);
      }
    }
    group.add(buildWindsock(runway.x + -dir.z * (runway.width / 2 + 25), runway.elevation, runway.z + dir.x * (runway.width / 2 + 25)));
  }
  return group;
}

function buildWindsock(x, y, z) {
  const sock = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 9, 6), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
  pole.position.y = 4.5;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5, 8, 1, true), new THREE.MeshLambertMaterial({ color: 0xff6a2a, side: THREE.DoubleSide }));
  cone.rotation.z = Math.PI / 2;
  cone.position.set(2.5, 8.6, 0);
  sock.add(pole, cone);
  sock.position.set(x, y, z);
  sock.rotation.y = 0.8;
  return sock;
}

/** Forest: instanced pines on gentle green ground, kept off the runways. */
export function buildTrees(terrain) {
  const random = makeRandom(WORLD.seed * 977);
  const spots = [];
  for (let attempt = 0; attempt < 26000 && spots.length < 2600; attempt += 1) {
    const x = (random() - 0.5) * terrain.size * 0.9;
    const z = (random() - 0.5) * terrain.size * 0.9;
    const height = terrain.heightAt(x, z);
    if (height < 7 || height > 420) continue;
    const slope = Math.abs(terrain.heightAt(x + 8, z) - height) + Math.abs(terrain.heightAt(x, z + 8) - height);
    if (slope > 6 || runwayAt(x, z, 90)) continue;
    if (fbm(x / 160, z / 160, WORLD.seed + 21, 3) < 0.47) continue;
    spots.push({ x, y: height, z, scale: 0.7 + random() * 0.9 });
  }
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(4, 13, 6), new THREE.MeshLambertMaterial({ color: 0x2f5e2c, flatShading: true }), spots.length);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 0.8, 4, 5), new THREE.MeshLambertMaterial({ color: 0x5b3d26 }), spots.length);
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  spots.forEach((spot, index) => {
    scale.setScalar(spot.scale);
    matrix.compose(new THREE.Vector3(spot.x, spot.y + 10 * spot.scale, spot.z), quaternion, scale);
    crown.setMatrixAt(index, matrix);
    matrix.compose(new THREE.Vector3(spot.x, spot.y + 2 * spot.scale, spot.z), quaternion, scale);
    trunk.setMatrixAt(index, matrix);
  });
  const group = new THREE.Group();
  group.add(crown, trunk);
  return group;
}

/** Villages by each runway, a hangar, and the striped lighthouse on Harbor Isle's point. */
export function buildSettlements(terrain) {
  const group = new THREE.Group();
  const random = makeRandom(WORLD.seed * 31);
  const walls = [0xf2e6d0, 0xe9d3b0, 0xd9e4ea, 0xf0d7d0];
  const roofs = [0xb4442f, 0x9a3b2c, 0x3f5d7a, 0x7b4a2e];
  for (const runway of RUNWAYS) {
    const dir = headingVector(runway.heading);
    const sideX = -dir.z;
    const sideZ = dir.x;
    const hangar = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 36, 12, 1, false, 0, Math.PI), new THREE.MeshLambertMaterial({ color: 0x9aa4ad, flatShading: true }));
    hangar.rotation.z = Math.PI / 2;
    hangar.rotation.y = -runway.heading;
    hangar.position.set(runway.x + sideX * 70 + dir.x * 120, runway.elevation, runway.z + sideZ * 70 + dir.z * 120);
    group.add(hangar);
    for (let house = 0; house < 22; house += 1) {
      const along = (random() - 0.5) * runway.length * 0.9;
      const across = (90 + random() * 170) * (random() < 0.5 ? -1 : 1);
      const x = runway.x + dir.x * along + sideX * across;
      const z = runway.z + dir.z * along + sideZ * across;
      const ground = terrain.heightAt(x, z);
      if (ground < 3) continue;
      const width = 7 + random() * 6;
      const body = new THREE.Mesh(new THREE.BoxGeometry(width, 5, width * 0.8), new THREE.MeshLambertMaterial({ color: walls[house % walls.length] }));
      body.position.set(x, ground + 2.5, z);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(width * 0.78, 4, 4), new THREE.MeshLambertMaterial({ color: roofs[house % roofs.length], flatShading: true }));
      roof.position.set(x, ground + 7, z);
      roof.rotation.y = Math.PI / 4;
      body.rotation.y = roof.rotation.y + random() * 0.3;
      group.add(body, roof);
    }
  }
  group.add(buildLighthouse(-1050, terrain.heightAt(-1050, -700), -700));
  return group;
}

function buildLighthouse(x, y, z) {
  const tower = new THREE.Group();
  for (let band = 0; band < 6; band += 1) {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(3.6 - band * 0.3, 3.9 - band * 0.3, 5, 10),
      new THREE.MeshLambertMaterial({ color: band % 2 ? 0xc8352b : 0xf5f2ea }),
    );
    ring.position.y = 2.5 + band * 5;
    tower.add(ring);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
  lamp.position.y = 32.5;
  tower.add(lamp);
  tower.position.set(x, Math.max(y, 2), z);
  return tower;
}
