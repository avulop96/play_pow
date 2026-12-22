const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/worldmap.js'), 'utf8');
const constructionManifest = fs.readFileSync(path.join(__dirname, '../assets/construction_manifest.js'), 'utf8');

function createWorld() {
  class Canvas {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return { fillRect() {} }; }
  }
  const window = {};
  const context = vm.createContext({ window, OffscreenCanvas: Canvas });
  vm.runInContext(constructionManifest, context, { filename: 'construction_manifest.js' });
  vm.runInContext(source, context, { filename: 'worldmap.js' });
  const world = window.PW.worldMap;
  world.build({ openCraft() {}, shrinePrompt() {}, shrineUse() {} });
  return {
    world,
    utils: window.PW.mapUtils,
    terrainIds: window.PW.terrainIds,
    construction: window.PW_CONSTRUCTION
  };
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
  assert.equal(a.world.MAP, 128);
  assert.equal(a.world.SPAWN.x, 64);
  assert.equal(a.world.SPAWN.y, 65);
  assert.equal(a.world.tileGrid[120 * 128 + 120].type, 'water');
  assert.equal(a.world.tileGrid[120 * 128 + 120].waterKind, 'sea');
  assert.ok(a.world.biomeLayer.some(code => code > 0));
  assert.ok(a.world.elevationLayer.some(level => level === 2));
});

test('every tile has a stable coordinate ID, terrain ID, and exact path connection mask', () => {
  const { world, terrainIds } = createWorld();
  const pathKinds = new Set(['mainRoad', 'farmSoil', 'bridge', 'villagePlaza', 'sanctuaryCourt']);
  const directions = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
  const ids = new Set();
  for (const tile of world.world) {
    const index = tile.y * world.MAP + tile.x;
    ids.add(tile.id);
    assert.equal(tile.id, index);
    assert.equal(tile.terrainId, terrainIds[tile.type]);
    let expectedMask = 0;
    if (tile.pathKind) {
      for (const [dx, dy, bit] of directions) {
        const x = tile.x + dx, y = tile.y + dy;
        if (x >= 0 && y >= 0 && x < world.MAP && y < world.MAP &&
          pathKinds.has(world.tileGrid[y * world.MAP + x].pathKind)) {
          expectedMask |= bit;
        }
      }
    }
    assert.equal(tile.pathMask, expectedMask);
  }
  assert.equal(ids.size, world.MAP * world.MAP);
  assert.equal(world.tileGrid[64 * world.MAP + 64].pathMask, 15);
});

test('bridges remain walkable while neighboring river and lake water stays blocked', () => {
  const { world, utils } = createWorld();
  for (const bridge of utils.BRIDGES) {
    assert.ok(utils.onBridge(bridge.x, bridge.y));
    assert.equal(utils.inWater(bridge.x, bridge.y), false);
  }
  assert.equal(utils.inWater(64, 80), false);
  assert.equal(utils.inWater(69, 81), true);
  assert.equal(utils.inWater(35, 64), true);
  assert.equal(world.blockedAt(64, 80), false);
  assert.equal(world.blockedAt(35, 64), true);
});

test('central spawn, plaza, and farm retain clear land access', () => {
  const { world, utils } = createWorld();
  for (const [x, y] of [[64, 65], [64, 64], [56.5, 62.5]]) {
    assert.equal(utils.inWater(x, y), false);
    assert.equal(world.blockedAt(x, y), false);
  }
});

test('measured building footprints block movement while entrances remain open to their paths', () => {
  const { world } = createWorld();
  const buildings = world.structs.filter(s => s.kind === 'building');
  assert.deepEqual(Array.from(buildings, s => s.buildingId), ['H01', 'H02', 'H03', 'H04']);
  const connected = new Set([64 * world.MAP + 64]), queue = [world.tileGrid[64 * world.MAP + 64]];
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const x = tile.x + dx, y = tile.y + dy;
      if (x < 0 || y < 0 || x >= world.MAP || y >= world.MAP) continue;
      const next = world.tileGrid[y * world.MAP + x];
      if (next.pathKind && !connected.has(next.id)) {
        connected.add(next.id);
        queue.push(next);
      }
    }
  }
  for (const building of buildings) {
    for (let y = building.footprint.minRow; y <= building.footprint.maxRow; y++) {
      for (let x = building.footprint.minCol; x <= building.footprint.maxCol; x++) {
        const tile = world.tileGrid[y * world.MAP + x];
        assert.equal(tile.type === 'water', false);
        assert.equal(tile.pathKind, null);
        assert.equal(world.elevationLayer[y * world.MAP + x], 0);
        assert.equal(world.blockedAt(x + .5, y + .5), true);
      }
    }
    assert.ok(building.entrance);
    assert.equal(world.blockedAt(building.entrance.x + .5, building.entrance.y + .5), false);
    assert.ok(
      world.tileGrid[building.entrance.y * world.MAP + building.entrance.x].pathKind,
      `${building.buildingId} entrance should meet a path`
    );
    assert.ok(
      connected.has(building.entrance.y * world.MAP + building.entrance.x),
      `${building.buildingId} entrance should connect to the village paths`
    );
  }
});

