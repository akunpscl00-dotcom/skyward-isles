// The flight model: thrust, lift, drag and gravity acting on one rigid airframe, stepped at a
// fixed rate. Lift follows the angle of attack and falls away past the stall, so speed and
// throttle discipline matter; touchdowns are judged by sink rate, bank and where the wheels land.
import { AIRCRAFT, LANDING, GRAVITY, WORLD } from './config.js';
import { clamp } from './noise.js';
import { runwayAt } from './terrain.js';

const THREE = globalThis.THREE;

export const EVENT_TOUCHDOWN = 'touchdown';
export const EVENT_LIFTOFF = 'liftoff';
export const EVENT_CRASH = 'crash';
export const EVENT_STALL = 'stall';
export const EVENT_OVERSTRESS = 'overstress';

const LIFT_PER_SPEED_SQ = 0.0051;   // lift acceleration per (m/s)^2 per unit of lift coefficient
const STALL_ALPHA = 0.3;
const CL_ZERO = 0.32;
const CL_SLOPE = 3.7;
const CL_MAX = 1.45;
const PARASITE_DRAG = 0.00052;
const INDUCED_DRAG = 0.00085;

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

export class FlightModel {
  constructor() {
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.forward = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
    this.reset({ x: 0, y: 400, z: 0, heading: 0, speed: AIRCRAFT.cruiseSpeed, throttle: 0.5 });
  }

  /** Put the aircraft at a pose: airborne at `speed`, or parked on the ground when `onGround`. */
  reset({ x, y, z, heading, speed = 0, throttle = 0, onGround = false, pitch = 0, fuel = AIRCRAFT.fuelCapacity }) {
    this.position.set(x, y, z);
    this.setAttitude(heading, pitch, 0);
    this.velocity.copy(this.forward).multiplyScalar(speed);
    this.throttle = throttle;
    this.fuel = fuel;
    this.damage = 0;
    this.onGround = onGround;
    this.crashed = false;
    this.crashCause = '';
    this.brakes = false;
    this.gLoad = 1;
    this.alpha = 0;
    this.stalled = false;
    this.lastTouchdown = null;
    this.groundRunway = null;
    this.airTime = 0;
  }

  setAttitude(heading, pitch, roll) {
    this.quaternion.setFromEuler(new THREE.Euler(pitch, -heading, -roll, 'YXZ'));
    this.updateAxes();
  }

  updateAxes() {
    this.forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(this.quaternion);
  }

  get speed() {
    return this.velocity.length();
  }

  /** Compass heading of the nose in radians, 0 north, clockwise. */
  get heading() {
    return (Math.atan2(this.forward.x, -this.forward.z) + Math.PI * 2) % (Math.PI * 2);
  }

  get pitch() {
    return Math.asin(clamp(this.forward.y, -1, 1));
  }

  get roll() {
    return Math.atan2(-this.right.y, this.up.y);
  }

  rotateLocal(axis, angle) {
    this.turn.setFromAxisAngle(axis, angle);
    this.quaternion.multiply(this.turn).normalize();
  }

  /** Advance one fixed step. `controls` holds pitch, roll and yaw in [-1, 1], throttle in [0, 1] and brakes. */
  step(dt, controls, terrain, events) {
    if (this.crashed) return;
    this.throttle = clamp(controls.throttle, 0, 1);
    this.brakes = controls.brakes;
    this.fuel = Math.max(0, this.fuel - this.throttle * AIRCRAFT.fuelBurn * dt);
    const below = terrain.surfaceAt(this.position.x, this.position.z);
    this.heightAboveGround = this.position.y - AIRCRAFT.gearHeight - Math.max(0, below.height);
    if (this.onGround) this.stepGround(dt, controls, terrain, events);
    else this.stepAir(dt, controls, events);
    this.position.addScaledVector(this.velocity, dt);
    this.checkContact(terrain, events);
    if (this.damage >= 100 && !this.crashed) this.crash('Airframe failure', events);
  }

