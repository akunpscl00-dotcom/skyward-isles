// Touch controls for phones and tablets: a virtual stick on the left (drag down to pull the
// nose up, sideways to bank), a throttle slider on the right, and buttons for brakes, crate drop,
// camera and pause. They feed the same Input the keyboard does, so the game code is unchanged.
import { clamp } from './noise.js';

/** True on a device whose main pointer is a finger. */
export function isTouchDevice() {
  return window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
}

export class TouchControls {
  constructor(input, root = document.body) {
    this.input = input;
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.innerHTML = `
      <div class="stick"><div class="knob"></div></div>
      <div class="throttle"><div class="fill"></div><span>THR</span></div>
      <button class="tbtn drop" data-tap="Space">DROP</button>
      <button class="tbtn cam" data-tap="KeyC">CAM</button>
      <button class="tbtn brake" data-hold="KeyB">BRAKE</button>
      <button class="tbtn pause" data-tap="Escape" aria-label="Pause">II</button>`;
    root.append(this.root);
    document.body.classList.add('touch');
    this.stick = this.root.querySelector('.stick');
    this.knob = this.root.querySelector('.knob');
    this.throttle = this.root.querySelector('.throttle');
    this.fill = this.root.querySelector('.fill');
    this.stickId = null;
    this.throttleId = null;
    this.bindStick();
    this.bindThrottle();
    this.bindButtons();
  }

  /** Show the controls only while flying, so the menus stay tappable. */
  setVisible(visible) {
    this.root.hidden = !visible;
    if (!visible) this.releaseStick();
  }

  bindStick() {
    const move = (event) => {
      const box = this.stick.getBoundingClientRect();
      const radius = box.width / 2;
      const dx = clamp((event.clientX - (box.left + radius)) / radius, -1, 1);
      const dy = clamp((event.clientY - (box.top + radius)) / radius, -1, 1);
      // A little dead zone round the centre keeps the wings level while the thumb rests.
      const shape = (v) => (Math.abs(v) < 0.08 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.08) / 0.92) ** 1.4);
      this.input.touchStick = { roll: shape(dx), pitch: shape(dy) };
      this.knob.style.transform = `translate(${dx * radius * 0.6}px, ${dy * radius * 0.6}px)`;
    };
    this.stick.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.stickId = event.pointerId;
      this.stick.setPointerCapture(event.pointerId);
      move(event);
    });
    this.stick.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.stickId) move(event);
    });
    const end = (event) => {
      if (event.pointerId === this.stickId) this.releaseStick();
    };
    this.stick.addEventListener('pointerup', end);
    this.stick.addEventListener('pointercancel', end);
  }

  releaseStick() {
    this.stickId = null;
    this.input.touchStick = null;
    this.knob.style.transform = '';
  }

  bindThrottle() {
    const set = (event) => {
      const box = this.throttle.getBoundingClientRect();
      this.input.controls.throttle = clamp(1 - (event.clientY - box.top) / box.height, 0, 1);
    };
    this.throttle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.throttleId = event.pointerId;
      this.throttle.setPointerCapture(event.pointerId);
      set(event);
    });
    this.throttle.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.throttleId) set(event);
    });
    const end = (event) => {
      if (event.pointerId === this.throttleId) this.throttleId = null;
    };
    this.throttle.addEventListener('pointerup', end);
    this.throttle.addEventListener('pointercancel', end);
  }

  bindButtons() {
    for (const button of this.root.querySelectorAll('[data-tap]')) {
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        this.input.pressed.add(button.dataset.tap);
      });
    }
    for (const button of this.root.querySelectorAll('[data-hold]')) {
      const code = button.dataset.hold;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.input.keys.add(code);
        button.classList.add('on');
      });
      const end = () => {
        this.input.keys.delete(code);
        button.classList.remove('on');
      };
      button.addEventListener('pointerup', end);
      button.addEventListener('pointercancel', end);
    }
  }

  /** Keep the slider showing the real throttle, which the game may also set. */
  sync() {
    this.fill.style.height = `${Math.round(this.input.controls.throttle * 100)}%`;
  }
}

/** On the first tap, go fullscreen and hold landscape where the browser allows it. */
export function goFullscreenOnce() {
  const go = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape');
    } catch {
      // Some browsers refuse either step; the game plays fine without them.
    }
  };
  window.addEventListener('pointerup', go, { once: true });
}
