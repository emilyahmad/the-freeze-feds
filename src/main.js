import * as THREE from 'three';
import './style.css';
import { IMG_W, IMG_H, setupCamera, buildWalkArea, drawDebug } from './scene.js';
import { Crowd } from './crowd.js';
import { Profile, hud, showScreen } from './ui.js';
import * as sfx from './sfx.js';
import { loadMiiModels } from './mii.js';
import { createFreeze } from './games/freeze.js';
import { createSignal } from './signal.js';
import { installWiiCursor } from './cursor.js';
import { installMacropad } from './macropad.js';

installWiiCursor();

// The shell: renderer, street scene, crowd, layout, pointer and the animation loop. The round itself lives in
// src/games/freeze.js as a mode: update(dt), hover(pointer), down(pointer), move(pointer), up(pointer), stop().
const params = new URLSearchParams(location.search), debug = params.has('debug');
const $ = (s) => document.querySelector(s);
// phones / tablets: no hover, so no look-around drift, a lighter pixel ratio, a little tap slop (freeze.js) and "Tap" wording
const touch = matchMedia('(pointer: coarse)').matches;
const upright = matchMedia('(orientation: portrait) and (pointer: coarse)');   // shows #rotate (style.css); the game waits
if (touch) document.querySelector('#title-how .go-hint').textContent = 'Tap to play!';
// phones: the first tap goes fullscreen and locks the screen sideways where the browser allows it (Android Chrome);
// elsewhere (iOS Safari) the rotate prompt is what keeps it landscape
if (touch) addEventListener('pointerup', async () => {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch { /* not supported: the rotate prompt covers it */ }
}, { once: true });

// ---- renderer + scene ----
const stage = $('#stage'), canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, touch ? 1.5 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = setupCamera();
const hemi = new THREE.HemisphereLight(0xfff6ec, 0x9a93b0, 1.7);
const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(-5, 10, 6);
for (const l of [hemi, sun]) { l.layers.enable(1); scene.add(l); }

/** Body-shaped shadows on the street: the sun casts onto an invisible ground plane that only shows the shadow. */
function castShadows() {
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const middle = new THREE.Vector3(0, 0, -13), half = 23;              // covers the walkable area (≈4–23 m out, ±19 m)
  sun.target.position.copy(middle); scene.add(sun.target);
  sun.position.set(-5, 10, 6).multiplyScalar(3).add(middle);           // same direction as before, so the lighting is unchanged
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 2; sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 90 });
  sun.shadow.camera.updateProjectionMatrix();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 60).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ color: 0x1b1630, opacity: 0.26, depthWrite: false }));
  ground.position.set(0, 0.005, -20); ground.receiveShadow = true; ground.renderOrder = -2;
  scene.add(ground);
}

try { await loadMiiModels(); }            // Mii bodies, heads, hair and hats (public/models)
catch (e) { console.error('Mii models failed to load:', e); }
const area = buildWalkArea(camera);
if (debug) drawDebug(scene, area);
if (!touch) castShadows();                // phones keep just the soft contact shadows, to stay smooth
const crowd = new Crowd(scene, area);
const profile = new Profile(renderer, scene);

// ---- layout: the stage fills the window; the photo is scaled to cover it (cropping the overflow, centred) and
// the camera is given the same crop with setViewOffset, so the 3D people stay lined up with the photo.
// Look-around: the photo is drawn LOOK_OVERSCAN bigger than needed, and the crop drifts toward the cursor
// (photo and camera together, so they stay aligned), like a gentle head turn from the same spot. ----
const LOOK_OVERSCAN = 1.05;   // extra photo scale that gives the crop room to drift
const LOOK_EASE = 3;          // how quickly the view follows the cursor (1/s)
let stageW = 0, stageH = 0, photoScale = 1, cropX = 0, cropY = 0, fullW = 0, fullH = 0;
let lookOn = false;          // held still on the title screen and during the intro zoom; drifts once the round begins
const look = { x: 0, y: 0, tx: 0, ty: 0 };   // current and target, −1..1 across the stage
function layout() {
  stageW = innerWidth; stageH = innerHeight;
  photoScale = Math.max(stageW / IMG_W, stageH / IMG_H) * LOOK_OVERSCAN;
  fullW = IMG_W * photoScale; fullH = IMG_H * photoScale;
  Object.assign(stage.style, { width: stageW + 'px', height: stageH + 'px', left: '0px', top: '0px' });
  $('#photo').style.width = fullW + 'px'; $('#photo').style.height = fullH + 'px';
  applyCrop();
  renderer.setSize(stageW, stageH);
  // the profile phone (and the webcam panel) scale with the window: by its width, capped by its height so the whole
  // phone plus the Freeze button (~56em) still fits on short screens like a phone held sideways
  const sw = Math.min(stageW, stageH * IMG_W / IMG_H);
  stage.style.setProperty('--sw', sw + 'px');
  stage.style.setProperty('--pf', Math.min(sw * 0.0098, stageH / 56) + 'px');
}
function applyCrop() {
  const mx = (fullW - stageW) / 2, my = (fullH - stageH) / 2;
  cropX = mx * (1 + look.x); cropY = my * (1 + look.y);
  $('#photo').style.left = -cropX + 'px'; $('#photo').style.top = -cropY + 'px';
  camera.setViewOffset(fullW, fullH, cropX, cropY, stageW, stageH);
}
function updateLook(dt) {
  if (!lookOn) { look.tx = look.ty = 0; }
  const k = 1 - Math.exp(-LOOK_EASE * dt);
  const dx = (look.tx - look.x) * k, dy = (look.ty - look.y) * k;
  if (Math.abs(dx) + Math.abs(dy) < 1e-5) return;
  look.x += dx; look.y += dy; applyCrop();
}
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;          // a finger dragging isn't looking around
  look.tx = Math.max(-1, Math.min(1, e.clientX / innerWidth * 2 - 1));
  look.ty = Math.max(-1, Math.min(1, e.clientY / innerHeight * 2 - 1));
});
document.documentElement.addEventListener('pointerleave', () => { look.tx = look.ty = 0; });
addEventListener('resize', layout); addEventListener('orientationchange', () => setTimeout(layout, 300)); layout();

