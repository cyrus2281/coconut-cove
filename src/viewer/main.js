// The /components viewer: every piece of the island, one at a time, on a
// lit turntable with its poses on buttons. No island here, no player, no
// weather; just the assets, so their looks can be judged fast. Animals come
// from registry.js, everything else from props.js — a few props (the fig,
// the campfire, the pond) bring a patch of their own ground with them.
//
// The rail is a search box over a tree of habitats; catalog.js owns both, and
// this file only draws what it hands over. What you are looking at lives in
// the URL hash (#gull, or #gull:seed once you have rerolled), so a specimen
// survives a reload and can be pasted to someone else.
//
// The audio section is the odd one out: those entries have nothing to render,
// so they swap the stage for a panel and hand off to tracks.js.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { uniforms } from '../core/env.js';
import { mulberry32 } from '../core/rng.js';
import { uwPatch } from '../world/underwater.js';
import { ITEMS, TREE, BY_ID, search } from './catalog.js';
import { audioStudio } from './tracks.js';

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.01, 200);
camera.position.set(1.6, 1.2, 2.2);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxDistance = 40;

// ---- lights ----
const key = new THREE.DirectionalLight(0xfff1da, 2.4);
key.position.set(4, 6, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -4; key.shadow.camera.right = 4;
key.shadow.camera.top = 4; key.shadow.camera.bottom = -4;
key.shadow.camera.far = 30;
key.shadow.bias = -0.0004;
scene.add(key);

const rim = new THREE.DirectionalLight(0xcfe4f2, 0.9);
rim.position.set(-4, 3, -4);
scene.add(rim);

const hemi = new THREE.HemisphereLight(0xbfd9ea, 0xd9c9a3, 0.85);
scene.add(hemi);

// ---- stage ----
const stage = new THREE.Group(); // spins when the turntable is on
scene.add(stage);

// both floors are built at 10m and scaled to fit the specimen
const beachFloor = new THREE.Mesh(
  new THREE.CircleGeometry(10, 56).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xd8c9a3, roughness: 1 })
);
beachFloor.receiveShadow = true;
scene.add(beachFloor);

const seaFloor = new THREE.Mesh(
  new THREE.CircleGeometry(10, 56).rotateX(-Math.PI / 2),
  uwPatch(new THREE.MeshStandardMaterial({ color: 0xb9ac83, roughness: 1 }), 'viewer-floor')
);
seaFloor.receiveShadow = true;
seaFloor.visible = false;
scene.add(seaFloor);

const grid = new THREE.GridHelper(4, 8, 0x88a0aa, 0x536770);
grid.material.transparent = true;
grid.material.opacity = 0.4;
grid.position.y = 0.002;
grid.visible = false;
scene.add(grid);

// ---- environments ----
// beach: warm sun, sand, open sky. water: teal fog, caustic light on the
// floor (uTide raised so the shared underwater shader wakes up). night
// flips the shared uniforms so glow effects (jelly) can be judged.
const ENVS = {
  beach: {
    bg: new THREE.Color(0x9ec4d8), fog: null,
    hemi: [0xbfd9ea, 0xd9c9a3, 0.85], key: 2.4, rim: 0.9,
    tide: -10, fogColor: new THREE.Color(0.70, 0.80, 0.89), fogDensity: 0.0004,
  },
  water: {
    bg: new THREE.Color(0x0d4358), fog: [0x0d4358, 0.045],
    hemi: [0xaadcee, 0x2a4a50, 0.9], key: 2.2, rim: 0.55,
    tide: 4, fogColor: new THREE.Color(0.16, 0.42, 0.5), fogDensity: 0.045,
  },
};

function updateFloors() {
  beachFloor.visible = !state.ownGround && state.env === 'beach';
  seaFloor.visible = !state.ownGround && state.env === 'water';
}

const DEFAULT_VIEWER_SEED = 2281;

const state = {
  env: 'beach',
  ownGround: false,
  night: false,
  entry: null,
  view: null,     // { object, anims, state, tick, dispose?: fn | disposable[] }
  animId: null,
  seed: DEFAULT_VIEWER_SEED,
  turntable: false,
  wireframe: false,
  speed: 1,
  touchedMats: new Set(),
};