test('measured construction IDs resolve to atlas frames or clean PNG overrides', () => {
  const { construction } = createWorld();
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../reports/terrain_asset_catalog.json'), 'utf8'));
  const atlasIds = new Set(catalog.sprites.map(sprite => sprite.id));
  for (const [id, entry] of Object.entries(construction.entries)) {
    const runtimeIds = [...(entry.runtime_id ? [entry.runtime_id] : []), ...(entry.runtime_ids || [])];
    assert.ok(runtimeIds.length, `${id} should map to an atlas frame`);
    for (const runtimeId of runtimeIds) {
      assert.ok(atlasIds.has(runtimeId), `${id} maps to missing atlas frame ${runtimeId}`);
    }
    if (entry.runtime_png) {
      assert.ok(fs.existsSync(path.join(__dirname, '../assets', entry.runtime_png)), `${id} override PNG should exist`);
    }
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
  assert.equal(world.getRegionAt(64, 64).id, 'village');
  assert.equal(world.getRegionAt(64, 27).id, 'world_tree');
  assert.equal(world.getRegionAt(30, 30)?.id, 'mistwood');
});

test('forest and meadow resource trees use their matching measured species', () => {
  const { world } = createWorld();
  const trees = world.resources.filter(resource => resource.kind === 'tree');
  const pines = trees.filter(tree => tree.x < 54 && tree.y < 54);
  const meadow = trees.filter(tree => tree.x > 74 && tree.y < 54);

  assert.ok(pines.filter(tree => tree.variant === 0).length > pines.length / 2);
  assert.ok(meadow.some(tree => tree.variant === 1));
  assert.ok(meadow.some(tree => tree.variant === 2));
  assert.ok(meadow.every(tree => tree.variant !== 0));
});

test('lakes, river branches, and waterfall form one collision-consistent network', () => {
  const { world, utils } = createWorld();
  const water = world.waterTiles.filter(tile => tile.waterKind !== 'sea');
  const visited = new Uint8Array(world.MAP * world.MAP);
  const start = world.tileGrid[80 * world.MAP + 66];
  const queue = [start];
  visited[start.y * world.MAP + start.x] = 1;
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = tile.x + dx, y = tile.y + dy;
      if (x < 0 || y < 0 || x >= world.MAP || y >= world.MAP) continue;
      const index = y * world.MAP + x;
      if (!visited[index] && world.tileGrid[index].type === 'water' && world.tileGrid[index].waterKind !== 'sea') {
        visited[index] = 1;
        queue.push(world.tileGrid[index]);
      }
    }
  }
  assert.equal(queue.length, water.length, 'all waterways should connect without gaps');
  assert.ok(water.some(tile => tile.waterKind === 'waterfall'));
  for (const [x, y] of [[35, 64], [93, 64], [93, 89], [66, 80]]) {
    assert.equal(utils.inWater(x, y), true);
    assert.equal(world.tileGrid[y * world.MAP + x].type, 'water');
  }
  assert.equal(utils.inWater(88, 47), false);
  assert.equal(world.tileGrid[47 * world.MAP + 88].type, 'water');
  for (const tile of world.world) {
    const depth = world.waterDepth[tile.y * world.MAP + tile.x];
    assert.equal(tile.type === 'water', depth > 0);
  }
});

test('bridge decks reference measured sprites and remain walkable', () => {
  const { world } = createWorld();
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../reports/terrain_asset_catalog.json'), 'utf8'));
  const ids = new Set(catalog.sprites.map(sprite => sprite.id));
  const completeDecks = new Set(['building_parts_001', 'building_parts_005']);
  const modularParts = new Set(['building_parts_002', 'building_parts_003', 'building_parts_004']);
  for (const bridge of world.BRIDGES) {
    assert.ok(ids.has(bridge.deckSprite), `unknown bridge sprite: ${bridge.deckSprite}`);
    assert.ok(completeDecks.has(bridge.deckSprite), `bridge must use a complete deck: ${bridge.deckSprite}`);
    assert.equal(modularParts.has(bridge.deckSprite), false);
    assert.equal(world.blockedAt(bridge.x, bridge.y), false);
  }
});

