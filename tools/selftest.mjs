// Flies every mission start to finish with a scripted pilot and the real flight model, in Node:
// threads the ten rings, flies the mail hop and lands at Pinecrest, drops crates on the three
// beacons and lands at Cinder Key. Proves each sortie can be won with its fuel load and that the
// numbers stay finite. Usage: node tools/selftest.mjs   (exits 1 if any mission is not won)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.THREE = require('../game/vendor/three.min.js');
const THREE = globalThis.THREE;

const { STEP, AIRCRAFT } = await import('../game/src/config.js');
const { Terrain, RUNWAYS, headingVector } = await import('../game/src/terrain.js');
const { FlightModel, EVENT_TOUCHDOWN, EVENT_CRASH } = await import('../game/src/flight.js');
const { MISSIONS, MissionRunner } = await import('../game/src/missions.js');
const { autopilot, steerToward, wrapAngle } = await import('../game/src/pilot.js');

const terrain = new Terrain();

/** Roll down the runway at full power and rotate once flying speed is reached. */
function takeoff(flight, controls) {
  controls.throttle = 1;
  controls.roll = controls.yaw = 0;
  controls.brakes = false;
  controls.pitch = flight.speed > AIRCRAFT.stallSpeed * 1.1 ? 0.6 : 0;
}

/** Fly a straight-in approach to runway `id`: intercept, glide down the centre line, flare, brake. */
function land(flight, controls, id) {
  const runway = RUNWAYS.find((entry) => entry.id === id);
  const dir = headingVector(runway.heading);
  const threshold = new THREE.Vector3(runway.x - dir.x * (runway.length / 2 - 60), 0, runway.z - dir.z * (runway.length / 2 - 60));
  const toPlane = new THREE.Vector3(flight.position.x - threshold.x, 0, flight.position.z - threshold.z);
  const before = -(toPlane.x * dir.x + toPlane.z * dir.z);
  const across = toPlane.x * dir.z - toPlane.z * dir.x;
  if (flight.onGround) {
    Object.assign(controls, { throttle: 0, pitch: 0, roll: 0, yaw: 0, brakes: true });
    return;
  }
  if (!flight.finalApproach) {
    // Fly to a gate 1.2 km out on the extended centre line, then turn final.
    const gate = new THREE.Vector3(threshold.x - dir.x * 2000, runway.elevation + 90, threshold.z - dir.z * 2000);
    if (Math.hypot(gate.x - flight.position.x, gate.z - flight.position.z) < 250) flight.finalApproach = true;
    autopilot(flight, controls, { ...steerToward(flight, gate), altitude: Math.max(gate.y, terrainClear(flight) - 30), speed: 52 });
    return;
  }
  // Not lined up by the threshold: go around and fly the gate again.
  if (before < 150 && Math.abs(across) > 40 && !flight.onGround) {
    flight.finalApproach = false;
    return land(flight, controls, id);
  }
  // Final: track the centre line, ride a 5% glide slope, close the throttle and flare at the end.
  const heading = runway.heading + Math.max(-0.8, Math.min(0.8, across * 0.006));
  const wheels = flight.position.y - AIRCRAFT.gearHeight - runway.elevation;
  const onLine = Math.abs(across) < 50;
  const glide = runway.elevation + AIRCRAFT.gearHeight + Math.max(0, before) * 0.05 + 0;
  const altitude = onLine ? glide : Math.max(glide, runway.elevation + 60);
  autopilot(flight, controls, { heading, altitude, speed: 46, climbLimit: 4, maxBank: 0.4 });
  if (wheels < 10 && onLine) {
    // Flare: trade the glide for a gentle sink that shrinks as the wheels near the ground.
    const sink = -Math.max(1.1, wheels * 0.3);
    controls.pitch = Math.max(-1, Math.min(1, (sink - flight.velocity.y) * 0.35 + 0.1));
    controls.roll = Math.max(-1, Math.min(1, -flight.roll * 2.5));
  }
  if (wheels < 6 && onLine) controls.throttle = 0;
}

/** Keep well above whatever lies just ahead. */
function terrainClear(flight) {
  let high = 0;
  for (let step = 0; step <= 6; step += 1) {
    const ahead = flight.position.clone().addScaledVector(flight.velocity, step * 1.5);
    high = Math.max(high, terrain.surfaceAt(ahead.x, ahead.z).height + 90);
  }
  return high;
}

function cruiseTo(flight, controls, target, speed = 58) {
  const steer = steerToward(flight, target);
  autopilot(flight, controls, { heading: steer.heading, altitude: Math.max(target.y, terrainClear(flight)), speed });
}