// ---- pointer ----
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
let pointer = null;            // {x, y} in stage px, or null when off the stage
function setPointer(e) {
  const r = canvas.getBoundingClientRect();
  pointer = { x: e.clientX - r.left, y: e.clientY - r.top, touch: e.pointerType === 'touch' };
  ndc.set(pointer.x / r.width * 2 - 1, 1 - pointer.y / r.height * 2);
  if (debug) { const d = $('#debug-info'); d.hidden = false; d.textContent = `img px ${Math.round((pointer.x + cropX) / photoScale)}, ${Math.round((pointer.y + cropY) / photoScale)}`; }
}
canvas.addEventListener('pointermove', (e) => { setPointer(e); mode?.move?.(pointer); });
canvas.addEventListener('pointerleave', () => { pointer = null; });
canvas.addEventListener('pointerdown', (e) => {
  setPointer(e);
  try { canvas.setPointerCapture(e.pointerId); } catch { /* fine: drags just stop at the edge */ }
  if (debug) console.log('img px', $('#debug-info').textContent);
  mode?.down(pointer);
});

// a drag (carrying someone by the head) ends on release, wherever the pointer is
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => { setPointer(e); mode?.up?.(pointer); });

// ---- macropad (src/macropad.js) ----
// The pad is a Bluetooth keyboard typing ← → Enter Space. A press switches to pad mode, where the round's selection stands in for the cursor;
// moving the mouse switches back. On the title and over screens the select key presses the visible button.
let padMode = false;
addEventListener('pointermove', (e) => { if (e.movementX || e.movementY) padMode = false; });
installMacropad((btn) => {
  padMode = true;
  if (introBusy) return;
  if (!$('#title-screen').hidden) {
    if (btn === 'select') ($('#title-start').hidden ? $('#title-how') : $('#title-start')).click();
  } else if (!$('#over-screen').hidden) {
    if (btn === 'select') $('#restart').click();
  } else mode?.pad?.(btn);
});

// ---- modes ----
let mode = null;
const ctx = {
  renderer, scene, camera, crowd, profile, raycaster, ndc, canvas, showScreen,
  size: () => ({ w: stageW, h: stageH }),
  usingPad: () => padMode,
  setMode(m) { mode?.stop?.(); mode = m; if (!m) { canvas.className = ''; crowd.setHover(null); } },
};

// ---- start screen → round → over screen ----
// the crossing signal shows WALK during a round and turns back to the red hand when it ends
const signal = createSignal();
function startFreeze() {
  $('#title-screen').hidden = true; lookOn = true; introBusy = false;
  showScreen(null); signal.walk();
  const m = createFreeze(ctx, {
    onEnd: () => { hud.show(false); signal.stop({ blink: true }); },   // the moment the round ends (before any finale)
    onDone: (r) => { overScreen(r); },
  });
  ctx.setMode(m);
  if (debug) window.__game.freeze = m;
}
function overScreen(r) {
  $('#over-title').textContent = r.won ? 'All CEOs frozen! ❄' : "Time's up!";
  const list = (as) => as.map((a) => a.name).join(', ');
  const stats = $('#over-stats'); stats.replaceChildren();
  const line = (html) => { const d = document.createElement('div'); d.innerHTML = html; stats.append(d); return d; };
  line(`You froze <b>${r.caught} of ${r.ceoCount}</b> CEOs` + (r.won ? ` with <b>${Math.ceil(r.timeLeft)} s</b> to spare` : '') + `. Wrong catches: ${r.wrong}`);
  if (r.frozen.length) line('').append(Object.assign(document.createElement('span'), { className: 'names', textContent: `❄ Frozen: ${list(r.frozen)}` }));
  showScreen('over-screen');
}

