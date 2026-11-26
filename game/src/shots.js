// The screenshot scenes behind ?shot=rings|beacon|cockpit|takeoff. Each starts a real sortie, places
// the Kestrel on a pose, lets the autopilot fly it for a few seconds through the real flight model,
// then draws one frame, so every screenshot is the game's own render and the same each time.
import { RUNWAYS, headingVector } from './terrain.js';
import { STEP } from './config.js';
import { MISSIONS } from './missions.js';
import { autopilot, steerToward } from './pilot.js';

const THREE = globalThis.THREE;

function mission(id) {
  return MISSIONS.findIndex((entry) => entry.id === id);
}

/** Fly the autopilot toward `target` for `seconds`, updating the camera as a player's would. */
function fly(game, target, seconds, speed = 60) {
  const controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.5, brakes: false };
  const events = [];
  for (let time = 0; time < seconds; time += STEP) {
    events.length = 0;
    autopilot(game.flight, controls, { ...steerToward(game.flight, target), speed });
    game.flight.step(STEP, controls, game.terrain, events);
    game.runner.update(STEP, game.flight, events);
    game.view.update(STEP, game.flight);
  }
  game.controls = controls;
}

function poseBefore(game, point, back, heading, height) {
  const dir = headingVector(heading);
  game.flight.reset({ x: point.x - dir.x * back, y: height, z: point.z - dir.z * back, heading, speed: 60, throttle: 0.5, fuel: game.flight.fuel });
  game.view.update(0, game.flight, true);
}

const SCENES = {
  rings(game) {
    game.startMission(mission('rings'));
    game.runner.nextRing = 2;
    const ring = game.runner.rings[2];
    const before = game.runner.rings[1].position;
    const heading = Math.atan2(ring.position.x - before.x, -(ring.position.z - before.z));
    poseBefore(game, ring.position, 420, heading, ring.position.y + 18);
    game.flight.fuel = 31.4;
    game.runner.time = 47.3;
    fly(game, ring.position, 3.2);
  },
  beacon(game) {
    game.startMission(mission('drop'));
    const zone = game.runner.zones[1];
    const target = new THREE.Vector3(zone.x, zone.ground + 140, zone.z);
    poseBefore(game, target, 700, 3.5, zone.ground + 170);
    game.runner.zones[0].hit = 12;
    game.runner.zones[0].mesh.userData.column.material.color.setHex(0x8dff7a);
    game.runner.cratesLeft = 3;
    game.flight.fuel = 37.6;
    game.runner.time = 118.2;
    fly(game, target, 3.4, 55);
    game.runner.say('Ember foothills beacon ahead: drop on the orange mark');
  },
  cockpit(game) {
    game.startMission(mission('drop'));
    game.view.setView('cockpit');
    const zone = game.runner.zones[0];
    const target = new THREE.Vector3(zone.x, zone.ground + 120, zone.z);
    const heading = Math.atan2(zone.x + 600, -(zone.z - 1250));
    poseBefore(game, target, 950, heading, zone.ground + 170);
    game.flight.fuel = 49.2;
    game.runner.time = 22.8;
    fly(game, target, 2.5, 55);
  },
  takeoff(game) {
    game.startMission(mission('hop'));
    const controls = { pitch: 0, roll: 0, yaw: 0, throttle: 1, brakes: false };
    const events = [];
    for (let time = 0; time < 6.2; time += STEP) {
      events.length = 0;
      game.flight.step(STEP, controls, game.terrain, events);
      game.runner.update(STEP, game.flight, events);
      game.view.update(STEP, game.flight);
    }
    game.controls = controls;
  },
};

export const SHOT_NAMES = Object.keys(SCENES);

/** Stage the named scene (unknown names give the ring run) and draw it once. */
export function stageShot(game, name) {
  (SCENES[name] ?? SCENES.rings)(game);
  game.render(STEP);
}