  thrustAcceleration() {
    if (this.fuel <= 0) return 0;
    const air = clamp(1 - (this.position.y / WORLD.ceiling) * 0.6, 0.3, 1);
    return (this.throttle * AIRCRAFT.maxThrust * air) / AIRCRAFT.mass;
  }

  liftCoefficient(alpha) {
    if (alpha <= STALL_ALPHA) return clamp(CL_ZERO + alpha * CL_SLOPE, -1.1, CL_MAX);
    return Math.max(0.35, CL_MAX - (alpha - STALL_ALPHA) * 3.2);
  }

  stepAir(dt, controls, events) {
    this.airTime += dt;
    const forwardSpeed = this.velocity.dot(this.forward);
    const authority = clamp(forwardSpeed / 48, 0.12, 1.25);
    this.rotateLocal(AXIS_X, controls.pitch * AIRCRAFT.pitchRate * authority * dt);
    this.rotateLocal(AXIS_Z, -controls.roll * AIRCRAFT.rollRate * authority * dt);
    this.rotateLocal(AXIS_Y, -controls.yaw * AIRCRAFT.yawRate * authority * dt);
    this.updateAxes();

    // The nose weathervanes into the airflow, trimmed toward the angle that holds level flight
    // at this speed, so hands off the stick the Kestrel flies straight; it drops when the wing stalls.
    const local = this.velocity.clone().applyQuaternion(this.quaternion.clone().invert());
    this.alpha = Math.atan2(-local.y, Math.max(1, -local.z));
    if (forwardSpeed > 5) {
      const trimLift = GRAVITY / (LIFT_PER_SPEED_SQ * forwardSpeed * forwardSpeed);
      const trimAlpha = clamp((trimLift - CL_ZERO) / CL_SLOPE, -0.06, STALL_ALPHA * 0.8);
      this.rotateLocal(AXIS_X, (trimAlpha - this.alpha) * 1.5 * dt * authority);
      this.rotateLocal(AXIS_Y, clamp(-local.x / forwardSpeed, -0.5, 0.5) * 2.2 * dt * authority);
    }
    const wasStalled = this.stalled;
    this.stalled = this.alpha > STALL_ALPHA || forwardSpeed < AIRCRAFT.stallSpeed * 0.8;
    if (this.stalled) this.rotateLocal(AXIS_X, -0.55 * dt);
    if (this.stalled && !wasStalled) events.push({ type: EVENT_STALL });
    this.updateAxes();

    const lift = this.liftCoefficient(this.alpha);
    // Ground effect: within about a wingspan of the surface the wing gives more lift for less
    // drag, which is what lets a flare float the Kestrel down onto the runway.
    const groundEffect = 1 + 0.4 * clamp(1 - (this.heightAboveGround ?? 99) / 11, 0, 1);
    const liftAccel = LIFT_PER_SPEED_SQ * forwardSpeed * forwardSpeed * lift * groundEffect;
    const speed = this.velocity.length();
    const dragAccel = (PARASITE_DRAG + (INDUCED_DRAG * lift * lift) / groundEffect) * speed * speed;
    const sideSpeed = this.velocity.dot(this.right);

    const acceleration = new THREE.Vector3();
    acceleration.addScaledVector(this.forward, this.thrustAcceleration());
    acceleration.addScaledVector(this.up, liftAccel);
    if (speed > 0.01) acceleration.addScaledVector(this.velocity, -dragAccel / speed);
    acceleration.addScaledVector(this.right, -sideSpeed * AIRCRAFT.sideDrag);
    acceleration.y -= GRAVITY;
    this.velocity.addScaledVector(acceleration, dt);

    this.gLoad = liftAccel / GRAVITY;
    if (this.gLoad > AIRCRAFT.maxG) {
      this.damage += (this.gLoad - AIRCRAFT.maxG) * 9 * dt;
      events.push({ type: EVENT_OVERSTRESS });
    }
    if (speed > AIRCRAFT.neverExceed) this.damage += (speed - AIRCRAFT.neverExceed) * 0.6 * dt;
  }

