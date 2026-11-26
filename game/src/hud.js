// The head-up display and the cockpit panel, drawn on a 2D canvas over the 3D view: heading,
// speed and altitude tapes, a pitch ladder with a flight-path marker, engine and fuel bars,
// warnings, the guidance cue to the next objective and a moving map of the isles.
import { AIRCRAFT, PALETTE, WORLD } from './config.js';
import { ISLANDS, RUNWAYS, headingVector } from './terrain.js';
import { clamp } from './noise.js';

const THREE = globalThis.THREE;

const KNOTS = 1.944;
const FEET = 3.281;
const FPM = 196.85;
const GREEN = PALETTE.hudGreen;
const AMBER = PALETTE.hudAmber;
const RED = PALETTE.hudRed;

function compassLabel(degrees) {
  const labels = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
  return labels[degrees] ?? String(degrees / 10).padStart(2, '0');
}

export class Hud {
  constructor(canvas, terrain) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.terrain = terrain;
    this.map = this.paintMap(180);
    this.flash = 0;
  }

  resize(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
  }

  /** A small picture of the archipelago, painted once from the height field. */
  paintMap(size) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(size, size);
    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        const x = (col / size - 0.5) * WORLD.size;
        const z = (row / size - 0.5) * WORLD.size;
        const height = this.terrain.heightAt(x, z);
        const index = (row * size + col) * 4;
        let rgb = [18, 62, 96];
        if (height > 0) rgb = height < 5 ? [214, 196, 140] : height > 450 ? [236, 236, 230] : [86 + height * 0.15, 140 - height * 0.05, 70];
        else if (height > -10) rgb = [40, 118, 130];
        image.data.set([rgb[0], rgb[1], rgb[2], 215], index);
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  /** Draw one frame of instruments. `view` is chase or cockpit. */
  draw(state) {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.flash = (this.flash + state.dt * 3) % 2;
    this.scale = Math.min(canvas.width / 1280, canvas.height / 720) || 1;
    ctx.save();
    ctx.lineWidth = 2 * this.scale;
    ctx.font = `${Math.round(15 * this.scale)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 4;
    if (state.view === 'cockpit') this.drawCockpit(state);
    this.drawLadder(state);
    this.drawHeadingTape(state);
    if (state.view !== 'cockpit') {
      this.drawSpeedTape(state);
      this.drawAltitudeTape(state);
      this.drawEnginePanel(state);
    }
    this.drawGuidance(state);
    this.drawImpact(state);
    this.drawWarnings(state);
    this.drawObjective(state);
    this.drawMap(state);
    ctx.restore();
  }

  drawLadder({ flight, camera }) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const perRadian = (canvas.height / 2) / Math.tan(((camera.fov / 2) * Math.PI) / 180);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-flight.roll);
    ctx.strokeStyle = GREEN;
    ctx.fillStyle = GREEN;
    ctx.beginPath();
    ctx.rect(-260 * s, -210 * s, 520 * s, 420 * s);
    ctx.clip();
    for (let degrees = -30; degrees <= 30; degrees += 5) {
      const y = (flight.pitch - (degrees * Math.PI) / 180) * perRadian;
      const half = degrees === 0 ? 240 * s : 70 * s;
      ctx.beginPath();
      if (degrees < 0) ctx.setLineDash([8 * s, 6 * s]);
      ctx.moveTo(-half, y);
      ctx.lineTo(-24 * s, y);
      ctx.moveTo(24 * s, y);
      ctx.lineTo(half, y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (degrees !== 0) {
        ctx.textAlign = 'right';
        ctx.fillText(String(Math.abs(degrees)), -half - 6 * s, y);
      }
    }
    ctx.restore();
    // Aircraft datum and the flight-path marker (where the plane is actually going).
    ctx.strokeStyle = GREEN;
    ctx.beginPath();
    ctx.moveTo(cx - 34 * s, cy);
    ctx.lineTo(cx - 12 * s, cy);
    ctx.lineTo(cx, cy + 9 * s);
    ctx.lineTo(cx + 12 * s, cy);
    ctx.lineTo(cx + 34 * s, cy);
    ctx.stroke();
    if (flight.speed > 8) {
      const local = flight.velocity.clone().applyQuaternion(flight.quaternion.clone().invert());
      const fx = cx + clamp(local.x / -local.z, -0.4, 0.4) * perRadian;
      const fy = cy - clamp(local.y / -local.z, -0.4, 0.4) * perRadian;
      ctx.beginPath();
      ctx.arc(fx, fy, 8 * s, 0, Math.PI * 2);
      ctx.moveTo(fx - 20 * s, fy);
      ctx.lineTo(fx - 8 * s, fy);
      ctx.moveTo(fx + 8 * s, fy);
      ctx.lineTo(fx + 20 * s, fy);
      ctx.moveTo(fx, fy - 8 * s);
      ctx.lineTo(fx, fy - 16 * s);
      ctx.stroke();
    }
  }

  drawHeadingTape({ flight }) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const cx = canvas.width / 2;
    const top = 34 * s;
    const heading = (flight.heading * 180) / Math.PI;
    const pxPerDegree = 6 * s;
    ctx.strokeStyle = GREEN;
    ctx.fillStyle = GREEN;
    ctx.textAlign = 'center';
    for (let offset = -35; offset <= 35; offset += 1) {
      const degrees = Math.round(heading) + offset;
      const wrapped = ((degrees % 360) + 360) % 360;
      const x = cx + (degrees - heading) * pxPerDegree;
      if (wrapped % 5 !== 0) continue;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + (wrapped % 10 === 0 ? 12 : 6) * s);
      ctx.stroke();
      if (wrapped % 10 === 0) ctx.fillText(compassLabel(wrapped), x, top + 24 * s);
    }
    ctx.strokeRect(cx - 30 * s, top - 26 * s, 60 * s, 22 * s);
    ctx.fillText(String(Math.round(heading) % 360).padStart(3, '0'), cx, top - 15 * s);
  }

  drawTape(x, value, step, label, unit, alignRight, bug) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const cy = canvas.height / 2;
    const span = 170 * s;
    const pxPerUnit = (span * 2) / (step * 8);
    ctx.strokeStyle = GREEN;
    ctx.fillStyle = GREEN;
    ctx.textAlign = alignRight ? 'left' : 'right';
    const dir = alignRight ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(x, cy - span);
    ctx.lineTo(x, cy + span);
    ctx.stroke();
    const first = Math.floor((value - step * 4) / step) * step;
    for (let mark = first; mark <= value + step * 4; mark += step) {
      const y = cy - (mark - value) * pxPerUnit;
      if (y < cy - span || y > cy + span) continue;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dir * 12 * s, y);
      ctx.stroke();
      if (Math.abs(y - cy) > 16 * s) ctx.fillText(String(Math.round(mark)), x + dir * 18 * s, y);
    }
    if (bug !== undefined) {
      const y = clamp(cy - (bug - value) * pxPerUnit, cy - span, cy + span);
      ctx.fillStyle = AMBER;
      ctx.fillRect(x - (alignRight ? 0 : 6 * s), y - 3 * s, 6 * s, 6 * s);
      ctx.fillStyle = GREEN;
    }
    const boxX = alignRight ? x + 10 * s : x - 86 * s;
    ctx.fillStyle = 'rgba(6,20,8,0.55)';
    ctx.fillRect(boxX, cy - 14 * s, 76 * s, 28 * s);
    ctx.strokeRect(boxX, cy - 14 * s, 76 * s, 28 * s);
    ctx.fillStyle = GREEN;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(value)), boxX + 38 * s, cy);
    ctx.fillText(`${label} ${unit}`, boxX + 38 * s, cy - span - 16 * s);
  }

  drawSpeedTape({ flight }) {
    const s = this.scale;
    this.drawTape(this.canvas.width / 2 - 300 * s, flight.speed * KNOTS, 10, 'SPD', 'KT', false, AIRCRAFT.stallSpeed * KNOTS);
  }

  drawAltitudeTape({ flight, terrain }) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const x = canvas.width / 2 + 300 * s;
    this.drawTape(x, flight.position.y * FEET, 100, 'ALT', 'FT', true);
    const ground = terrain.surfaceAt(flight.position.x, flight.position.z).height;
    const agl = (flight.position.y - AIRCRAFT.gearHeight - ground) * FEET;
    const vs = flight.velocity.y * FPM;
    ctx.textAlign = 'left';
    ctx.fillStyle = GREEN;
    const cy = canvas.height / 2;
    ctx.fillText(`VS ${vs >= 0 ? '+' : ''}${Math.round(vs / 10) * 10}`, x + 12 * s, cy + 196 * s);
    ctx.fillStyle = agl < 200 ? AMBER : GREEN;
    ctx.fillText(`RA ${Math.max(0, Math.round(agl))}`, x + 12 * s, cy + 216 * s);
  }

  bar(x, y, width, height, fraction, colour, label) {
    const { ctx } = this;
    const s = this.scale;
    ctx.strokeStyle = GREEN;
    ctx.strokeRect(x, y, width, height);
    ctx.fillStyle = colour;
    ctx.fillRect(x + 2 * s, y + height - 2 * s - (height - 4 * s) * fraction, width - 4 * s, (height - 4 * s) * fraction);
    ctx.fillStyle = GREEN;
    ctx.textAlign = 'center';
    ctx.fillText(label, x + width / 2, y + height + 14 * s);
  }

  drawEnginePanel({ flight }) {
    const { canvas } = this;
    const s = this.scale;
    const x = 28 * s;
    // On a phone the thumb stick sits bottom-left, so the bars move up under the objective.
    const tall = this.compact ? 90 : 140;
    const y = this.compact ? 92 * s : canvas.height - 190 * s;
    const fuel = flight.fuel / AIRCRAFT.fuelCapacity;
    const health = Math.max(0, 100 - flight.damage) / 100;
    this.bar(x, y, 26 * s, tall * s, flight.throttle, GREEN, `THR ${Math.round(flight.throttle * 100)}`);
    this.bar(x + 80 * s, y, 26 * s, tall * s, fuel, fuel < 0.15 ? RED : AMBER, `FUEL ${flight.fuel.toFixed(0)}L`);
    this.bar(x + 160 * s, y, 26 * s, tall * s, health, health < 0.5 ? RED : GREEN, `AIR ${Math.round(health * 100)}%`);
    const { ctx } = this;
    ctx.textAlign = 'left';
    ctx.fillStyle = flight.gLoad > AIRCRAFT.maxG ? RED : GREEN;
    ctx.fillText(`G ${flight.gLoad.toFixed(1)}`, x + 214 * s, y + 20 * s);
    ctx.fillStyle = GREEN;
    ctx.fillText(`AOA ${((flight.alpha * 180) / Math.PI).toFixed(0)}`, x + 214 * s, y + 42 * s);
    ctx.fillText(flight.brakes ? 'BRK' : flight.onGround ? 'GND' : 'AIR', x + 214 * s, y + 64 * s);
  }

  /** A diamond on the next objective when it is in view, an arrow on the edge when it is not. */
  drawGuidance({ target, camera, flight }) {
    if (!target) return;
    const { ctx, canvas } = this;
    const s = this.scale;
    const projected = target.clone().project(camera);
    const distance = target.distanceTo(flight.position);
    const behind = projected.z > 1;
    let x = (projected.x * 0.5 + 0.5) * canvas.width;
    let y = (-projected.y * 0.5 + 0.5) * canvas.height;
    ctx.strokeStyle = AMBER;
    ctx.fillStyle = AMBER;
    ctx.textAlign = 'center';
    const margin = 60 * s;
    const onScreen = !behind && x > margin && x < canvas.width - margin && y > margin && y < canvas.height - margin;
    if (onScreen) {
      ctx.beginPath();
      ctx.moveTo(x, y - 14 * s);
      ctx.lineTo(x + 14 * s, y);
      ctx.lineTo(x, y + 14 * s);
      ctx.lineTo(x - 14 * s, y);
      ctx.closePath();
      ctx.stroke();
      ctx.fillText(`${(distance / 1000).toFixed(1)} km`, x, y + 28 * s);
      return;
    }
    let dx = x - canvas.width / 2;
    let dy = y - canvas.height / 2;
    if (behind) {
      dx = -dx;
      dy = -dy;
    }
    const angle = Math.atan2(dy, dx);
    const radius = Math.min(canvas.width, canvas.height) * 0.36;
    x = canvas.width / 2 + Math.cos(angle) * radius;
    y = canvas.height / 2 + Math.sin(angle) * radius;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(18 * s, 0);
    ctx.lineTo(-8 * s, -11 * s);
    ctx.lineTo(-8 * s, 11 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillText(`${(distance / 1000).toFixed(1)} km`, x, y + 24 * s);
  }

  /** The drop sight: a ring on the ground where a crate released now would land. */
  drawImpact({ impact, camera }) {
    if (!impact) return;
    const projected = impact.clone().project(camera);
    if (projected.z > 1 || Math.abs(projected.x) > 1.2 || Math.abs(projected.y) > 1.2) return;
    const { ctx, canvas } = this;
    const s = this.scale;
    const x = (projected.x * 0.5 + 0.5) * canvas.width;
    const y = (-projected.y * 0.5 + 0.5) * canvas.height;
    ctx.strokeStyle = '#7dffb0';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.ellipse(x, y, 16 * s, 8 * s, 0, 0, Math.PI * 2);
    ctx.moveTo(x - 26 * s, y);
    ctx.lineTo(x - 10 * s, y);
    ctx.moveTo(x + 10 * s, y);
    ctx.lineTo(x + 26 * s, y);
    ctx.stroke();
    ctx.fillStyle = '#7dffb0';
    ctx.textAlign = 'center';
    ctx.font = `${Math.round(11 * s)}px ui-monospace, monospace`;
    ctx.fillText('DROP', x, y + 24 * s);
  }

  drawWarnings({ flight, terrain }) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const warnings = [];
    const ground = terrain.surfaceAt(flight.position.x, flight.position.z).height;
    const agl = flight.position.y - ground;
    if (flight.stalled && !flight.onGround) warnings.push('STALL');
    if (!flight.onGround && agl < 80 && flight.velocity.y < -7) warnings.push('PULL UP');
    if (flight.fuel <= 0) warnings.push('NO FUEL');
    else if (flight.fuel < AIRCRAFT.fuelCapacity * 0.12) warnings.push('LOW FUEL');
    if (flight.gLoad > AIRCRAFT.maxG) warnings.push('OVER G');
    if (!warnings.length || this.flash > 1.4) return;
    ctx.font = `bold ${Math.round(26 * s)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = RED;
    ctx.textAlign = 'center';
    warnings.forEach((text, index) => ctx.fillText(text, canvas.width / 2, canvas.height / 2 + (120 + index * 32) * s));
    ctx.font = `${Math.round(15 * s)}px ui-monospace, Menlo, Consolas, monospace`;
  }

  drawObjective({ mission, time, message }) {
    const { ctx } = this;
    const s = this.scale;
    ctx.textAlign = 'left';
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(6,14,22,0.6)';
    ctx.fillRect(16 * s, 16 * s, Math.min(this.canvas.width * 0.42, 560 * s), 56 * s);
    ctx.restore();
    ctx.fillStyle = AMBER;
    ctx.font = `bold ${Math.round(17 * s)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(mission, 28 * s, 34 * s);
    ctx.font = `${Math.round(15 * s)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = GREEN;
    ctx.fillText(`${time}`, 28 * s, 58 * s);
    if (message) {
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(message, this.canvas.width / 2, 96 * this.scale);
    }
  }

  drawMap({ flight, target, view }) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const size = (view === 'cockpit' ? 150 : 180) * s;
    const x = canvas.width - size - 24 * s;
    const y = view === 'cockpit' ? 110 * s : canvas.height - size - 24 * s;
    const toMap = (wx, wz) => [x + (wx / WORLD.size + 0.5) * size, y + (wz / WORLD.size + 0.5) * size];
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.9;
    ctx.drawImage(this.map, x, y, size, size);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = GREEN;
    ctx.strokeRect(x, y, size, size);
    ctx.lineWidth = 3 * s;
    ctx.strokeStyle = '#f4f4f4';
    for (const runway of RUNWAYS) {
      const dir = headingVector(runway.heading);
      const [ax, ay] = toMap(runway.x - (dir.x * runway.length) / 2, runway.z - (dir.z * runway.length) / 2);
      const [bx, by] = toMap(runway.x + (dir.x * runway.length) / 2, runway.z + (dir.z * runway.length) / 2);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.font = `${Math.round(10 * s)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.textAlign = 'center';
    for (const island of ISLANDS) {
      const [ix, iy] = toMap(island.x, island.z + island.radius * 0.95);
      ctx.fillText(island.name, ix, iy);
    }
    if (target) {
      const [tx, ty] = toMap(target.x, target.z);
      ctx.fillStyle = AMBER;
      ctx.beginPath();
      ctx.arc(tx, ty, 4 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    const [px, py] = toMap(flight.position.x, flight.position.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(flight.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -8 * s);
    ctx.lineTo(5 * s, 6 * s);
    ctx.lineTo(0, 3 * s);
    ctx.lineTo(-5 * s, 6 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  /** The panel seen from the pilot's seat: glare shield, lit round gauges and the canopy frame. */
  drawCockpit({ flight }) {
    const { ctx, canvas } = this;
    const s = this.scale;
    const w = canvas.width;
    const h = canvas.height;
    const top = h * 0.66;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1d2026';
    ctx.strokeStyle = '#0c0d10';
    ctx.lineWidth = 26 * s;
    ctx.beginPath();
    ctx.moveTo(w * 0.08, 0);
    ctx.lineTo(w * 0.17, top);
    ctx.moveTo(w * 0.92, 0);
    ctx.lineTo(w * 0.83, top);
    ctx.stroke();
    const panel = ctx.createLinearGradient(0, top, 0, h);
    panel.addColorStop(0, '#2c3038');
    panel.addColorStop(1, '#16181d');
    ctx.fillStyle = panel;
    ctx.beginPath();
    ctx.moveTo(0, top + 30 * s);
    ctx.quadraticCurveTo(w / 2, top - 40 * s, w, top + 30 * s);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
    const radius = Math.min(76 * s, (h - top) * 0.36, w / 15);
    const row = top + (h - top) * 0.52;
    const gauges = [
      ['AIRSPEED', flight.speed * KNOTS, 0, 240, 'KT'],
      ['ATTITUDE'],
      ['ALTIMETER', ((flight.position.y * FEET) % 1000), 0, 1000, `${Math.round(flight.position.y * FEET)} FT`],
      ['HEADING'],
      ['CLIMB', flight.velocity.y * FPM, -2000, 2000, 'FPM'],
      ['FUEL', flight.fuel, 0, AIRCRAFT.fuelCapacity, 'L'],
    ];
    gauges.forEach((gauge, index) => {
      const gx = w / 2 + (index - 2.5) * radius * 2.3;
      this.drawGauge(gx, row, radius, gauge, flight);
    });
    ctx.restore();
  }

  drawGauge(x, y, radius, [label, value, min, max, unit], flight) {
    const { ctx } = this;
    const s = this.scale;
    ctx.save();
    ctx.fillStyle = '#0b0c0e';
    ctx.beginPath();
    ctx.arc(x, y, radius + 6 * s, 0, Math.PI * 2);
    ctx.fill();
    const face = ctx.createRadialGradient(x, y - radius * 0.3, radius * 0.1, x, y, radius);
    face.addColorStop(0, '#2b2a24');
    face.addColorStop(1, '#121210');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,97,0.55)';
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    ctx.fillStyle = AMBER;
    ctx.textAlign = 'center';
    ctx.font = `${Math.round(10 * s)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(label, x, y + radius * 0.55);
    if (label === 'ATTITUDE') this.drawAttitudeFace(x, y, radius, flight);
    else if (label === 'HEADING') this.drawCompassFace(x, y, radius, flight);
    else {
      for (let tick = 0; tick <= 10; tick += 1) {
        const angle = Math.PI * 0.75 + (tick / 10) * Math.PI * 1.5;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(angle) * radius * 0.78, y + Math.sin(angle) * radius * 0.78);
        ctx.lineTo(x + Math.cos(angle) * radius * 0.92, y + Math.sin(angle) * radius * 0.92);
        ctx.stroke();
      }
      const fraction = clamp((value - min) / (max - min), 0, 1);
      const angle = Math.PI * 0.75 + fraction * Math.PI * 1.5;
      ctx.strokeStyle = '#fff3d0';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * radius * 0.82, y + Math.sin(angle) * radius * 0.82);
      ctx.stroke();
      ctx.fillStyle = AMBER;
      ctx.fillText(typeof unit === 'string' && unit.includes('FT') ? unit : `${Math.round(value)} ${unit}`, x, y + radius * 0.32);
    }
    ctx.restore();
  }

  drawAttitudeFace(x, y, radius, flight) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.9, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(-flight.roll);
    const offset = clamp(flight.pitch * radius * 1.6, -radius, radius);
    ctx.fillStyle = '#3a78c2';
    ctx.fillRect(-radius * 2, -radius * 2 + offset, radius * 4, radius * 2);
    ctx.fillStyle = '#7a5530';
    ctx.fillRect(-radius * 2, offset, radius * 4, radius * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-radius, offset);
    ctx.lineTo(radius, offset);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 3 * this.scale;
    ctx.beginPath();
    ctx.moveTo(x - radius * 0.5, y);
    ctx.lineTo(x - radius * 0.15, y);
    ctx.lineTo(x, y + radius * 0.1);
    ctx.lineTo(x + radius * 0.15, y);
    ctx.lineTo(x + radius * 0.5, y);
    ctx.stroke();
  }

  drawCompassFace(x, y, radius, flight) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-flight.heading);
    ctx.fillStyle = AMBER;
    ctx.textAlign = 'center';
    for (let degrees = 0; degrees < 360; degrees += 30) {
      const angle = (degrees * Math.PI) / 180 - Math.PI / 2;
      ctx.save();
      ctx.translate(Math.cos(angle) * radius * 0.7, Math.sin(angle) * radius * 0.7);
      ctx.rotate(angle + Math.PI / 2);
      ctx.fillText(compassLabel(degrees), 0, 0);
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = '#fff3d0';
    ctx.beginPath();
    ctx.moveTo(x, y - radius * 0.45);
    ctx.lineTo(x + radius * 0.12, y + radius * 0.2);
    ctx.lineTo(x - radius * 0.12, y + radius * 0.2);
    ctx.closePath();
    ctx.fill();
  }
}
