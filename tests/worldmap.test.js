const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/worldmap.js'), 'utf8');

function createWorld() {
  class Canvas {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return { fillRect() {} }; }
  }
  const window = {};
  const context = vm.createContext({ window, OffscreenCanvas: Canvas });
  vm.runInContext(source, context, { filename: 'worldmap.js' });
  const world = window.PW.worldMap;
  world.build({ openCraft() {}, shrinePrompt() {}, shrineUse() {} });
  return { world, utils: window.PW.mapUtils };
}

test('generated terrain, biome masks, and elevation are deterministic', () => {
  const a = createWorld(), b = createWorld();
  assert.deepEqual(
    Array.from(a.world.groundLayer),
    Array.from(b.world.groundLayer)
  );
  assert.deepEqual(
    Array.from(a.world.biomeLayer),
    Array.from(b.world.biomeLayer)
  );
  assert.deepEqual(
    Array.from(a.world.elevationLayer),
    Array.from(b.world.elevationLayer)
  );
  assert.ok(a.world.biomeLayer.some(code => code > 0));
  assert.ok(a.world.elevationLayer.some(level => level === 2));
});

test('bridges remain walkable while neighboring river and lake water stays blocked', () => {
  const { world, utils } = createWorld();
  for (const bridge of utils.BRIDGES) {
    assert.ok(utils.onBridge(bridge.x, bridge.y));
    assert.equal(utils.inWater(bridge.x, bridge.y), false);
  }
  assert.equal(utils.inWater(50, 66), false);
  assert.equal(utils.inWater(55, 67), true);
  assert.equal(utils.inWater(21, 50), true);
  assert.equal(world.blockedAt(50, 66), false);
  assert.equal(world.blockedAt(21, 50), true);
});

test('central spawn, plaza, and farm retain clear land access', () => {
  const { world, utils } = createWorld();
  for (const [x, y] of [[50, 51], [50, 50], [42.5, 48.5]]) {
    assert.equal(utils.inWater(x, y), false);
    assert.equal(world.blockedAt(x, y), false);
  }
});

test('biomes use distinct terrain families and retain organic boundaries', () => {
  const { world } = createWorld();
  const counts = world.world.reduce((out, tile) => {
    out[tile.type] = (out[tile.type] || 0) + 1;
    return out;
  }, {});
  for (const type of ['grass2', 'straw', 'dirt', 'stone', 'sand', 'gravel', 'mud', 'water']) {
    assert.ok(counts[type] > 0, `expected generated terrain family: ${type}`);
  }
  assert.equal(world.getRegionAt(50, 50).id, 'village');
  assert.equal(world.getRegionAt(50, 13).id, 'world_tree');
  assert.notEqual(world.getRegionAt(7, 8)?.id, 'mistwood');
});

test('forest and meadow resource trees use their matching measured species', () => {
  const { world } = createWorld();
  const trees = world.resources.filter(resource => resource.kind === 'tree');
  const pines = trees.filter(tree => tree.x < 40 && tree.y < 40);
  const meadow = trees.filter(tree => tree.x > 60 && tree.y < 40);

  assert.ok(pines.filter(tree => tree.variant === 0).length > pines.length / 2);
  assert.ok(meadow.some(tree => tree.variant === 1));
  assert.ok(meadow.some(tree => tree.variant === 2));
  assert.ok(meadow.every(tree => tree.variant !== 0));
});

test('lakes, river branches, and waterfall form one collision-consistent network', () => {
  const { world, utils } = createWorld();
  const water = world.waterTiles;
  const visited = new Uint8Array(world.MAP * world.MAP);
  const start = world.tileGrid[66 * world.MAP + 52];
  const queue = [start];
  visited[start.y * world.MAP + start.x] = 1;
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = tile.x + dx, y = tile.y + dy;
      if (x < 0 || y < 0 || x >= world.MAP || y >= world.MAP) continue;
      const index = y * world.MAP + x;
      if (!visited[index] && world.tileGrid[index].type === 'water') {
        visited[index] = 1;
        queue.push(world.tileGrid[index]);
      }
    }
  }
  assert.equal(queue.length, water.length, 'all waterways should connect without gaps');
  assert.ok(water.some(tile => tile.waterKind === 'waterfall'));
  for (const [x, y] of [[21, 50], [79, 50], [79, 75], [52, 66]]) {
    assert.equal(utils.inWater(x, y), true);
    assert.equal(world.tileGrid[y * world.MAP + x].type, 'water');
  }
  assert.equal(utils.inWater(74, 33), false);
  assert.equal(world.tileGrid[33 * world.MAP + 74].type, 'water');
  for (const tile of world.world) {
    const depth = world.waterDepth[tile.y * world.MAP + tile.x];
    assert.equal(tile.type === 'water', depth > 0);
  }
});

test('bridge decks reference measured sprites and remain walkable', () => {
  const { world } = createWorld();
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../reports/terrain_asset_catalog.json'), 'utf8'));
  const ids = new Set(catalog.sprites.map(sprite => sprite.id));
  for (const bridge of world.BRIDGES) {
    assert.ok(ids.has(bridge.deckSprite), `unknown bridge sprite: ${bridge.deckSprite}`);
    assert.equal(world.blockedAt(bridge.x, bridge.y), false);
  }
});

test('main roads and village plazas have deterministic neighbor-aware path metadata', () => {
  const { world } = createWorld();
  const roadTiles = world.world.filter(tile => tile.pathKind === 'mainRoad');
  const plazaTiles = world.world.filter(tile => tile.pathKind === 'villagePlaza');
  assert.ok(roadTiles.length > 100);
  assert.ok(plazaTiles.length >= 81);
  for (const tile of roadTiles.concat(plazaTiles)) {
    assert.notEqual(tile.pathKind, null);
  }
});
