import importlib.util
import json
import pathlib
import re
import tempfile
import unittest

HERE = pathlib.Path(__file__).parent


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


shards = load("ui-shards")
results = load("merge-test-results")


class ShardTests(unittest.TestCase):
    def test_named_classes_exist_once(self):
        source = "".join(p.read_text() for p in (HERE.parent / "AIDRUITests").glob("*.swift"))
        classes = set(re.findall(r"class (\w+): XCTestCase", source))
        named = [n for names in shards.NAMED for n in names]
        self.assertEqual(len(named), len(set(named)))
        self.assertLessEqual(set(named + shards.EXCLUDED), classes)

    def test_last_shard_takes_everything_else(self):
        last = shards.filters(shards.SHARDS)
        self.assertEqual(last[0], "-only-testing:AIDRUITests")
        skipped = {f.rsplit("/", 1)[1] for f in last[1:]}
        self.assertEqual(skipped, {n for names in shards.NAMED for n in names} | set(shards.EXCLUDED))

    def test_workflow_matrix_runs_every_shard(self):
        workflow = (HERE.parents[2] / ".github/workflows/ios.yml").read_text()
        matrix = ", ".join(str(n) for n in range(1, shards.SHARDS + 1))
        self.assertIn(f"shard: [{matrix}]", workflow)
        self.assertIn(f"build/summary {shards.SHARDS}\n", workflow)


class MergeTests(unittest.TestCase):
    def merge(self, summaries, count):
        with tempfile.TemporaryDirectory() as tmp:
            parts = pathlib.Path(tmp)
            for shard, summary in summaries.items():
                (parts / f"ui-{shard}.json").write_text(json.dumps(summary))
            return results.merge(parts, parts / "out", count)

    def test_counts_add_up_and_a_missing_shard_fails(self):
        one = {"result": "Passed", "passedTests": 2, "startTime": 10, "finishTime": 20}
        two = {"result": "Passed", "passedTests": 3, "startTime": 5, "finishTime": 15}
        merged = self.merge({1: one, 2: two}, 2)
        self.assertEqual((merged["result"], merged["passedTests"]), ("Passed", 5))
        self.assertEqual((merged["startTime"], merged["finishTime"]), (5, 20))
        self.assertEqual(self.merge({1: one}, 2)["result"], "Failed")


if __name__ == "__main__":
    unittest.main()
