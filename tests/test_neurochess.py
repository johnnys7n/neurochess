"""Behavior checks for native play, model conversion and online learning."""

import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from random import Random
from unittest.mock import patch

import chess

from neurochess import policy
from neurochess.__main__ import main, outcome, play
from neurochess.demo import CONTEXT, ROOT, e4_candidates, simulate
from neurochess.maia import Maia


class LearningTests(unittest.TestCase):
    def test_reference_update(self):
        choice = policy.choose(e4_candidates(), CONTEXT, rand=lambda: 0.25)
        self.assertEqual(choice["selected"], "g8f6")
        self.assertAlmostEqual(choice["probs"][0]["p"], 0.47181964573268914)
        result = policy.finish(choice, None, 1)
        self.assertAlmostEqual(result["after"][0]["p"], 0.5834289018310843)
        self.assertEqual(result["memory"]["baseline"], 1)

    def test_exploration_and_frozen_play(self):
        draws = iter([0.01, 0.99])
        choice = policy.choose(e4_candidates(), CONTEXT, rand=lambda: next(draws))
        self.assertTrue(choice["explored"])
        self.assertEqual(choice["selected"], "e7e5")
        saved = policy.update(choice, None, -1)
        frozen = policy.choose(e4_candidates(), CONTEXT, saved, False, lambda: 0.1)
        self.assertEqual(frozen["probs"], choice["base"])
        self.assertFalse(frozen["explored"])
        self.assertEqual(policy.finish(frozen, saved, 1, False)["memory"], saved)

    def test_baseline_is_pre_update_mean(self):
        choice = policy.choose(e4_candidates(), CONTEXT, rand=lambda: 0.25)
        memory = policy.update(choice, None, -1)
        next_choice = policy.choose(e4_candidates(), CONTEXT, memory, rand=lambda: 0.1)
        result = policy.finish(next_choice, memory, 0)
        self.assertEqual(result["memory"]["baseline"], -0.5)
        self.assertGreater(result["after"][0]["p"], next_choice["probs"][0]["p"])
        self.assertEqual(memory["n"], 1)

    def test_seeded_experiment_matches_original_demo(self):
        self.assertEqual(simulate(False)[-100:].count(1), 49)
        self.assertEqual(simulate(True)[-100:].count(1), 65)


class GameTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = Maia()

    def test_native_policy_against_pytorch_fixtures(self):
        fixtures = json.loads((ROOT / "tests/positions.json").read_text())
        for case in fixtures:
            board = chess.Board(case["fen"])
            options = self.engine.predict(board, case["skill"])
            expected = case["probabilities"]
            self.assertEqual({item["uci"] for item in options}, set(expected))
            self.assertAlmostEqual(sum(item["p"] for item in options), 1.0)
            for item in options:
                self.assertAlmostEqual(item["p"], expected[item["uci"]], delta=0.002)

    def test_promotion_castling_and_en_passant(self):
        for fen in (
            "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",
            "4k3/8/8/8/8/8/1p6/4K3 b - - 0 1",
            "r3k2r/8/8/8/3Pp3/8/8/R3K2R b KQkq d3 0 1",
        ):
            board = chess.Board(fen)
            options = self.engine.predict(board, 5)
            self.assertEqual({o["uci"] for o in options}, {m.uci() for m in board.legal_moves})
            self.assertEqual(board.fen(), fen)

    def test_checkmate_and_draw(self):
        board = chess.Board()
        for san in ["f3", "e5", "g4", "Qh4#"]:
            board.push_san(san)
        self.assertEqual(outcome(board), (1, "Checkmate"))
        self.assertEqual(self.engine.predict(board, 5), [])
        board.reset()
        for san in ["Nf3", "Nf6", "Ng1", "Ng8"] * 2:
            board.push_san(san)
        self.assertEqual(outcome(board), (0, "Threefold repetition"))

    def test_invalid_input_hint_and_abandon(self):
        with patch("builtins.input", side_effect=["--", "e5", "hint", "e4", "quit"]):
            with redirect_stdout(io.StringIO()) as display:
                self.assertIsNone(play(self.engine, 5, {}, True, Random(41)))
        self.assertIn("suggests", display.getvalue())
        self.assertIn("Maia plays", display.getvalue())

    def test_resign_persist_rematch_and_frozen(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "test.json"
            for flags, count in [([], 1), (["--frozen"], 1), ([], 2)]:
                with (
                    patch("sys.argv", ["neurochess", "--memory", str(path), *flags]),
                    patch("neurochess.__main__.Maia", return_value=self.engine),
                    patch("builtins.input", side_effect=["e2e4", "resign"]),
                    redirect_stdout(io.StringIO()),
                ):
                    main()
                self.assertEqual(json.loads(path.read_text())[CONTEXT]["n"], count)


if __name__ == "__main__":
    unittest.main()