function applyEnv() {
  const e = ENVS[state.env];
  const nightK = state.night ? 1 : 0;
  scene.background = e.bg.clone().multiplyScalar(state.night ? 0.14 : 1);
  scene.fog = e.fog ? new THREE.FogExp2(
    new THREE.Color(e.fog[0]).multiplyScalar(state.night ? 0.18 : 1), e.fog[1]) : null;
  hemi.color.set(e.hemi[0]);
  hemi.groundColor.set(e.hemi[1]);
  hemi.intensity = e.hemi[2] * (state.night ? 0.25 : 1);
  key.intensity = e.key * (state.night ? 0.12 : 1);
  rim.intensity = e.rim * (state.night ? 0.4 : 1);
  updateFloors();
  uniforms.uTide.value = e.tide;
  uniforms.uSunI.value = state.night ? 0.1 : 1;
  uniforms.uNightF.value = nightK;
  uniforms.uFogColor.value.copy(e.fogColor).multiplyScalar(state.night ? 0.2 : 1);
  uniforms.uFogDensity.value = e.fogDensity;
  document.querySelectorAll('#envRow [data-env]').forEach((b) => {
    b.classList.toggle('on', b.dataset.env === state.env);
  });
  nightBtn.classList.toggle('on', state.night);
}

// A pose can declare it needs night (the volcano's restless night only reads
// as fire against a dark sky). It borrows the night switch rather than a
// second dimmer: uNightF is what the props and the studio both grade off, so
// setting it here darkens the stage exactly as the button does. Any pose
// that doesn't ask hands the stage back to whatever the button says — and
// the button itself, pressed after, always has the last word.
function applyPoseEnv() {
  const anims = state.view ? state.view.anims : null;
  const a = anims && anims.find((x) => x.id === state.animId);
  const wantNight = a && a.night !== undefined ? a.night : state.night;
  uniforms.uNightF.value = wantNight ? 1 : 0;
}

// The studio answers the shared weather uniforms the way the island does:
// gloom dims the lights, mist milks the backdrop, a lightning flash blows
// both out for a beat. Runs every frame so the weather dioramas (and the
// campfire's squall pose) read under the sky they claim.
const _bg = new THREE.Color(), _milk = new THREE.Color();
const _day = new THREE.Color(0xfff1da), _moon = new THREE.Color(0xa8c4e0);
function gradeWeather() {
  const e = ENVS[state.env];
  const storm = uniforms.uStorm.value;
  const fogW = uniforms.uFogW.value;
  const flash = Math.min(uniforms.uFlash.value, 1.2);
  // read the dark off the shared uniform, not off the button: a pose that
  // brings its own night (the restless volcano) then dims the stage too
  const nightF = uniforms.uNightF.value;
  const gloom = (1 - 0.55 * storm) * (1 - 0.22 * fogW);
  key.intensity = e.key * (1 - 0.88 * nightF) * gloom + flash * 1.6;
  key.color.copy(_day).lerp(_moon, nightF);
  hemi.intensity = e.hemi[2] * (1 - 0.75 * nightF) * (1 - 0.35 * storm) + flash * 1.2;
  if (scene.background && scene.background.isColor) {
    _bg.copy(e.bg).multiplyScalar(1 - 0.86 * nightF);
    const lum = _bg.r * 0.3 + _bg.g * 0.5 + _bg.b * 0.2;
    _milk.setRGB(lum * 0.72, lum * 0.75, lum * 0.78);
    _bg.lerp(_milk, storm * 0.75);                          // the gray lid
    _milk.setRGB(0.8, 0.83, 0.86).multiplyScalar(1 - 0.84 * nightF);
    _bg.lerp(_milk, fogW * 0.85);                           // the sea mist
    if (flash > 0.01) _bg.lerp(_milk.setScalar(1), flash * 0.25);
    scene.background.copy(_bg);
  }
}

