// Entry point: wire the page's canvases and menus to the game, then either run it or, with
// ?shot=<scene>, stage one screenshot scene and mark the page ready for the capture.
import { Game } from './game.js';
import { Ui } from './ui.js';
import { stageShot } from './shots.js';
import { TouchControls, goFullscreenOnce, isTouchDevice } from './touch.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const ui = new Ui(document.body);
const game = new Game({
  canvas: document.querySelector('#world'),
  hudCanvas: document.querySelector('#hud'),
  ui,
  preserve: Boolean(shot),
});

ui.onStart = (index) => game.startMission(index);
ui.onRetry = () => game.startMission(game.selected);
ui.onMenu = () => game.showTitle();
ui.onResume = () => game.pause(false);
ui.onRestart = () => game.startMission(game.selected);
window.addEventListener('pointerdown', () => game.audio.wake(), { once: true });
window.addEventListener('keydown', () => game.audio.wake(), { once: true });

if (!shot && isTouchDevice()) {
  game.touch = new TouchControls(game.input);
  game.hud.compact = true;
  goFullscreenOnce();
}

if (shot) {
  stageShot(game, shot);
  document.body.dataset.ready = 'true';
} else {
  game.run();
}

// Installable to the home screen: cache the game for offline play (only over http(s), never in a shot).
if (!shot && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