  stepGround(dt, controls, terrain, events) {
    const speed = this.velocity.length();
    let heading = this.heading;
    heading += (controls.yaw + controls.roll * 0.5) * clamp(speed / 12, 0, 1) * 0.6 * dt;
    let pitch = this.pitch;
    const rotateSpeed = AIRCRAFT.stallSpeed * 1.05;
    pitch = speed > rotateSpeed ? clamp(pitch + controls.pitch * 0.35 * dt, 0, 0.2) : Math.max(0, pitch - 0.3 * dt);
    this.setAttitude(heading, pitch, 0);

    // Ground speed is measured along the level heading: the nose rising on rotation must not
    // bleed the roll away, as it did when this took the speed along the pitched-up nose.
    const ahead = Math.max(0, Math.hypot(this.velocity.x, this.velocity.z));
    const friction = LANDING.rollFriction + (this.brakes ? LANDING.brakeFriction : 0);
    let rolling = ahead + (this.thrustAcceleration() - PARASITE_DRAG * ahead * ahead - friction * GRAVITY * (ahead > 0.3 ? 1 : 0)) * dt;
    if (!this.brakes && this.throttle < 0.05 && ahead < 0.3) rolling = 0;
    rolling = Math.max(0, rolling);
    const liftAccel = LIFT_PER_SPEED_SQ * rolling * rolling * this.liftCoefficient(pitch);
    this.velocity.set(Math.sin(heading), 0, -Math.cos(heading)).multiplyScalar(rolling);
    this.velocity.y = Math.max(0, liftAccel - GRAVITY) * dt * 40;
    this.groundRunway = runwayAt(this.position.x, this.position.z, 3);
    if (!this.groundRunway && rolling > 18) this.damage += 6 * dt;
    if (this.velocity.y > 0.6) {
      this.onGround = false;
      this.airTime = 0;
      events.push({ type: EVENT_LIFTOFF, runway: this.groundRunway });
    }
  }

  /** Wheels meeting ground or water: a landing if the approach was good, a crash if not. */
  checkContact(terrain, events) {
    if (this.crashed) return;
    const surface = terrain.surfaceAt(this.position.x, this.position.z);
    const wheels = this.position.y - AIRCRAFT.gearHeight;
    if (wheels > surface.height) return;
    if (this.onGround) {
      this.position.y = surface.height + AIRCRAFT.gearHeight;
      if (surface.water) this.crash('Rolled into the sea', events);
      return;
    }
    const sink = -this.velocity.y;
    const speed = this.velocity.length();
    const runway = runwayAt(this.position.x, this.position.z, 3);
    if (surface.water) return this.crash('Ditched in the sea', events);
    const level = Math.abs(this.roll) < LANDING.maxRoll && this.pitch > -0.12;
    if (!level || sink > LANDING.hardSinkRate || speed > LANDING.maxTouchdownSpeed + 14) {
      return this.crash(runway ? 'Crashed on the runway' : 'Flew into terrain', events);
    }
    if (!runway && speed > 34) return this.crash('Crash-landed off the field', events);
    let harm = sink > LANDING.maxSinkRate ? (sink - LANDING.maxSinkRate) * 14 : 0;
    if (!runway) harm += 30;
    this.damage += harm;
    this.position.y = surface.height + AIRCRAFT.gearHeight;
    this.velocity.y = 0;
    this.onGround = true;
    this.lastTouchdown = { sinkRate: sink, speed, runway, onCentre: runway ? true : false, harm };
    events.push({ type: EVENT_TOUCHDOWN, ...this.lastTouchdown });
  }

  crash(cause, events) {
    this.crashed = true;
    this.crashCause = cause;
    this.velocity.set(0, 0, 0);
    this.damage = 100;
    events.push({ type: EVENT_CRASH, cause });
  }
}
