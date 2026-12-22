# Terrain and World Map Validation

## Asset discovery

- Catalog: `terrain_asset_catalog.json` contains 527 measured records (479 still sprites and 48 animation frames) from 17 terrain, water, vegetation, building, resource, and environment sheets.
- Source rectangles and alpha bounds were checked against the image files: 527 bounds checks, zero mismatches; 17 dimensions checked, zero manifest mismatches.
- The game loads 967/967 atlas assets. The terrain renderer resolves every ground and water ID; no missing terrain references were found.
- The renderer considers all 90 ground IDs and all 82 water IDs. On the fixed seed, 158 of the 172 IDs appear in selected tiles. The remaining context-specific options are not missing: `terrain_ground_061` has no matching cliff edge; `terrain_water_032`, `033`, `038`, `039`, `053`, and `058` require shoreline masks absent from this layout; `terrain_water_076` and `077`/`078` are conditional river/bank details not selected by this seed; and `terrain_water_064`, `065`, `066`, and `071` are unused waterfall frame variants. They remain available to deterministic neighbor-aware selection and are not placed on incompatible cells.

## World and runtime

- World size is 128×128 with the deterministic seed 1337. The central village is centered at 64×64, and the map uses grass, dark grass, straw, dirt, sand, stone, mud, gravel, lake/river/waterfall, and sea terrain.
- Water network: 816 connected cells, including 568 lake, 234 river, and 14 waterfall cells; all four bridge footprints remain walkable while adjacent water remains blocked.
- 178 environmental decorations and 133 resource objects are generated. Misty Pinewood resource trees are predominantly conifers (20/28 on the fixed seed); Sunflower Meadow uses broadleaf and deciduous variants.
- Fishing and water collision use the same generated water grid. Tests cover spawn/plaza/farm access, bridge traversal, deterministic generation, and water connectivity.
- Browser inspection: zero console errors, zero failed assets, and the world renderer loaded the terrain and shoreline assets successfully.

## Checks

```text
node --test tests/worldmap.test.js                 8 passing
python -m unittest tools/test_terrain_catalog.py  3 passing
node --check js/worldmap.js                       passed
node --check js/game.js                           passed
git diff --check                                  passed
```

Visual previews: `world-map-preview.png` and `biome-previews.png`.
Additional bridge asset preview: `bridge-assets-preview.png`.

## Stable terrain, path and bridge audit

- Catalog entries now expose `id`, `source`, `sx/sy/sw/sh`, `category`, `subtype`, `pivot`, `footprint`, `rotation_support`, `flip_support`, `connection_mask`, `biome_tags`, and `usage`.
- North/east/south/west uses logical bits 1/2/4/8. No isometric sprite is screen-rotated 90 degrees.
- Main roads and plaza surfaces carry separate `pathKind` metadata and connect deterministically to neighboring road/plaza/bridge cells.
- Bridge 50,66 uses measured assembly `building_parts_002`; 30,50 and 69,50 use measured deck crops `003/004`; 74,33 uses assembly `001`. Rail sections on deck crops use measured `fence` art, while bridge assemblies remain complete measured assets.
- Procedural bridge drawing remains only as a documented load failure fallback. It is no longer the primary deck or rail appearance.
 - Pen animals are constrained to the 49..53 / 67..71 footprint during patrol, approach, flee, and combat knockback.
