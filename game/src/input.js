// Keyboard and mouse to stick, rudder and throttle. Keys ramp the stick in and out so control is
// smooth; a held left mouse button flies the stick with the pointer; the wheel sets the throttle.
import { clamp } from './noise.js';

const STICK_RAMP = 3.2;      // how fast a held key moves the stick, per second
const STICK_RETURN = 4.5;    // how fast it centres when released
const THROTTLE_RATE = 0.45;

export class Input {
  constructor(element) {
    this.keys = new Set();
    this.pressed = new Set();
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.6, brakes: false };
    this.mouse = { active: false, x: 0, y: 0, startX: 0, startY: 0 };
    this.touchStick = null; // set by TouchControls while a thumb is on the virtual stick
    window.addEventListener('keydown', (event) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      if (!this.keys.has(event.code)) this.pressed.add(event.code);
      this.keys.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.keys.clear());
    element.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || event.sourceCapabilities?.firesTouchEvents) return;
      this.mouse.active = true;
      this.mouse.startX = this.mouse.x = event.clientX;
      this.mouse.startY = this.mouse.y = event.clientY;
    });
    window.addEventListener('mousemove', (event) => {
      this.mouse.x = event.clientX;
      this.mouse.y = event.clientY;
    });
    window.addEventListener('mouseup', () => (this.mouse.active = false));
    element.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.controls.throttle = clamp(this.controls.throttle - Math.sign(event.deltaY) * 0.05, 0, 1);
    }, { passive: false });
  }

  held(...codes) {
    return codes.some((code) => this.keys.has(code));
  }

  /** True once per press of any of the keys; clears it. */
  tapped(...codes) {
    for (const code of codes) {
      if (this.pressed.has(code)) {
        this.pressed.delete(code);
        return true;
      }
    }
    return false;
  }

  clearTaps() {
    this.pressed.clear();
  }

  axis(current, negative, positive, dt) {
    const target = (positive ? 1 : 0) - (negative ? 1 : 0);
    const rate = target === 0 ? STICK_RETURN : STICK_RAMP;
    const delta = clamp(target - current, -rate * dt, rate * dt);
    return current + delta;
  }

  /** Read the devices into `controls` for this frame. */
  update(dt) {
    const c = this.controls;
    c.pitch = this.axis(c.pitch, this.held('ArrowUp', 'KeyW'), this.held('ArrowDown', 'KeyS'), dt);
    c.roll = this.axis(c.roll, this.held('ArrowLeft', 'KeyA'), this.held('ArrowRight', 'KeyD'), dt);
    c.yaw = this.axis(c.yaw, this.held('KeyQ'), this.held('KeyE'), dt);
    if (this.mouse.active) {
      const span = Math.min(window.innerWidth, window.innerHeight) * 0.25;
      c.roll = clamp((this.mouse.x - this.mouse.startX) / span, -1, 1);
      c.pitch = clamp((this.mouse.y - this.mouse.startY) / span, -1, 1);
    }
    if (this.touchStick) {
      c.roll = this.touchStick.roll;
      c.pitch = this.touchStick.pitch;
    }
    if (this.held('ShiftLeft', 'ShiftRight', 'KeyR', 'Equal')) c.throttle = clamp(c.throttle + THROTTLE_RATE * dt, 0, 1);
    if (this.held('ControlLeft', 'ControlRight', 'KeyF', 'Minus')) c.throttle = clamp(c.throttle - THROTTLE_RATE * dt, 0, 1);
    c.brakes = this.held('KeyB');
    return c;
  }
}
