// The sorties: what each mission asks, where it starts, what it puts in the world, how it is
// judged and what the debrief says. A MissionRunner plays one sortie against the flight model.
import { AIRCRAFT, GRAVITY } from './config.js';
import { RUNWAYS, headingVector } from './terrain.js';
import { EVENT_CRASH, EVENT_TOUCHDOWN } from './flight.js';
import { buildBeacon, buildCrate, buildRing, paintRing } from './markers.js';

const THREE = globalThis.THREE;

export function headingTo(fromX, fromZ, toX, toZ) {
  return (Math.atan2(toX - fromX, -(toZ - fromZ)) + Math.PI * 2) % (Math.PI * 2);
}

function runwayById(id) {
  return RUNWAYS.find((runway) => runway.id === id);
}

/** The ground pose at the start of a runway, nose along it. */
function runwayStart(id) {
  const runway = runwayById(id);
  const dir = headingVector(runway.heading);
  const back = runway.length / 2 - 45;
  return { x: runway.x - dir.x * back, y: runway.elevation + AIRCRAFT.gearHeight, z: runway.z - dir.z * back, heading: runway.heading, onGround: true, throttle: 0 };
}

/** Where to aim for a landing: a point on the extended centre line, short of the threshold. */
export function approachPoint(id, distance = 1200) {
  const runway = runwayById(id);
  const dir = headingVector(runway.heading);
  const back = runway.length / 2 + distance;
  return new THREE.Vector3(runway.x - dir.x * back, runway.elevation + distance * 0.06, runway.z - dir.z * back);
}

const RING_COURSE = [
  [0, 1500, 180], [160, 700, 150], [420, -120, 230], [300, -900, 170], [-300, -1500, 220],
  [-1000, -1250, 150], [-1450, -450, 110], [-1550, 450, 90], [-1950, 1300, 150], [-1500, 2350, 120],
];

const CHUTE_OPENS = 1.1;   // seconds of free fall before the canopy opens

/** One step of a crate's fall: gravity, then light drag until the chute opens and heavy drag after. */
function fallStep(position, velocity, age, dt) {
  velocity.y -= GRAVITY * dt;
  velocity.multiplyScalar(Math.exp(-(age > CHUTE_OPENS ? 1.6 : 0.05) * dt));
  position.addScaledVector(velocity, dt);
}

const DROP_ZONES = [
  { name: 'Gull Rocks', x: -1880, z: 1900 },
  { name: 'Ember foothills', x: -1720, z: -1650 },
  { name: 'Cinder Key', x: 2950, z: 1880 },
];

export const MISSIONS = [
  {
    id: 'rings',
    title: 'Harbor Ring Run',
    brief: 'Thread all ten gold rings round Harbor Isle against the clock. Watch the fuel: 55 litres, no refuelling.',
    start: { x: 0, y: 260, z: 2300, heading: 0, speed: 60, throttle: 0.55, fuel: 55 },
  },
  {
    id: 'hop',
    title: 'Pinecrest Mail Hop',
    brief: 'Take off from Harbor Field, cross the strait and land the mail at Pinecrest Strip. Stop on the runway to deliver.',
    start: { ...runwayStart('HBR'), fuel: 45 },
    destination: 'PNC',
  },
  {
    id: 'drop',
    title: 'Lantern Drop',
    brief: 'Drop a supply crate (Space) into each of three light beacons, then land at Cinder Key. Four crates aboard.',
    start: { x: -600, y: 380, z: 1250, heading: headingTo(-600, 1250, -1880, 1900), speed: 58, throttle: 0.5, fuel: 80 },
    destination: 'CDK',
  },
  {
    id: 'free',
    title: 'Free Flight',
    brief: 'No clock, no cargo. Tour the five isles from Harbor Field; Esc ends the flight.',
    start: { ...runwayStart('HBR'), fuel: AIRCRAFT.fuelCapacity },
  },
];

