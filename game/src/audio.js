// Engine, wind and cockpit sounds, synthesised with Web Audio so the game ships no sound files.
// Nothing plays until the player's first key or click, as browsers require.

export class FlightAudio {
  constructor() {
    this.context = null;
    this.muted = false;
  }

  /** Build the sound graph on the first user gesture. */
  wake() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume();
      return;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const ctx = new Context();
    this.context = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineLow = ctx.createOscillator();
    this.engineLow.type = 'sawtooth';
    this.engineHigh = ctx.createOscillator();
    this.engineHigh.type = 'square';
    this.engineLow.connect(this.engineFilter);
    const highGain = ctx.createGain();
    highGain.gain.value = 0.25;
    this.engineHigh.connect(highGain).connect(this.engineFilter);
    this.engineLow.start();
    this.engineHigh.start();

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) data[index] = Math.random() * 2 - 1;
    this.noise = noise;
    const wind = ctx.createBufferSource();
    wind.buffer = noise;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();

    this.horn = ctx.createOscillator();
    this.horn.type = 'square';
    this.horn.frequency.value = 430;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain).connect(this.master);
    this.horn.start();
  }

  /** Follow the aircraft: engine pitch with throttle, rush of air with speed, stall horn. */
  update(flight, active) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const running = active && !flight.crashed && flight.fuel > 0;
    const rpm = running ? 0.25 + flight.throttle * 0.75 : 0;
    this.engineLow.frequency.setTargetAtTime(38 + rpm * 74, now, 0.08);
    this.engineHigh.frequency.setTargetAtTime(76 + rpm * 148, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(220 + rpm * 900, now, 0.1);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : rpm * 0.16, now, 0.1);
    const rush = active && !flight.crashed ? Math.min(1, flight.speed / 110) : 0;
    this.windFilter.frequency.setTargetAtTime(400 + rush * 1600, now, 0.2);
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : rush * rush * 0.22, now, 0.2);
    const horn = active && flight.stalled && !flight.onGround && !flight.crashed;
    this.hornGain.gain.setTargetAtTime(this.muted || !horn ? 0 : 0.035, now, 0.03);
  }

  /** A bright two-note ping for a ring or a good drop. */
  chime() {
    if (!this.context || this.muted) return;
    const now = this.context.currentTime;
    [880, 1320].forEach((frequency, index) => {
      const tone = this.context.createOscillator();
      const gain = this.context.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + index * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.18, now + index * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.09 + 0.5);
      tone.connect(gain).connect(this.master);
      tone.start(now + index * 0.09);
      tone.stop(now + index * 0.09 + 0.6);
    });
  }

  /** A rumble of noise for a touchdown (soft) or a crash (loud). */
  thump(strength) {
    if (!this.context || this.muted) return;
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 200 + strength * 900;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.1 + strength * 0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3 + strength * 1.4);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now);
    source.stop(now + 2);
  }

  toggleMute() {
    this.muted = !this.muted;
  }
}
