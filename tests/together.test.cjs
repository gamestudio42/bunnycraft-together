require('./register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { World } = require('../src/world/World.ts');
const { TerrainGenerator } = require('../src/world/terrain/generator.ts');
const { Block } = require('../src/world/blocks.ts');
const { applySharedCells, importSharedEdits } = require('../src/together/apply.ts');
const {
  announceRoomFull,
  deriveKeys,
  GuestSession,
  HostSession,
  hostMatch,
  joinMatch,
  matchLink,
  memoryHub,
  memoryPeers,
  newSecret,
  open,
  seal,
  secretFromLink,
  deflate,
  inflate,
} = require('../src/net/index.ts');

const root = path.join(__dirname, '..');
const BASE = 'https://gamestudio42.github.io/bunnycraft-together/';

function settle(steps = 8) {
  return (async () => {
    for (let i = 0; i < steps; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  })();
}

function column() {
  const world = new World(new TerrainGenerator(1, 'oneblock'));
  world.ensureChunk(0, 0);
  return world;
}

function pose(x) {
  return { x, y: 71, z: 4, yaw: 0.2, pitch: 0, moving: false };
}

async function connect() {
  const hub = memoryHub();
  const peers = memoryPeers();
  const secret = newSecret();
  const [host, guest] = await Promise.all([
    hostMatch({ secret, broker: hub.client(), peer: peers(), republishMs: 20, timeoutMs: 2000 }),
    joinMatch({ secret, broker: hub.client(), peer: peers(), timeoutMs: 2000 }),
  ]);
  return { host, guest, secret, hub, peers };
}

test('the join fragment round-trips and stays out of the broker topic', async () => {
  const secret = newSecret();
  const link = matchLink(`${BASE}#old`, secret);
  assert.equal(link.startsWith(`${BASE}#join=`), true);
  assert.deepEqual(secretFromLink(link), secret);
  assert.equal(secretFromLink(`${BASE}#join=short`), null);
  const keys = await deriveKeys(secret);
  assert.match(keys.topic, /^bunnycraft-together\/v1\/[0-9a-f]{32}$/);
  assert.equal(keys.topic.includes(link.split('=')[1]), false);
  const sealed = await seal(keys.key, { kind: 'offer', sdp: 'v=0' });
  assert.deepEqual(await open(keys.key, sealed), { kind: 'offer', sdp: 'v=0' });
  assert.equal(sealed.includes('offer'), false);
});

test('deflate round-trips and refuses a huge expansion', async () => {
  const text = JSON.stringify({ edits: Array.from({ length: 80 }, (_, i) => ({ x: i, y: 70, z: 1, id: 6 })) });
  const packed = await deflate(text);
  assert.equal(await inflate(packed, text.length + 10), text);
  assert.equal(await inflate(packed, 8), null);
});

test('a third join is refused while the room already has two players', async () => {
  const { secret, hub, peers } = await connect();
  const third = joinMatch({
    secret,
    broker: hub.client(),
    peer: peers(),
    timeoutMs: 2000,
    fullGraceMs: 30,
  });
  await settle();
  await announceRoomFull(secret, hub.client());
  await assert.rejects(third, /room_full/);
});

test('place, break, and paint sync both ways and the snapshot can continue', async () => {
  const { host: hostChannels, guest: guestChannels } = await connect();
  const hostWorld = column();
  assert.equal(hostWorld.setBlock(3, 70, 3, Block.Stone), true);
  const host = new HostSession(hostChannels, () => ({
    seed: 7,
    mode: 'oneblock',
    creative: true,
    edits: hostWorld.exportEdits(),
    pose: pose(4),
  }));
  const guest = new GuestSession(guestChannels, 2000);
  try {
    const shared = await guest.welcome();
    assert.equal(shared.seed, 7);
    const guestWorld = new World(new TerrainGenerator(shared.seed, 'oneblock'));
    guestWorld.reseed(shared.seed, 'oneblock');
    importSharedEdits(guestWorld, shared.edits);
    guestWorld.ensureChunk(0, 0);
    assert.equal(guestWorld.getBlock(3, 70, 3), Block.Stone);

    guest.openEdits();
    guest.onEdits = (cells) => applySharedCells(guestWorld, cells);
    host.onGuestEdits = (cells) => applySharedCells(hostWorld, cells);

    guest.sendEdits([{ x: 3, y: 70, z: 3, id: Block.Red, op: 'paint' }]);
    await settle();
    assert.equal(hostWorld.getBlock(3, 70, 3), Block.Red);

    host.broadcast([{ x: 3, y: 70, z: 3, id: Block.Air, op: 'break' }]);
    await settle();
    assert.equal(guestWorld.getBlock(3, 70, 3), Block.Air);

    host.broadcast([{ x: 4, y: 70, z: 3, id: Block.Planks, op: 'place' }]);
    await settle();
    assert.equal(guestWorld.getBlock(4, 70, 3), Block.Planks);

    guest.sendEdits([{ x: 5, y: 70, z: 3, id: Block.Cobblestone, op: 'place' }]);
    await settle();
    assert.equal(hostWorld.getBlock(5, 70, 3), Block.Cobblestone);

    let seen = null;
    guest.onPose = (next) => { seen = next; };
    host.sendPose({ x: 1.5, y: 71, z: 2, yaw: 1, pitch: -0.2, moving: true });
    await settle();
    assert.equal(seen && seen.x, 1.5);
    assert.equal(seen.moving, true);
    assert.equal(seen.yaw, 1);
  } finally {
    host.close();
    guest.close();
  }
});

test('the pages name BunnyCraft Together and the NAT limit', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /BunnyCraft Together/);
  assert.match(readme, /#join=/);
  assert.match(readme, /TURN/);
  assert.match(readme, /symmetric NAT|carrier-grade NAT/);
  assert.match(readme, /Coelhinho Craft Pintar/);
  assert.match(readme, /MIT/);
  const game = fs.readFileSync(path.join(root, 'src/core/Game.ts'), 'utf8');
  assert.match(game, /Jogar juntos/);
  assert.match(game, /Essa sala já tem duas pessoas/);
  const pack = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pack.name, 'bunnycraft-together');
});