// ---- creature loading ----
// A view's optional `dispose` is either a teardown function or a list of
// resources (geometries, materials) the object tree below doesn't reach.
// Both shapes are in use, and calling the list would throw, so normalise.
function releaseView(dispose) {
  if (typeof dispose === 'function') dispose();
  else for (const r of [].concat(dispose ?? [])) r?.dispose?.();
}

function disposeView() {
  if (!state.view) return;
  releaseView(state.view.dispose);
  const shared = !!state.entry.shared;
  state.view.object.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && !shared) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose();
        m.dispose();
      }
    }
  });
  stage.remove(state.view.object);
  state.view = null;
}

function frameObject(object) {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return 1;
  const center = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 0.08);
  controls.target.copy(center);
  const dir = new THREE.Vector3(0.55, 0.35, 1).normalize();
  camera.position.copy(center).addScaledVector(dir, r * 2.8 + 0.15);
  camera.near = Math.max(r / 50, 0.005);
  camera.far = Math.max(200, r * 60);
  camera.updateProjectionMatrix();
  controls.maxDistance = Math.max(40, r * 14);
  controls.update();
  return r;
}

// A shell sits on a couple of metres of sand, a palm on ten, a volcano on
// nothing at all: floor, grid and shadow frustum all follow the specimen.
function fitStudio(r) {
  const floorK = THREE.MathUtils.clamp(r / 4, 0.22, 30);
  beachFloor.scale.setScalar(floorK);
  seaFloor.scale.setScalar(floorK);
  grid.scale.setScalar(THREE.MathUtils.clamp(r / 1.6, 0.15, 12));

  // past a certain size a 2048 map over the whole subject is mush, and the
  // props that big (the volcano, the far islands) cast nothing worth seeing
  key.castShadow = r <= 40;
  const s = Math.max(r * 1.6, 1);
  key.position.set(4, 6, 3).normalize().multiplyScalar(Math.max(r * 3, 8));
  key.shadow.camera.left = -s; key.shadow.camera.right = s;
  key.shadow.camera.top = s; key.shadow.camera.bottom = -s;
  key.shadow.camera.far = Math.max(r * 9, 30);
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.0004 * Math.max(1, r / 2);
  rim.position.set(-4, 3, -4).normalize().multiplyScalar(Math.max(r * 3, 8));
}

function setWireframe(on) {
  if (!state.view) return;
  state.view.object.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      m.wireframe = on;
      state.touchedMats.add(m);
    }
  });
}

// ---- deep links ----
// #gull, or #gull:1f3a9c2b when a reroll has moved off the default seed. A
// link is the only way to hand someone the exact specimen you are looking at,
// and it survives the reload you do fifty times while tuning an asset.
function writeHash() {
  if (!state.entry) return;
  const seed = state.seed === DEFAULT_VIEWER_SEED ? '' : ':' + state.seed.toString(16);
  history.replaceState(null, '', '#' + state.entry.id + seed);
}

function readHash() {
  const raw = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (!raw) return null;
  const [id, seed] = raw.split(':');
  const item = BY_ID.get(id);
  if (!item) return null;
  const n = seed ? parseInt(seed, 16) : NaN;
  return { entry: item.entry, seed: Number.isFinite(n) ? n >>> 0 : null };
}

// replaceState never fires hashchange, so anything arriving here came from
// outside: a pasted link, the back button, someone editing the bar. The seed
// counts as part of the address — the same entry on another seed is a
// different specimen, and reloading it is the whole point of sharing one.
window.addEventListener('hashchange', () => {
  const want = readHash();
  if (!want) return;
  const seed = want.seed ?? DEFAULT_VIEWER_SEED;
  if (want.entry === state.entry && seed === state.seed) return;
  state.seed = seed;
  loadCreature(want.entry);
});

