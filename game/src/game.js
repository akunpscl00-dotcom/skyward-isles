// The game itself: builds the world, runs the fixed-step loop, moves between the title screen,
// a sortie, the pause menu and the debrief, and hands each frame to the camera, audio and HUD.
import { STEP } from './config.js';
import { Terrain, buildTerrainMesh, buildSea, buildRunways, buildTrees, buildSettlements } from './terrain.js';
import { buildSky, driftClouds } from './sky.js';
import { buildAircraft } from './aircraft.js';
import { FlightModel, EVENT_CRASH, EVENT_TOUCHDOWN } from './flight.js';
import { FlightCamera, VIEW_COCKPIT } from './camera.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { FlightAudio } from './audio.js';
import { MISSIONS, MissionRunner } from './missions.js';
import { autopilot } from './pilot.js';

const THREE = globalThis.THREE;

export const SCREEN_TITLE = 'title';
export const SCREEN_FLYING = 'flying';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_DEBRIEF = 'debrief';

export class Game {
  constructor({ canvas, hudCanvas, ui, preserve = false }) {
    this.ui = ui;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: preserve });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.terrain = new Terrain();
    this.scene.add(buildTerrainMesh(this.terrain), buildSea(), buildRunways(), buildTrees(this.terrain), buildSettlements(this.terrain));
    this.sky = buildSky(this.scene);
    this.aircraft = buildAircraft();
    this.scene.add(this.aircraft.object);
    this.flight = new FlightModel();
    this.view = new FlightCamera(1);
    this.input = new Input(canvas);
    this.hud = new Hud(hudCanvas, this.terrain);
    this.audio = new FlightAudio();
    this.runner = new MissionRunner(this.scene, this.terrain);
    this.events = [];
    this.accumulator = 0;
    this.selected = 0;
    this.crashTimer = 0;
    this.burst = this.buildBurst();
    this.attract = { heading: 0.9, altitude: 340, speed: 60 };
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.showTitle();
  }

  buildBurst() {
    const burst = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.9, flatShading: true }));
    burst.visible = false;
    this.scene.add(burst);
    return burst;
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.view.resize(width / height);
    this.hud.resize(width, height);
  }

  showTitle() {
    this.screen = SCREEN_TITLE;
    this.runner.clear();
    this.flight.reset({ x: -900, y: 340, z: 1500, heading: 0.9, speed: 60, throttle: 0.5 });
    this.view.setView('chase');
    this.ui.showTitle(MISSIONS, this.selected);
  }

  startMission(index) {
    this.selected = index;
    this.audio.wake();
    this.runner.start(MISSIONS[index], this.flight);
    this.input.controls.throttle = this.flight.throttle;
    this.input.controls.pitch = this.input.controls.roll = this.input.controls.yaw = 0;
    this.burst.visible = false;
    this.crashTimer = 0;
    this.screen = SCREEN_FLYING;
    this.view.update(0, this.flight, true);
    this.ui.hideAll();
  }

  pause(on) {
    if (on && this.screen === SCREEN_FLYING) {
      this.screen = SCREEN_PAUSED;
      this.ui.showPause();
    } else if (!on && this.screen === SCREEN_PAUSED) {
      this.screen = SCREEN_FLYING;
      this.ui.hideAll();
    }
  }

  handleKeys() {
    const input = this.input;
    if (this.screen === SCREEN_TITLE) {
      for (let index = 0; index < MISSIONS.length; index += 1) if (input.tapped(`Digit${index + 1}`)) this.startMission(index);
      if (input.tapped('ArrowDown')) this.selected = (this.selected + 1) % MISSIONS.length;
      if (input.tapped('ArrowUp')) this.selected = (this.selected + MISSIONS.length - 1) % MISSIONS.length;
      if (input.tapped('Enter')) this.startMission(this.selected);
      this.ui.highlight(this.selected);
    } else if (this.screen === SCREEN_FLYING) {
      if (input.tapped('KeyC')) this.view.toggle();
      if (input.tapped('Space')) this.runner.dropCrate(this.flight);
      if (input.tapped('KeyM')) this.audio.toggleMute();
      if (input.tapped('Escape', 'KeyP')) this.pause(true);
    } else if (this.screen === SCREEN_PAUSED) {
      if (input.tapped('Escape', 'KeyP')) this.pause(false);
      if (input.tapped('KeyR')) this.startMission(this.selected);
      if (input.tapped('KeyQ')) this.showTitle();
    } else if (this.screen === SCREEN_DEBRIEF) {
      if (input.tapped('Enter', 'KeyR')) this.startMission(this.selected);
      if (input.tapped('Escape', 'KeyQ')) this.showTitle();
    }
    input.clearTaps();
  }

  /** Step the simulation by `dt` seconds of real time, in fixed physics steps. */
  simulate(dt) {
    this.events.length = 0;
    const controls = this.screen === SCREEN_TITLE ? autopilot(this.flight, { ...this.input.controls }, this.attractTarget(dt)) : this.input.update(dt);
    if (this.screen === SCREEN_TITLE || this.screen === SCREEN_FLYING) {
      this.accumulator = Math.min(this.accumulator + dt, 0.25);
      while (this.accumulator >= STEP) {
        this.flight.step(STEP, controls, this.terrain, this.events);
        this.accumulator -= STEP;
      }
    }
    this.controls = controls;
    if (this.screen === SCREEN_FLYING) this.updateSortie(dt);
  }

  attractTarget(dt) {
    this.attract.heading = (this.attract.heading + dt * 0.05) % (Math.PI * 2);
    if (this.flight.crashed) this.showTitle();
    return this.attract;
  }

  updateSortie(dt) {
    const status = this.runner.update(dt, this.flight, this.events);
    for (const event of this.events) {
      if (event.type === EVENT_TOUCHDOWN) this.audio.thump(Math.min(1, event.sinkRate / 6));
      if (event.type === EVENT_CRASH) {
        this.audio.thump(1);
        this.burst.visible = true;
        this.burst.position.copy(this.flight.position);
        this.burst.scale.setScalar(2);
      }
    }
    if (this.runner.ringChime) {
      this.runner.ringChime = false;
      this.audio.chime();
    }
    if (this.burst.visible) {
      this.burst.scale.multiplyScalar(1 + dt * 2.2);
      this.burst.material.opacity = Math.max(0, this.burst.material.opacity - dt * 0.5);
    }
    if (status !== 'flying') {
      this.crashTimer += dt;
      if (status === 'success' || this.crashTimer > 2.5) {
        this.screen = SCREEN_DEBRIEF;
        this.burst.material.opacity = 0.9;
        this.ui.showDebrief(this.runner.debrief(this.flight));
      }
    }
  }

  /** Draw the 3D view and the instruments for the current state. */
  render(dt) {
    const flight = this.flight;
    this.aircraft.object.position.copy(flight.position);
    this.aircraft.object.quaternion.copy(flight.quaternion);
    this.aircraft.object.visible = this.view.view !== VIEW_COCKPIT;
    this.aircraft.animate(dt, this.controls ?? this.input.controls, flight.throttle);
    driftClouds(this.sky.clouds, dt);
    this.view.update(dt, flight);
    this.renderer.render(this.scene, this.view.camera);
    const sortie = this.screen !== SCREEN_TITLE && this.runner.mission;
    if (!sortie) {
      this.hud.ctx.clearRect(0, 0, this.hud.canvas.width, this.hud.canvas.height);
      return;
    }
    const minutes = Math.floor(this.runner.time / 60);
    const seconds = (this.runner.time % 60).toFixed(1).padStart(4, '0');
    this.hud.draw({
      dt,
      flight,
      terrain: this.terrain,
      camera: this.view.camera,
      view: this.view.view,
      target: this.runner.guidance(flight),
      impact: this.runner.predictImpact(flight),
      mission: `${this.runner.mission.title}: ${this.runner.objective()}`,
      time: `T+${minutes}:${seconds}`,
      message: this.runner.messageTime > 0 ? this.runner.message : '',
    });
  }

  frame(dt) {
    this.handleKeys();
    if (this.touch) {
      this.touch.setVisible(this.screen === SCREEN_FLYING);
      this.touch.sync();
    }
    this.simulate(dt);
    this.audio.update(this.flight, this.screen === SCREEN_FLYING);
    this.render(dt);
  }

  run() {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.frame(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