test('main roads and village plazas have deterministic neighbor-aware path metadata', () => {
  const { world } = createWorld();
  const roadTiles = world.world.filter(tile => tile.pathKind === 'mainRoad');
  const plazaTiles = world.world.filter(tile => tile.pathKind === 'villagePlaza');
  const start = world.tileGrid[64 * world.MAP + 64];
  const queue = [start];
  const connected = new Set([start.id]);
  const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i];
    for (const [dx, dy] of directions) {
      const x = tile.x + dx, y = tile.y + dy;
      if (x < 0 || y < 0 || x >= world.MAP || y >= world.MAP) continue;
      const neighbor = world.tileGrid[y * world.MAP + x];
      if (neighbor.pathKind && !connected.has(neighbor.id)) {
        connected.add(neighbor.id);
        queue.push(neighbor);
      }
    }
  }
  assert.ok(roadTiles.length > 100);
  assert.ok(plazaTiles.length >= 81);
  for (const tile of roadTiles.concat(plazaTiles)) {
    assert.notEqual(tile.pathKind, null);
  }
  assert.equal(world.tileGrid[42 * world.MAP + 64].pathKind, 'mainRoad');
  assert.notEqual(world.tileGrid[42 * world.MAP + 63].pathKind, 'mainRoad');
  for (const [x, y] of [[64, 42], [64, 80], [44, 64], [84, 64]]) {
    assert.ok(connected.has(y * world.MAP + x), `expected central path connection at ${x},${y}`);
  }
});

test('player elevation and NPC patrol movement use one traversable-step rule', () => {
  const { world } = createWorld();
  assert.equal(world.canTraverse(64, 64, 64, 65), true);
  for (const y of [55, 56, 57]) {
    const x = 64;
    assert.equal(world.elevationLayer[y * world.MAP + x] <= 1, true);
  }
  for (const animal of world.animals.filter(animal => animal.pen)) {
    assert.ok(animal.x >= 49 && animal.x <= 53 && animal.y >= 67 && animal.y <= 71);
    assert.equal(world.blockedAt(animal.x, animal.y), false);
  }
});

test('sea margins and lake/river shore transitions remain separately classified', () => {
  const { world } = createWorld();
  for (const [x, y] of [[112, 20], [120, 120], [127, 127]]) {
    assert.equal(world.tileGrid[y * world.MAP + x].type, 'water');
    assert.equal(world.tileGrid[y * world.MAP + x].waterKind, 'sea');
  }
  let shore=0;
  for (const tile of world.world) {
    if (tile.type !== 'water')continue;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx=tile.x+dx,ny=tile.y+dy;
      if (nx>=0&&ny>=0&&nx<world.MAP&&ny<world.MAP&&world.tileGrid[ny*world.MAP+nx].type!=='water')shore++;
    }
  }
  assert.ok(shore>0);
});

test('NPC patrol ignores its own collider and can find safe legacy save positions', () => {
  const { world, utils } = createWorld();
  const clara=world.femaleNpc;
  clara.waitTimer=0;
  clara.wpIdx=1;
  const start={x:clara.x,y:clara.y};
  for(let i=0;i<30;i++)world.updatePatrolNpc(clara,.2,{x:100,y:100});
  assert.notEqual(Math.hypot(clara.x-start.x,clara.y-start.y)<.05, true);
  assert.equal(world.blockedAt(clara.x,clara.y,clara), false);

  const safe=world.safePointNear(115.2,32);
  assert.equal(world.blockedAt(safe.x,safe.y), false);
  assert.equal(utils.inWater(safe.x,safe.y), false);
});

test('legacy 100x100 save coordinates migrate by world layout offset', () => {
  const { world, utils } = createWorld();
  const migrated=utils.migrateLegacyPosition(30,25,100);
  assert.equal(migrated.x,44);
  assert.equal(migrated.y,39);
  assert.equal(utils.inWater(migrated.x,migrated.y), false);
  const east=utils.migrateLegacyPosition(90,25,100);
  assert.equal(east.x,104);
  assert.equal(east.y,39);
});

test('pen chickens remain inside their fenced footprint during simulation', () => {
  const { world } = createWorld();
  const player={x:100,y:100};
  for(let i=0;i<100;i++)world.update(.1,player,()=>{});
  for(const animal of world.animals.filter(animal=>animal.pen)){
    assert.ok(animal.x>=49&&animal.x<=53&&animal.y>=67&&animal.y<=71);
  }
});

test('combat knockback cannot push pen chickens outside the pen', () => {
  const { world } = createWorld();
  const chicken=world.animals.find(animal=>animal.pen);
  assert.ok(chicken);
  chicken.x=49.6;chicken.y=67.2;
  world.damageTarget(chicken,1,48.0,67.2);
  assert.ok(chicken.x>=49&&chicken.x<=53&&chicken.y>=67&&chicken.y<=71);
});