function loadCreature(entry, { reseed = false } = {}) {
  // wireframe is a per-material flag: clear it off shared materials first
  for (const m of state.touchedMats) m.wireframe = false;
  state.touchedMats.clear();
  disposeView();
  audioStudio.leave();

  // poses drive the shared weather uniforms (wind bends the palms, a squall
  // beats the campfire down), so hand the next specimen a calm day
  uniforms.uWindAmp.value = 1;
  uniforms.uStorm.value = 0;
  uniforms.uRain.value = 0;
  uniforms.uRainWet.value = 0;
  uniforms.uFogW.value = 0;
  uniforms.uFlash.value = 0;
  uniforms.uVent.value = 0;

  state.entry = entry;

  // nothing to build, frame or light: the track plays into the audio panel
  if (entry.kind === 'audio') {
    state.animId = audioStudio.enter(entry);
    renderAnimButtons();
    syncRail();
    return;
  }

  if (reseed) state.seed = (Math.random() * 0xffffffff) >>> 0;
  const rand = mulberry32(state.seed ^ entry.id.length * 2654435761);
  const view = entry.build(rand);
  state.view = view;
  state.animId = view.state.anim;
  stage.add(view.object);
  stage.rotation.y = 0;

  // creatures cast shadows in the studio (skip see-through materials, a
  // butterfly quad would throw a solid rectangle otherwise)
  view.object.traverse((o) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (!mats.some((m) => m.transparent)) o.castShadow = true;
    }
  });

  if (state.env !== entry.env) {
    state.env = entry.env;
  }
  applyEnv();
  applyPoseEnv(); // …and the pose it opens on may want the dark
  // a prop that carries its own ground (a dune, a pond basin, open sea)
  // stands on that instead of the studio's flat disc
  state.ownGround = view.floor === false;
  updateFloors();
  if (state.wireframe) setWireframe(true);

  // settle one tick so the pose is right before framing the camera
  view.tick(uniforms.uTime.value, 1 / 60);
  stage.updateMatrixWorld(true);
  // props framed on the prop itself, not on the patch of island under it
  fitStudio(frameObject(view.focus ?? view.object));

  renderAnimButtons();
  syncRail();
  updateStatsSoon = 0.1;
}

// after a load: the rail redraws, the URL catches up, and the newly active
// button is scrolled into view (it may be off-screen after a jump from search
// or a deep link). A specimen inside a shut group opens it — a rail that
// can't show you where you are is worse than one you have to re-shut.
function syncRail() {
  shut.delete(BY_ID.get(state.entry.id).group.id);
  saveShut();
  renderList();
  writeHash();
  revealInRail(rail.buttons.get(state.entry.id));
}

// ---- the rail ----
// Two modes on the same element. Empty search: the catalog tree, groups you
// can shut so a long list stays walkable. Anything typed: a flat ranked list,
// each hit wearing the group and section it came from, because "urchin" is
// only useful if you can see it lives on the sea floor.

const railEl = document.getElementById('rail');
const listEl = document.getElementById('list');
const searchEl = document.getElementById('search');
const countEl = document.getElementById('count');

const SHUT_KEY = 'beach.viewer.shutGroups';
const shut = new Set(readShut());
function readShut() {
  try { return JSON.parse(localStorage.getItem(SHUT_KEY)) ?? []; } catch { return []; }
}
function saveShut() {
  try { localStorage.setItem(SHUT_KEY, JSON.stringify([...shut])); } catch { /* private mode */ }
}

const rail = {
  query: '',
  hits: ITEMS.map((item) => ({ item, score: 0 })),  // what search() returned
  cursor: 0,        // the keyboard cursor, an index into `hits`
  buttons: new Map(), // entry id -> button, for the ones currently drawn
};

