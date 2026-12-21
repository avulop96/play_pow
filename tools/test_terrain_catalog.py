import json
import re
import unittest
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "reports" / "terrain_asset_catalog.json"


class TerrainCatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
        cls.sheets = {sheet["source_filename"]: sheet for sheet in cls.catalog["sheets"]}
        cls.sprites = cls.catalog["sprites"]

    def test_catalog_rectangles_and_alpha_bounds_fit_source_images(self):
        dimensions = {}
        for filename, sheet in self.sheets.items():
            path = ROOT / filename
            self.assertTrue(path.is_file(), filename)
            with Image.open(path) as image:
                dimensions[filename] = image.size
            self.assertEqual(list(dimensions[filename]), sheet["dimensions"], filename)

        for sprite in self.sprites:
            filename = sprite["source_filename"]
            image_width, image_height = dimensions[filename]
            x, y, width, height = sprite["source_rect"]
            self.assertGreater(width, 0, sprite["id"])
            self.assertGreater(height, 0, sprite["id"])
            self.assertLessEqual(x + width, image_width, sprite["id"])
            self.assertLessEqual(y + height, image_height, sprite["id"])
            alpha_x, alpha_y, alpha_width, alpha_height = sprite["actual_alpha_bounds"]
            self.assertGreaterEqual(alpha_x, 0, sprite["id"])
            self.assertGreaterEqual(alpha_y, 0, sprite["id"])
            self.assertLessEqual(alpha_x + alpha_width, image_width, sprite["id"])
            self.assertLessEqual(alpha_y + alpha_height, image_height, sprite["id"])

    def test_renderer_references_every_ground_and_water_tile_id(self):
        game_source = (ROOT / "js" / "game.js").read_text(encoding="utf-8")
        runtime_ids = set(re.findall(r"terrain_(?:ground|water)_\d{3}", game_source))
        catalog_ids = {sprite["id"] for sprite in self.sprites}

        expected = {
            f"terrain_{family}_{index:03d}"
            for family, count in (("ground", 90), ("water", 82))
            for index in range(count)
        }
        self.assertTrue(expected.issubset(catalog_ids))
        self.assertTrue(expected.issubset(runtime_ids))
        self.assertTrue(runtime_ids.issubset(catalog_ids))

    def test_catalog_has_stable_connection_fields_and_bridge_metadata(self):
        required = {
            "id", "source", "sx", "sy", "sw", "sh", "category", "subtype",
            "pivot", "footprint", "rotation_support", "flip_support",
            "connection_mask", "biome_tags", "usage",
        }
        for sprite in self.sprites:
            missing = required.difference(sprite)
            self.assertFalse(missing, f"{sprite['id']}: {sorted(missing)}")

        mapping = self.catalog["stable_id_mapping"]
        for category, ids in mapping.items():
            for asset_id in ids:
                self.assertIn(asset_id, {sprite["id"] for sprite in self.sprites}, category)

        metadata = self.catalog["connection_metadata"]
        self.assertEqual(metadata["direction_mask"], {
            "NORTH": 1, "EAST": 2, "SOUTH": 4, "WEST": 8,
        })
        for bridge_id in ("building_parts_001", "building_parts_002",
                          "building_parts_003", "building_parts_004",
                          "building_parts_005", "building_parts_006",
                          "building_parts_007"):
            self.assertIn(bridge_id, metadata["bridge_direction_metadata"])


if __name__ == "__main__":
    unittest.main()