export class MissionRunner {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.mission = null;
  }

  clear() {
    this.scene.remove(this.group);
    this.group = new THREE.Group();
    this.scene.add(this.group);
  }

  /** Set up a sortie: reset the flight model to its start and lay out its rings, beacons and cargo. */
  start(mission, flight) {
    this.clear();
    this.mission = mission;
    this.time = 0;
    this.status = 'flying';
    this.message = '';
    this.messageTime = 0;
    flight.reset(mission.start);
    this.rings = [];
    this.nextRing = 0;
    this.zones = [];
    this.crates = [];
    this.cratesLeft = 0;
    if (mission.id === 'rings') this.layRings();
    if (mission.id === 'drop') this.layZones();
  }

  layRings() {
    RING_COURSE.forEach(([x, z, y], index) => {
      const ground = this.terrain.surfaceAt(x, z).height;
      const position = new THREE.Vector3(x, Math.max(y, ground + 70), z);
      const radius = index === 0 ? 30 : 24;
      const ring = buildRing(radius);
      ring.position.copy(position);
      this.rings.push({ position, radius, mesh: ring, normal: new THREE.Vector3() });
      this.group.add(ring);
    });
    this.rings.forEach((ring, index) => {
      const next = this.rings[index + 1] ?? null;
      const previous = this.rings[index - 1] ?? null;
      if (next) ring.normal.subVectors(next.position, ring.position);
      else ring.normal.subVectors(ring.position, previous.position);
      if (previous) ring.normal.normalize().add(new THREE.Vector3().subVectors(ring.position, previous.position).normalize());
      ring.normal.normalize();
      ring.mesh.lookAt(ring.position.clone().add(ring.normal));
    });
    this.rings[0].normal.set(0, 0, -1);
    this.rings[0].mesh.lookAt(this.rings[0].position.clone().add(this.rings[0].normal));
    this.lastSide = this.rings.map(() => -1);
  }

  layZones() {
    this.cratesLeft = 4;
    for (const zone of DROP_ZONES) {
      const ground = Math.max(0, this.terrain.heightAt(zone.x, zone.z));
      const beacon = buildBeacon(45);
      beacon.position.set(zone.x, ground, zone.z);
      this.group.add(beacon);
      this.zones.push({ ...zone, ground, mesh: beacon, hit: null });
    }
  }

  say(text) {
    this.message = text;
    this.messageTime = 3.2;
  }

  /** Release a crate under the plane, carrying its speed. */
  dropCrate(flight) {
    if (this.mission.id !== 'drop' || this.cratesLeft <= 0 || flight.onGround) return;
    this.cratesLeft -= 1;
    const mesh = buildCrate();
    mesh.position.copy(flight.position).addScaledVector(flight.up, -1.5);
    this.group.add(mesh);
    this.crates.push({ mesh, velocity: flight.velocity.clone(), age: 0, landed: false });
    this.say(`Crate away (${this.cratesLeft} left)`);
  }

  /** Where a crate let go now would come down: the same fall the real crates make, run ahead. */
  predictImpact(flight) {
    if (this.mission?.id !== 'drop' || this.cratesLeft <= 0 || flight.onGround) return null;
    const position = flight.position.clone().addScaledVector(flight.up, -1.5);
    const velocity = flight.velocity.clone();
    for (let age = 0; age < 40; age += 0.05) {
      fallStep(position, velocity, age, 0.05);
      if (position.y <= this.terrain.surfaceAt(position.x, position.z).height + 0.8) return position;
    }
    return null;
  }

  updateCrates(dt) {
    for (const crate of this.crates) {
      if (crate.landed) continue;
      crate.mesh.userData.canopy.visible = crate.age > CHUTE_OPENS;
      fallStep(crate.mesh.position, crate.velocity, crate.age, dt);
      crate.age += dt;
      const ground = this.terrain.surfaceAt(crate.mesh.position.x, crate.mesh.position.z).height;
      if (crate.mesh.position.y <= ground + 0.8) {
        crate.landed = true;
        crate.mesh.position.y = ground + 0.8;
        crate.mesh.userData.canopy.visible = false;
        this.scoreCrate(crate.mesh.position);
      }
    }
  }

  scoreCrate(position) {
    let best = null;
    let bestDistance = Infinity;
    for (const zone of this.zones) {
      const distance = Math.hypot(position.x - zone.x, position.z - zone.z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = zone;
      }
    }
    if (best && bestDistance <= 45 && (best.hit === null || bestDistance < best.hit)) {
      const first = best.hit === null;
      best.hit = bestDistance;
      best.mesh.userData.column.material.color.setHex(0x8dff7a);
      this.say(`${first ? 'Delivered' : 'Better drop'} at ${best.name}: ${bestDistance.toFixed(0)} m from the mark`);
    } else {
      this.say(`Missed: ${bestDistance.toFixed(0)} m from ${best.name}`);
    }
  }

  checkRings(flight) {
    const ring = this.rings[this.nextRing];
    if (!ring) return;
    const offset = new THREE.Vector3().subVectors(flight.position, ring.position);
    const side = offset.dot(ring.normal);
    const inPlane = offset.clone().addScaledVector(ring.normal, -side).length();
    if (this.lastSide[this.nextRing] < 0 && side >= 0) {
      if (inPlane <= ring.radius * 1.1) {
        this.nextRing += 1;
        this.say(this.nextRing === this.rings.length ? 'Final ring!' : `Ring ${this.nextRing} of ${this.rings.length}`);
        this.ringChime = true;
      } else if (inPlane < ring.radius * 4) {
        this.say('Missed the ring: come round again');
      }
    }
    if (this.rings[this.nextRing]) {
      const nextOffset = new THREE.Vector3().subVectors(flight.position, this.rings[this.nextRing].position);
      this.lastSide[this.nextRing] = Math.sign(nextOffset.dot(this.rings[this.nextRing].normal)) || -1;
    }
  }

  /** Where the HUD's guidance arrow and the map point: the next ring, beacon or approach. */
  guidance(flight) {
    const mission = this.mission;
    if (!mission) return null;
    if (mission.id === 'rings') return this.rings[this.nextRing]?.position ?? null;
    if (mission.id === 'drop') {
      const open = this.zones.filter((zone) => zone.hit === null);
      if (open.length && this.cratesLeft > 0) {
        open.sort((a, b) => Math.hypot(a.x - flight.position.x, a.z - flight.position.z) - Math.hypot(b.x - flight.position.x, b.z - flight.position.z));
        return new THREE.Vector3(open[0].x, open[0].ground + 120, open[0].z);
      }
    }
    if (mission.destination) {
      const runway = runwayById(mission.destination);
      const far = Math.hypot(flight.position.x - runway.x, flight.position.z - runway.z) > 1600;
      return far ? approachPoint(mission.destination) : new THREE.Vector3(runway.x, runway.elevation, runway.z);
    }
    return null;
  }

  /** The line of text under the HUD that says what to do now. */
  objective() {
    const mission = this.mission;
    if (mission.id === 'rings') return `Rings ${this.nextRing}/${this.rings.length}`;
    if (mission.id === 'hop') return 'Land at Pinecrest Strip and stop';
    if (mission.id === 'drop') {
      const hits = this.zones.filter((zone) => zone.hit !== null).length;
      return hits < this.zones.length && this.cratesLeft > 0 ? `Beacons ${hits}/3, crates ${this.cratesLeft}: Space to drop` : 'Land at Cinder Key Strip';
    }
    return 'Free flight: explore the isles';
  }

  /** Advance the sortie one frame; returns its status: flying, success or failed. */
  update(dt, flight, events) {
    if (this.status !== 'flying') return this.status;
    this.time += dt;
    this.messageTime = Math.max(0, this.messageTime - dt);
    this.updateCrates(dt);
    this.rings.forEach((ring, index) => paintRing(ring.mesh, index < this.nextRing ? 'done' : index === this.nextRing ? 'next' : 'later', this.time));
    if (this.mission.id === 'rings') {
      this.checkRings(flight);
      if (this.nextRing >= this.rings.length) this.finish('success');
    }
    for (const event of events) {
      if (event.type === EVENT_CRASH) this.finish('failed', event.cause);
      if (event.type === EVENT_TOUCHDOWN) {
        const where = event.runway ? event.runway.name : 'open ground';
        this.say(`Touchdown at ${where}: ${event.sinkRate.toFixed(1)} m/s sink`);
      }
    }
    const destination = this.mission.destination;
    if (destination && flight.onGround && flight.speed < 2.5 && flight.groundRunway?.id === destination) {
      const dropsDone = this.mission.id !== 'drop' || this.zones.every((zone) => zone.hit !== null) || this.cratesLeft === 0;
      if (dropsDone) this.finish('success');
    }
    if (flight.fuel <= 0 && flight.onGround && flight.speed < 1 && this.status === 'flying') this.finish('failed', 'Out of fuel');
    return this.status;
  }

  finish(status, cause = '') {
    this.status = status;
    this.cause = cause;
  }

  /** The debrief card: a headline, a few result lines and 0 to 3 stars. */
  debrief(flight) {
    const mission = this.mission;
    const lines = [];
    let stars = 0;
    const touchdown = flight.lastTouchdown;
    if (this.status === 'failed') {
      lines.push(this.cause || 'Sortie lost');
    } else if (mission.id === 'rings') {
      lines.push(`All ${this.rings.length} rings in ${this.time.toFixed(1)} s`);
      stars = this.time < 190 ? 3 : this.time < 250 ? 2 : 1;
    } else {
      if (touchdown) lines.push(`Touchdown sink ${touchdown.sinkRate.toFixed(1)} m/s at ${(touchdown.speed * 1.944).toFixed(0)} kt`);
      stars = touchdown && touchdown.sinkRate < 1.5 ? 3 : touchdown && touchdown.sinkRate < 2.6 ? 2 : 1;
      if (mission.id === 'drop') {
        const hits = this.zones.filter((zone) => zone.hit !== null);
        lines.push(`Beacons supplied: ${hits.length} of 3`);
        stars = Math.min(stars, hits.length);
      }
      lines.push(`Flight time ${this.time.toFixed(0)} s`);
    }
    lines.push(`Fuel left ${flight.fuel.toFixed(1)} L, airframe ${Math.max(0, 100 - flight.damage).toFixed(0)}%`);
    if (this.status === 'success' && flight.damage > 40) stars = Math.max(1, stars - 1);
    return { title: this.status === 'success' ? 'Sortie complete' : 'Sortie failed', mission: mission.title, lines, stars };
  }
}
