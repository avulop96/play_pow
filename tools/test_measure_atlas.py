import unittest

from measure_atlas import frame_cell


class RabbitGridTests(unittest.TestCase):
    def test_rabbit_frames_keep_the_measured_eight_by_five_cells(self):
        cases = [
            ("animal_rabbit_idle", 3, 3, 0, 324),
            ("animal_rabbit_walk", 7, 7, 324, 288),
            ("animal_rabbit_run", 7, 7, 612, 298),
            ("animal_rabbit_look", 7, 7, 910, 302),
            ("animal_rabbit_settle", 3, 3, 1212, 300),
        ]
        for asset_id, index, column, cell_y, cell_h in cases:
            frame = [column * 336, cell_y + 20, 100, 120, 50, 120]
            entry = {"src": "animals/rabbit_sprite_sheet.webp", "frames": [frame] * (index + 1)}
            cell = frame_cell(asset_id, entry, index, frame[:4])
            with self.subTest(asset_id=asset_id):
                self.assertEqual(cell[:4], (column * 336, cell_y, 336, cell_h))
                self.assertEqual(cell[4:], (column * 336 + 50, cell_y + 140))


if __name__ == "__main__":
    unittest.main()
