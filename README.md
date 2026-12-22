# Pixel World — 2.5D Open World Edition

Pixel World is a browser-based 2.5D pixel-art adventure. Its isometric-style world and animated 2D sprites create a sense of depth while the game runs in the browser using Canvas and vanilla JavaScript.

Explore a large world, gather resources, farm, fish, craft, complete quests, and meet NPCs. The game also includes combat, dungeons, an inventory and hotbar, companion bots, and an in-game asset browser.

## Run locally

No build step or package installation is required. Serve the repository from a local HTTP server, then open `index.html`. For example:

```sh
python3 -m http.server 8000
```

Visit <http://localhost:8000>.

## Controls

- **WASD**: move
- **E / Space**: act or interact
- **K**: attack
- **R**: aim
- **1–8**: select hotbar slot
- **I**: open bag
- **Q**: show quests
- **B**: open bots
- **Esc**: menu

Touch controls are also available on mobile.

## Assets

Image assets and atlas metadata are in `assets/`. Their indexes are `assets/asset_manifest.json` and `assets/atlas_manifest.json`; asset browser and loading code are in `js/assets.js` and `js/asset_browser.js`.

## Atlas measurement

The atlas inventory tool measures exact non-transparent frame bounds, checks source dimensions, frame counts, and packed-atlas overlaps, and regenerates the runtime frame-crop manifest:

```sh
python3 -m pip install -r tools/requirements.txt
python3 tools/measure_atlas.py
```

The generated report is written to `reports/atlas_measurements.json`, runtime crops to `assets/atlas_frame_crops.js`, and measured trim/pivot metadata to `assets/entity_sprite_metadata.json`.

Open `tools/sprite-auditor.html` in a browser to audit all source sprite sheets and packed atlas images with Canvas 2D. When hosted, use **Audit project assets**; with `file://`, load `assets/entity_sprite_metadata.json` and select the `assets/` folder. The browser utility exports refreshed frame metadata and a source-image audit report.

## Terrain catalog and world map

The deterministic 128x128 overworld has the central village, woodland, meadow, lake, quarry, highland, sanctuary, river, and eastern/southern sea regions. Lakes connect to the river network, including a short elevated cascade. Depth, shore selection, bridges, water collision, and fishing all use the same generated water grid.

`reports/terrain_asset_catalog.json` inventories terrain, water, vegetation, bridge, structure, and environment sprites with measured source rectangles and alpha bounds. The renderer references all 90 ground-tile IDs and all 82 water-tile IDs from the terrain sheets; material variants are selected by biome and neighboring cells, while water variants use depth, shoreline masks, river flow, and waterfall placement. Existing bridge collision footprints and map coordinates are preserved.

Run the focused checks with:

```sh
node --test tests/worldmap.test.js
python -m unittest tools/test_terrain_catalog.py
```

The generated whole-world preview is `reports/world-map-preview.png`; the labeled regional contact sheet is `reports/biome-previews.png`. Runtime asset loading and map behavior are summarized in `reports/terrain_validation.md`. Context-specific transitions that do not match the fixed seed's shoreline, cliff, or waterfall masks remain available to the renderer rather than being placed arbitrarily. No online/co-op systems were added.

The terrain catalog now includes stable semantic IDs, source-pixel pivots and footprints, directional connection masks, flip/rotation support, bridge assembly roles, and measured bank-to-deck metadata. Each world cell also has a stable coordinate ID, a semantic terrain ID, and an N/E/S/W path mask; the village connectors are one tile wide and their junctions are derived from neighboring path cells. The circular live map follows the player, starts zoomed in, and has zoom controls. Dirt and stone paths are tagged separately from natural ground. Bridge crossings use complete measured BR-01/BR-05 sprites; BR-02/03/04 remain modular parts and are not rendered as standalone decks.

`assets/construction_manifest.js` maps measured construction IDs (H01–H16, fence families, and door states) to the renamed atlas frames already in the game. `js/construction.js` loads those aliases and uses clean PNG overrides only for H05, H09, and H13, whose packed atlas crops include captions. The village uses measured house footprints and door-aligned paths; fence pieces use the measured two-cell assets.