// the query's terms, marked up inside a label so you can see why it matched
function highlight(text, terms) {
  if (!terms.length) return document.createTextNode(text);
  const frag = document.createDocumentFragment();
  const low = text.toLowerCase();
  const spans = [];
  for (const t of terms) {
    for (let i = low.indexOf(t); i >= 0; i = low.indexOf(t, i + 1)) spans.push([i, i + t.length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let at = 0;
  for (const [from, to] of spans) {
    if (from < at) continue;
    if (from > at) frag.appendChild(document.createTextNode(text.slice(at, from)));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(from, to);
    frag.appendChild(mark);
    at = to;
  }
  if (at < text.length) frag.appendChild(document.createTextNode(text.slice(at)));
  return frag;
}

function entryButton(item, { terms = [], where = null } = {}) {
  const b = document.createElement('button');
  b.className = 'creature' + (state.entry === item.entry ? ' active' : '');
  b.appendChild(highlight(item.entry.label, terms));
  if (where) {
    const w = document.createElement('span');
    w.className = 'where';
    w.textContent = where;
    b.appendChild(w);
  }
  b.addEventListener('click', () => {
    rail.cursor = rail.hits.findIndex((h) => h.item === item);
    loadCreature(item.entry);
  });
  rail.buttons.set(item.entry.id, b);
  return b;
}

function renderList() {
  listEl.innerHTML = '';
  rail.buttons.clear();
  const terms = rail.query.toLowerCase().split(/\s+/).filter(Boolean);
  railEl.classList.toggle('filtering', !!terms.length);

  if (terms.length) {
    countEl.textContent = rail.hits.length
      ? `${rail.hits.length} of ${ITEMS.length}`
      : '';
    if (!rail.hits.length) {
      const p = document.createElement('div');
      p.className = 'empty';
      p.textContent = `nothing matches “${rail.query}”`;
      listEl.appendChild(p);
      return;
    }
    for (const { item } of rail.hits) {
      listEl.appendChild(entryButton(item, {
        terms, where: item.sectionLabel ?? item.group.label,
      }));
    }
    markCursor();
    return;
  }

  countEl.textContent = `${ITEMS.length} components`;
  for (const group of TREE) {
    const h = document.createElement('button');
    h.className = 'group' + (shut.has(group.id) ? ' shut' : '');
    h.innerHTML = '<span class="caret">▾</span>';
    h.appendChild(document.createTextNode(group.label));
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = group.count;
    h.appendChild(n);
    h.addEventListener('click', () => {
      shut.has(group.id) ? shut.delete(group.id) : shut.add(group.id);
      saveShut();
      renderList();
    });
    listEl.appendChild(h);
    if (shut.has(group.id)) continue;
    for (const section of group.sections) {
      // a group with one unnamed section (weather) needs no sub-header
      if (section.label) {
        const sh = document.createElement('div');
        sh.className = 'section';
        sh.textContent = section.label;
        listEl.appendChild(sh);
      }
      for (const item of section.items) listEl.appendChild(entryButton(item));
    }
  }
  markCursor();
}

// Scroll a rail button into view, but only if it isn't already: nudging a
// list that doesn't need it drags the group header off the top. Measured a
// frame late, because the first load runs before the flex rail has a height
// and every button would read as below the fold.
let revealPending = null;
function revealInRail(button) {
  if (!button) return;
  const first = !revealPending;
  revealPending = button;
  if (!first) return;
  requestAnimationFrame(() => {
    const target = revealPending;
    revealPending = null;
    if (!target.isConnected) return;
    const b = target.getBoundingClientRect(), l = listEl.getBoundingClientRect();
    if (b.top < l.top) listEl.scrollTop -= l.top - b.top + 4;
    else if (b.bottom > l.bottom) listEl.scrollTop += b.bottom - l.bottom + 4;
  });
}

// The cursor only shows while searching; out in the tree the loaded specimen
// is the cursor, so there is never a second highlight to explain.
function markCursor() {
  for (const b of rail.buttons.values()) b.classList.remove('cursor');
  if (!rail.query) return;
  const hit = rail.hits[rail.cursor];
  const b = hit && rail.buttons.get(hit.item.entry.id);
  if (b && state.entry !== hit.item.entry) b.classList.add('cursor');
  revealInRail(b);
}

function runSearch(query) {
  rail.query = query;
  rail.hits = search(query);
  // keep the cursor on the loaded entry when it survives the filter
  const at = rail.hits.findIndex((h) => h.item.entry === state.entry);
  rail.cursor = at >= 0 ? at : 0;
  renderList();
}

searchEl.addEventListener('input', () => runSearch(searchEl.value));
document.getElementById('searchClear').addEventListener('click', () => {
  searchEl.value = '';
  runSearch('');
  searchEl.focus();
});

// ↑/↓ walk the list from anywhere; while searching they move the cursor and
// Enter commits, so you can type, glance, and step without leaving the box.
function stepCursor(delta) {
  if (!rail.hits.length) return;
  if (rail.query) {
    rail.cursor = (rail.cursor + delta + rail.hits.length) % rail.hits.length;
    markCursor();
    return;
  }
  const at = rail.hits.findIndex((h) => h.item.entry === state.entry);
  const next = rail.hits[(at + delta + rail.hits.length) % rail.hits.length];
  loadCreature(next.item.entry);
}

const animRow = document.getElementById('animRow');
const animLabel = animRow.querySelector('.chipLabel');
function renderAnimButtons() {
  animRow.querySelectorAll('button').forEach((b) => b.remove());
  // an audio track's poses are the world conditions that drive it (where you
  // stand, how hard it blows), so they ride the same chip row as a pose
  const audio = !!state.entry && state.entry.kind === 'audio';
  const anims = audio ? state.entry.anims : state.view ? state.view.anims : [];
  animLabel.style.display = anims.length ? '' : 'none';
  for (const a of anims) {
    const b = document.createElement('button');
    b.className = 'chip' + (state.animId === a.id ? ' on' : '');
    b.textContent = a.label;
    b.addEventListener('click', () => {
      state.animId = a.id;
      if (audio) audioStudio.setPose(a.id);
      else { state.view.state.anim = a.id; applyPoseEnv(); }
      renderAnimButtons();
    });
    animRow.appendChild(b);
  }
}

document.querySelectorAll('#envRow [data-env]').forEach((b) => {
  b.addEventListener('click', () => {
    state.env = b.dataset.env;
    applyEnv();
  });
});
const nightBtn = document.getElementById('nightBtn');
nightBtn.addEventListener('click', () => {
  state.night = !state.night;
  applyEnv();
});

const turnBtn = document.getElementById('turnBtn');
turnBtn.addEventListener('click', () => {
  state.turntable = !state.turntable;
  turnBtn.classList.toggle('on', state.turntable);
});
const wireBtn = document.getElementById('wireBtn');
wireBtn.addEventListener('click', () => {
  state.wireframe = !state.wireframe;
  wireBtn.classList.toggle('on', state.wireframe);
  setWireframe(state.wireframe);
});
const gridBtn = document.getElementById('gridBtn');
gridBtn.addEventListener('click', () => {
  grid.visible = !grid.visible;
  gridBtn.classList.toggle('on', grid.visible);
});
const rerollBtn = document.getElementById('rerollBtn');
rerollBtn.addEventListener('click', () => {
  if (state.entry) loadCreature(state.entry, { reseed: true });
});
const speedEl = document.getElementById('speed');
const speedVal = document.getElementById('speedVal');
speedEl.addEventListener('input', () => {
  state.speed = parseFloat(speedEl.value);
  speedVal.textContent = state.speed.toFixed(2).replace(/0$/, '') + 'x';
});

// ---- keyboard ----
// The viewer is a thing you flick through, so the whole rail is reachable
// without the mouse: / to search, arrows to step, digits for poses, and the
// same letters the buttons carry for the studio toggles.
const keysEl = document.getElementById('keys');
const keysBtn = document.getElementById('keysBtn');
function toggleKeys(on = !keysEl.classList.contains('on')) {
  keysEl.classList.toggle('on', on);
  keysBtn.classList.toggle('on', on);
}
keysBtn.addEventListener('click', () => toggleKeys());
keysEl.addEventListener('click', () => toggleKeys(false));

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = e.target === searchEl;
  // the speed and volume sliders answer to arrows and digits themselves; only
  // the search box shares its keys with the rail
  if (!typing && (e.target.tagName === 'INPUT' || e.target.isContentEditable)) return;

  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    stepCursor(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (typing) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const hit = rail.hits[rail.cursor];
      if (hit) loadCreature(hit.item.entry);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (searchEl.value) { searchEl.value = ''; runSearch(''); } else searchEl.blur();
    }
    return;
  }
  if (e.key === 'Escape') { toggleKeys(false); return; }
  if (e.key === '/') { e.preventDefault(); searchEl.focus(); searchEl.select(); return; }
  if (e.key === '?') { toggleKeys(); return; }

  // a digit picks the nth pose off the chip row
  if (e.key >= '1' && e.key <= '9') {
    const anims = state.entry?.kind === 'audio' ? state.entry.anims : state.view?.anims;
    const a = anims?.[+e.key - 1];
    if (a) {
      state.animId = a.id;
      if (state.entry.kind === 'audio') audioStudio.setPose(a.id);
      else { state.view.state.anim = a.id; applyPoseEnv(); }
      renderAnimButtons();
    }
    return;
  }
  const hit = { t: turnBtn, w: wireBtn, g: gridBtn, r: rerollBtn, n: nightBtn }[e.key];
  if (hit) hit.click();
});

