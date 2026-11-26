// A simple autopilot: steer to a heading, hold an altitude and a speed. It flies the plane behind
// the title screen and stages the screenshot scenes, through the same controls a player uses.
import { clamp } from './noise.js';

export function wrapAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Fill `controls` to fly toward `heading` at `altitude` metres and `speed` m/s. */
export function autopilot(flight, controls, { heading, altitude, speed, climbLimit = 7, maxBank = 0.95 }) {
  const headingError = wrapAngle(heading - flight.heading);
  // Steep banks need speed and spare lift: bank less when slow or already sinking.
  const sinking = flight.velocity.y < -5 && flight.position.y < altitude + 40;
  const bankLimit = sinking ? 0.3 : Math.min(maxBank, clamp((flight.speed - 36) / 22, 0.3, 1));
  const wantedRoll = clamp(headingError * 1.6, -bankLimit, bankLimit);
  controls.roll = clamp((wantedRoll - flight.roll) * 2.4 - flight.velocity.dot(flight.right) * 0.02, -1, 1);
  const wantedClimb = clamp((altitude - flight.position.y) * 0.18, -climbLimit, climbLimit);
  controls.pitch = clamp((wantedClimb - flight.velocity.y) * 0.14 + (1 / Math.max(0.3, Math.cos(flight.roll)) - 1) * 0.9, -1, 1);
  controls.yaw = clamp(headingError * 0.4, -0.3, 0.3);
  controls.throttle = clamp(0.48 + (speed - flight.speed) * 0.06, 0.05, 1);
  controls.brakes = false;
  return controls;
}

/** Heading and height that point the plane at a world position. */
export function steerToward(flight, target) {
  const heading = Math.atan2(target.x - flight.position.x, -(target.z - flight.position.z));
  return { heading: (heading + Math.PI * 2) % (Math.PI * 2), altitude: target.y };
}
