require('./register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const root = join(__dirname, '..');
const script = readFileSync(join(root, 'public/gs42/vinhetas.js'), 'utf8');

function load(options = {}) {
  const storage = options.storage || {};
  const timers = [];
  const elements = [];
  const listeners = [];
  let playMode = options.play || 'reject';
  const sandbox = {
    elements,
    listeners,
    timers,
    done: false,
  };
  const document = {
    body: {
      appendChild(node) { elements.push(node); },
    },
    createElement() {
      const node = {
        style: {},
        className: '',
        children: [],
        paused: true,
        muted: false,
        classList: { add() {}, remove() {} },
        setAttribute() {},
        appendChild(child) { node.children.push(child); },
        addEventListener(type, fn) { node['on' + type] = fn; },
        play() {
          if (playMode === 'reject') return Promise.reject(new Error('blocked'));
          node.paused = false;
          return Promise.resolve();
        },
        pause() { node.paused = true; },
        remove() {},
      };
      return node;
    },
  };
  const window = {
    document,
    location: { search: options.search || '' },
    navigator: { webdriver: options.webdriver === true, language: 'pt-BR' },
    matchMedia() { return { matches: options.reduce === true }; },
    localStorage: { getItem(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    addEventListener(type, fn, capture) { listeners.push({ type, fn, capture }); },
    removeEventListener() {},
    GS42: undefined,
  };
  window.window = window;
  window.URLSearchParams = URLSearchParams;
  window.Promise = Promise;
  runInNewContext(script, window, { filename: 'vinhetas.js' });
  window.GS42.abertura({ aoTerminar() { sandbox.done = true; } });
  sandbox.window = window;
  sandbox.video = () => elements[0] && elements[0].children[0];
  sandbox.setPlay = (mode) => { playMode = mode; };
  return sandbox;
}

test('the page plays the studio opening before the existing menu', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const opening = html.indexOf('gs42/vinhetas.js');
  const game = html.indexOf('/src/main.ts');
  assert.ok(opening > 0 && game > opening);
  assert.match(html, /gs42\/vinhetas\.css/);
  assert.match(html, /GS42\.abertura\(\)/);
  assert.doesNotMatch(html, /GS42\.titulo/);
  assert.match(readFileSync(join(root, 'public/gs42/vinhetas.js'), 'utf8'), /bunnycraft-together\.settings/);
  assert.ok(readFileSync(join(root, 'public/midia/gamestudio42.mp4')).length > 1000);
  assert.match(readFileSync(join(root, 'public/midia/gamestudio42-logo.svg'), 'utf8'), /<svg/);
});

test('automated browsers, reduced motion and ?abertura=0 skip the opening', () => {
  assert.equal(load({ webdriver: true }).done, true);
  assert.equal(load({ webdriver: true }).elements.length, 0);
  assert.equal(load({ reduce: true }).done, true);
  assert.equal(load({ search: '?abertura=0' }).done, true);
});

test('mute, a missing video and a click all let the game continue', async () => {
  const muted = load({
    storage: { 'bunnycraft-together.settings': JSON.stringify({ muted: true, volume: 0.4 }) },
    play: 'ok',
  });
  await Promise.resolve();
  assert.equal(muted.done, false);
  assert.equal(muted.video().muted, true);

  const silent = load({
    storage: { 'bunnycraft-together.settings': JSON.stringify({ volume: 0, muted: false }) },
    play: 'ok',
  });
  await Promise.resolve();
  assert.equal(silent.video().muted, true);

  const generic = load({
    storage: { 'bunnycraft-together.settings': JSON.stringify({ master: 0 }) },
    play: 'ok',
  });
  await Promise.resolve();
  assert.equal(generic.video().muted, true);

  const blocked = load({ play: 'reject' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(blocked.done, true, 'a video that never starts still continues');

  const playing = load({ play: 'ok' });
  await Promise.resolve();
  assert.equal(playing.done, false);
  playing.video().onended();
  assert.equal(playing.done, true);

  const waiting = load({ play: 'ok' });
  await Promise.resolve();
  waiting.video().paused = true;
  waiting.timers[0]();
  assert.equal(waiting.done, true);

  const skip = load({ play: 'ok' });
  await Promise.resolve();
  skip.elements[0].onpointerdown({ preventDefault() {}, stopPropagation() {} });
  assert.equal(skip.done, true);
});

test('the title card lines up with JOGAR and the hud keeps its controls clear', () => {
  const css = readFileSync(join(root, 'src/styles.css'), 'utf8');
  assert.match(css, /#overlay\.play-gate #overlay-actions,\s*#overlay\.play-gate \.play-extras/);
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) auto auto/);
  assert.match(css, /#hud:has\(#touch-controls:not\(\.hidden\)\) #paint-dock/);
  assert.match(css, /left: 148px;\s*right: 188px/);
  assert.match(css, /body:has\(\.gs42-abertura\) #overlay/);
});
