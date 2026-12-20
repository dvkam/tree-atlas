"""Regression checks for compatibility-path ownership and refusal behavior."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("prepare-workspace.py")
spec = importlib.util.spec_from_file_location("pilot_workspace", SCRIPT)
if spec is None or spec.loader is None:
    raise RuntimeError("Cannot import workspace preparation module")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class WorkspacePaths(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tree-atlas-workspace-")
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name).resolve()
        self.workspace = self.repo / "experiments/local-pilot"
        self.workspace.mkdir(parents=True)
        self.source = self.repo / "public/data"
        self.source.mkdir(parents=True)
        (self.source / "manifest.json").write_text('{"current":true}\n')
        (self.source / "provenance").mkdir()
        (self.source / "releases").mkdir()
        self.frozen = self.workspace / "baseline-catalogue/manifest.json"
        self.frozen.parent.mkdir()
        self.frozen.write_text('{"frozen":true}\n')
        self.data = self.workspace / "tree-atlas/public/data"

    def test_creates_frozen_manifest_overlay_and_is_idempotent(self):
        before = (self.source / "manifest.json").read_bytes()
        self.assertTrue(module.prepare(self.repo)["created"])
        self.assertTrue(self.data.is_dir())
        self.assertFalse(self.data.is_symlink())
        self.assertEqual((self.data / "manifest.json").read_bytes(), self.frozen.read_bytes())
        for name in ("provenance", "releases"):
            self.assertEqual((self.data / name).resolve(), self.source / name)
            self.assertFalse(Path((self.data / name).readlink()).is_absolute())
        self.assertFalse(module.prepare(self.repo)["created"])
        self.assertEqual((self.source / "manifest.json").read_bytes(), before)

    def test_migrates_only_the_original_generated_catalogue_link(self):
        self.data.parent.mkdir(parents=True)
        self.data.symlink_to(self.source, target_is_directory=True)
        self.assertTrue(module.prepare(self.repo)["created"])
        self.assertTrue(self.data.is_dir())
        self.assertFalse(self.data.is_symlink())
        self.assertEqual((self.data / "manifest.json").read_bytes(), self.frozen.read_bytes())

    def test_refuses_unexpected_directory_entry_without_changing_it(self):
        self.data.mkdir(parents=True)
        sentinel = self.data / "sentinel"
        sentinel.write_text("keep")
        with self.assertRaisesRegex(RuntimeError, "unexpected entries"):
            module.prepare(self.repo)
        self.assertEqual(sentinel.read_text(), "keep")

    def test_refuses_wrong_or_broken_link(self):
        self.data.parent.mkdir(parents=True)
        self.data.symlink_to(self.repo / "missing", target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, "points elsewhere"):
            module.prepare(self.repo)
        self.assertTrue(self.data.is_symlink())

    def test_refuses_linked_compatibility_parent(self):
        other = self.repo / "elsewhere"
        other.mkdir()
        (self.workspace / "tree-atlas").symlink_to(other, target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, "unexpected compatibility path"):
            module.prepare(self.repo)
        self.assertFalse((other / "public").exists())

    def test_refuses_missing_manifest_before_creating_compatibility_paths(self):
        (self.source / "manifest.json").unlink()
        with self.assertRaisesRegex(RuntimeError, "manifest.json is missing"):
            module.prepare(self.repo)
        self.assertFalse((self.workspace / "tree-atlas").exists())

    def test_refuses_missing_frozen_manifest_before_creating_compatibility_paths(self):
        self.frozen.unlink()
        with self.assertRaisesRegex(RuntimeError, "frozen baseline catalogue manifest"):
            module.prepare(self.repo)
        self.assertFalse((self.workspace / "tree-atlas").exists())


if __name__ == "__main__":
    unittest.main()