// ---- stats ----
const statsEl = document.getElementById('stats');
let fpsEMA = 60;
let updateStatsSoon = 0;
function updateStats() {
  const info = renderer.info.render;
  statsEl.innerHTML = `${Math.round(fpsEMA)} fps · ${info.calls} calls<br/>`
    + `${info.triangles.toLocaleString()} triangles<br/>`
    + `<span class="dim">seed ${state.seed.toString(16)}</span>`;
}

// ---- frame loop ----
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const dt = rawDt * state.speed;
  uniforms.uTime.value += dt;
  fpsEMA = fpsEMA * 0.95 + (rawDt > 0 ? 1 / rawDt : 60) * 0.05;

  if (state.view) state.view.tick(uniforms.uTime.value, dt);
  if (audioStudio.active) audioStudio.tick(uniforms.uTime.value);
  if (state.turntable) stage.rotation.y += rawDt * 0.5;
  controls.update();
  gradeWeather();
  // the stage is hidden behind the audio panel; don't pay to draw it
  if (!audioStudio.active) renderer.render(scene, camera);

  updateStatsSoon -= rawDt;
  if (updateStatsSoon <= 0) {
    updateStatsSoon = 0.5;
    updateStats();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- go ----
const opening = readHash();
if (opening?.seed != null) state.seed = opening.seed;
runSearch('');
loadCreature(opening?.entry ?? ITEMS[0].entry);

// debug hooks for tooling/screenshots: pick a creature by id, set a pose,
// orbit the camera by angles
window.__viewer = {
  state, camera, controls, audio: audioStudio, renderer, scene,
  // one-shot frame grab that works even when the tab isn't compositing
  snap(q = 0.85) {
    controls.update();
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', q);
  },
  load(id) {
    const entry = BY_ID.get(id)?.entry;
    if (entry) loadCreature(entry);
    return entry ? entry.label : 'unknown id';
  },
  // the flat rail order, and the search behind the box, for scripted sweeps
  items: () => ITEMS.map((it) => ({
    id: it.entry.id, label: it.entry.label,
    group: it.group.label, section: it.sectionLabel,
  })),
  search: (q) => search(q).map((h) => h.item.entry.id),
  pose(id, settle = true) {
    if (state.entry && state.entry.kind === 'audio') {
      state.animId = id;
      audioStudio.setPose(id);
      renderAnimButtons();
      return;
    }
    if (!state.view) return;
    state.animId = id;
    state.view.state.anim = id;
    applyPoseEnv();
    renderAnimButtons();
    // fast-forward the eased transitions so screenshots catch the settled
    // pose even when the tab's animation loop is throttled
    if (settle) {
      for (let i = 0; i < 30; i++) state.view.tick(uniforms.uTime.value + i * 0.12, 0.12);
    }
  },
  play() { audioStudio.entry && audioStudio.entry.shot ? audioStudio.trigger() : audioStudio.play(); },
  stop() { audioStudio.stop(); },
  track() { return audioStudio.info(); },
  orbit(azimuth = 0.6, polar = 1.2, dist = null) {
    const r = dist ?? camera.position.distanceTo(controls.target);
    camera.position.set(
      controls.target.x + r * Math.sin(polar) * Math.cos(azimuth),
      controls.target.y + r * Math.cos(polar),
      controls.target.z + r * Math.sin(polar) * Math.sin(azimuth)
    );
    controls.update();
  },
};
