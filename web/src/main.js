import wholeCrown from '../../under-one-crown.png';
import beneathBoughs from '../../beneath-the-boughs.png';
import { createViewer } from './viewer.js';

const canvas = document.querySelector('#scene');
const stage = document.querySelector('#stage');
const status = document.querySelector('#status');
const reference = document.querySelector('#reference');
const lighting = document.querySelector('#lighting');
const hint = document.querySelector('#hint');
const cameras = [...document.querySelectorAll('[data-shot]')];
const references = [wholeCrown, beneathBoughs];
const query = new URLSearchParams(location.search);
document.body.classList.toggle('clean', query.has('clean'));

let index = query.get('view') === 'boughs' ? 1 : 0;
let baked = query.get('lighting') !== 'live';
let viewer;

function showPhoto() {
  reference.src = references[index];
  reference.alt = `Original Cycles render: ${cameras[index].textContent}`;
}

function selectShot(next) {
  index = next;
  for (const [shot, button] of cameras.entries()) button.setAttribute('aria-pressed', String(shot === index));
  viewer?.selectView(index);
  if (!reference.hidden) showPhoto();
}

function setLighting(value) {
  baked = value;
  lighting.setAttribute('aria-pressed', String(baked));
  viewer?.setBakedLighting(baked);
}

for (const [shot, button] of cameras.entries()) button.addEventListener('click', () => selectShot(shot));
lighting.addEventListener('click', () => setLighting(!baked));
setLighting(baked);
selectShot(index);

function showUnavailable() {
  status.textContent = 'Live 3D is unavailable. Showing the original Cycles render.';
  status.hidden = false;
  viewer = undefined;
  showPhoto();
  reference.hidden = false;
  lighting.disabled = true;
  for (const button of cameras) button.disabled = false;
}

try {
  viewer = await createViewer(canvas, stage, references, (event) => {
    if (event.lengthComputable) {
      const percent = Math.round(100 * event.loaded / event.total);
      status.textContent = percent < 100 ? `Loading full-detail geometry… ${percent}%` : 'Preparing daylight and textures…';
    }
  });
  canvas.addEventListener('scene-frame', ({ detail }) => {
    if (!stage.dataset.ready) {
      status.hidden = true;
      stage.dataset.ready = 'true';
      for (const button of [...cameras, lighting]) button.disabled = false;
    }
    stage.dataset.look = detail.exact ? 'cycles-frame' : detail.baked ? 'projected-bakes' : 'reconstructed';
    hint.textContent = detail.exact ? 'Original Cycles frame · Drag to orbit' : 'Drag to orbit · Scroll to zoom · Right-drag to pan';
  });
  canvas.addEventListener('webglcontextlost', showUnavailable, { once: true });
  setLighting(baked);
  selectShot(index);
} catch (error) {
  console.error(error);
  showUnavailable();
}