const PILOTS = {
  rings(flight, controls, runner) {
    const ring = runner.rings[runner.nextRing];
    if (!ring) return;
    // If the ring sits inside our turning circle, fly straight out and come round again.
    const steer = steerToward(flight, ring.position);
    const distance = flight.position.distanceTo(ring.position);
    if (distance < 380 && Math.abs(wrapAngle(steer.heading - flight.heading)) > 1.1) runner.extend = true;
    if (distance > 650) runner.extend = false;
    autopilot(flight, controls, { heading: runner.extend ? flight.heading : steer.heading, altitude: ring.position.y, speed: 55 });
  },
  hop(flight, controls) {
    if (flight.onGround && flight.airTime === 0 && !flight.lastTouchdown) return takeoff(flight, controls);
    land(flight, controls, 'PNC');
  },
  drop(flight, controls, runner) {
    if (flight.onGround && !flight.lastTouchdown) return takeoff(flight, controls);
    // One crate per beacon in order; the fourth is the spare.
    const zone = runner.zones[runner.served ?? 0];
    if (!zone || runner.cratesLeft === 0 || runner.zones.every((entry) => entry.hit !== null)) return land(flight, controls, 'CDK');
    // Set up a straight run-in from 1.4 km out, then fly the drop sight onto the mark.
    const mark = new THREE.Vector3(zone.x, zone.ground + 110, zone.z);
    runner.runIn ??= new Map();
    if (!runner.runIn.has(zone)) {
      const away = new THREE.Vector3(flight.position.x - zone.x, 0, flight.position.z - zone.z).setLength(1400);
      runner.runIn.set(zone, { point: mark.clone().add(away), reached: false });
    }
    const run = runner.runIn.get(zone);
    if (!run.reached && Math.hypot(run.point.x - flight.position.x, run.point.z - flight.position.z) < 150) run.reached = true;
    cruiseTo(flight, controls, run.reached ? mark : run.point, 50);
    const impact = runner.predictImpact(flight);
    const miss = impact ? Math.hypot(impact.x - zone.x, impact.z - zone.z) : Infinity;
    if (run.reached && miss < 18) {
      runner.dropCrate(flight);
      runner.runIn.delete(zone);
      runner.served = (runner.served ?? 0) + 1;
    }
    if (run.reached && Math.hypot(zone.x - flight.position.x, zone.z - flight.position.z) < 60) runner.runIn.delete(zone);
  },
  free(flight, controls) {
    if (flight.onGround && !flight.lastTouchdown) return takeoff(flight, controls);
    cruiseTo(flight, controls, new THREE.Vector3(1800, 600, -1800));
  },
};

let failures = 0;
for (const mission of MISSIONS) {
  const runner = new MissionRunner(new THREE.Scene(), terrain);
  const flight = new FlightModel();
  runner.start(mission, flight);
  const controls = { pitch: 0, roll: 0, yaw: 0, throttle: flight.throttle, brakes: false };
  const events = [];
  let status = 'flying';
  let time = 0;
  const notes = [];
  const limit = mission.id === 'free' ? 90 : 600;
  for (; time < limit && status === 'flying'; time += STEP) {
    events.length = 0;
    PILOTS[mission.id](flight, controls, runner);
    flight.step(STEP, controls, terrain, events);
    status = runner.update(STEP, flight, events);
    for (const event of events) {
      if (event.type === EVENT_TOUCHDOWN) notes.push(`touchdown ${event.sinkRate.toFixed(1)} m/s sink, ${event.speed.toFixed(0)} m/s`);
      if (event.type === EVENT_CRASH) notes.push(`crash: ${event.cause}`);
    }
    if (process.env.TRACE === mission.id && Math.round(time / STEP) % (flight.heightAboveGround < 15 ? 12 : 240) === 0) console.log(`  t=${time.toFixed(0)} pos=${flight.position.toArray().map((v) => v.toFixed(0))} ground=${terrain.surfaceAt(flight.position.x, flight.position.z).height.toFixed(0)} speed=${flight.speed.toFixed(0)} roll=${flight.roll.toFixed(2)} vy=${flight.velocity.y.toFixed(1)} thr=${controls.throttle.toFixed(2)} pitch=${controls.pitch.toFixed(2)} nose=${flight.pitch.toFixed(2)} agl=${flight.heightAboveGround?.toFixed(1)}`);
    if (!Number.isFinite(flight.position.y + flight.speed)) {
      status = 'nan';
      break;
    }
  }
  const won = mission.id === 'free' ? status === 'flying' && !flight.crashed && !flight.onGround : status === 'success';
  if (!won) failures += 1;
  if (process.env.TRACE) console.log("  end", flight.position.toArray().map((v) => v.toFixed(0)), flight.onGround, flight.groundRunway?.id, flight.speed.toFixed(1), controls);
  const debrief = status === 'flying' ? null : runner.debrief(flight);
  if (debrief && process.env.VERBOSE) console.log("   ", debrief.title, "/", debrief.lines.join(" / "));
  console.log(`${won ? 'ok  ' : 'FAIL'} ${mission.id.padEnd(5)} ${status.padEnd(7)} t=${time.toFixed(0)}s fuel=${flight.fuel.toFixed(1)} damage=${flight.damage.toFixed(0)} "${runner.objective()}" ${debrief ? `stars=${debrief.stars}` : ''} ${notes.join('; ')}`);
}
process.exitCode = failures ? 1 : 0;