// START swaps the button for the how-to, still on the title art; clicking that starts the round on the street.
$('#title-start').onclick = () => { sfx.startBeatbox(); $('#title-start').hidden = true; $('#title-how').hidden = false; };
$('#title-how').onclick = () => { if (!introBusy) intro(); };
$('#restart').onclick = startFreeze;
// browsers only allow audio after a gesture: the first click or key anywhere starts it (and keeps the beatbox going)
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(ev, () => { sfx.unlock(); sfx.startBeatbox(); }, { once: true, capture: true });
// the street video autoplays muted; where that's refused (iOS Low Power Mode) the first tap starts it
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { $('#bg').play().catch(() => {}); }, { once: true, capture: true });
$('#sound').onclick = () => { $('#sound').textContent = sfx.toggleMute() ? '🔇' : '🔊'; };
sfx.startBeatbox();

// Intro (after the how-to click): the empty street with the steady orange hand; the photo zooms in on the crossing
// signal, it turns to WALK and starts ticking, the view zooms back out and the crowd floods in (the round starts).
// ?debug skips it. The crowd only spawns once the round starts (crowd.reset() in the round).
const INTRO = { wait: 0.8, zoomIn: 1.6, red: 0.9, walk: 1.2, zoomOut: 1.4, beat: 0.3 };   // seconds, in order
const INTRO_ZOOM = 3;                    // how far the photo zooms in on the signal
let introBusy = false;
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
/** Zoom the photo so the signal's face is centred at `zoom`× (clamped so the photo still covers the stage). */
function signalZoom(zoom) {
  const photo = $('#photo'), pr = photo.getBoundingClientRect(), sr = $('#ws-face').getBoundingClientRect();
  const lx = sr.left + sr.width / 2 - pr.left, ly = sr.top + sr.height / 2 - pr.top;   // signal centre, in photo px
  const left = -cropX, top = -cropY, fullW = pr.width, fullH = pr.height;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const tx = clamp(stageW / 2 - left - zoom * lx, stageW - left - zoom * fullW, -left);
  const ty = clamp(stageH / 2 - top - zoom * ly, stageH - top - zoom * fullH, -top);
  return `translate(${tx}px, ${ty}px) scale(${zoom})`;
}
function zoomPhoto(from, to, secs) {
  const anim = $('#photo').animate([{ transform: from }, { transform: to }],
    { duration: secs * 1000, easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'forwards' });
  return anim.finished.then(() => anim);
}
async function intro() {
  introBusy = true;
  $('#title-screen').hidden = true; signal.stop();
  sfx.unlock();                                    // the click that got here counts as the gesture, so the tick can play
  $('#photo').style.transformOrigin = '0 0';
  await sleep(INTRO.wait);
  const close = signalZoom(INTRO_ZOOM);
  await zoomPhoto('none', close, INTRO.zoomIn);
  await sleep(INTRO.red);
  signal.walk();                                   // WALK man + the ticking
  await sleep(INTRO.walk);
  (await zoomPhoto(close, 'none', INTRO.zoomOut)).cancel();   // back to normal; drop the animation so layout() owns the photo again
  await sleep(INTRO.beat);
  startFreeze();
}

// ?debug skips the title screen and the intro; window.__game is for tuning from the console
if (debug) { window.__game = { crowd, camera, THREE, ctx, get mode() { return mode; } }; startFreeze(); }

// ---- keeping it smooth: if frames stay slow for a couple of seconds, draw the 3D crowd at a lower resolution
// (one step at a time, never below MIN_RATIO; the photo and the interface stay sharp) ----
const MIN_RATIO = 1, SLOW_FRAME = 1 / 45, WINDOW = 2;   // s of frames averaged
let spent = 0, frames = 0;
function watchFrameRate(dt) {
  if (dt > 0.25) { spent = frames = 0; return; }         // a hidden tab or a one-off stall says nothing
  spent += dt; frames++;
  if (spent < WINDOW) return;
  if (spent / frames > SLOW_FRAME && pixelRatio > MIN_RATIO) {
    pixelRatio = Math.max(MIN_RATIO, pixelRatio - 0.25);
    renderer.setPixelRatio(pixelRatio); renderer.setSize(stageW, stageH);
  }
  spent = frames = 0;
}

// ---- loop ----
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const real = clock.getDelta(), dt = Math.min(real, 0.05);
  if (upright.matches) return;               // phone held upright: everything waits behind the rotate prompt
  watchFrameRate(real);
  updateLook(dt);
  if (!mode?.pauseCrowd) crowd.update(dt);   // the crowd keeps walking behind the menus too
  // background chatter follows how many people are on the street (not still walking in, not frozen; it fades as
  // they walk off at the end of a round)
  sfx.crowdLevel(crowd.total ? crowd.agents.filter((a) => !a.entering && !a.frozen).length / crowd.total : 0);
  mode?.update(dt);
  if (!mode?.render?.()) renderer.render(scene, camera);
  if (mode) mode.hover(pointer);
  else { canvas.className = ''; crowd.setHover(null); }
});
