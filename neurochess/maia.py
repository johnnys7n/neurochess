"""Human move prediction with Maia-2 Rapid, independent of the opening learner."""

import json
from pathlib import Path

import chess
import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).resolve().parents[1]
# Maia represents a player's skill as a category. The human and the rival
# use the same category, matching the exporter's peer-to-peer setting.
LEVELS = {"easy": 1, "medium": 5, "hard": 9}


def encode(board: chess.Board) -> np.ndarray:
    """Map a position, already oriented to White, to Maia's 18 feature planes."""
    planes = np.zeros((1, 18, 8, 8), dtype=np.float32)
    for square, piece in board.piece_map().items():
        channel = piece.piece_type - 1 + (0 if piece.color == chess.WHITE else 6)
        row, column = divmod(square, 8)
        planes[0, channel, row, column] = 1

    planes[0, 12] = 1
    for color, offset in [(chess.WHITE, 13), (chess.BLACK, 15)]:
        planes[0, offset] = board.has_kingside_castling_rights(color)
        planes[0, offset + 1] = board.has_queenside_castling_rights(color)
    if board.has_legal_en_passant():
        row, column = divmod(board.ep_square, 8)
        planes[0, 17, row, column] = 1
    return planes


class Maia:
    """Load the bundled checkpoint once and reuse it throughout a match."""

    def __init__(self):
        moves = json.loads((ROOT / "src/moves.json").read_text())
        self.move_index = {uci: i for i, uci in enumerate(moves)}
        self.session = ort.InferenceSession(
            str(ROOT / "public/maia-rapid.onnx"), providers=["CPUExecutionProvider"]
        )

    def predict(self, board: chess.Board, skill: int) -> list[dict]:
        # For Black, swap colors and flip ranks. The user still needs moves
        # in the original coordinates, so leave the original board untouched.
        moves = sorted(board.legal_moves, key=lambda move: move.uci())
        if not moves:
            return []
        black = board.turn == chess.BLACK
        model_board = board.mirror() if black else board
        inputs = {
            "board": encode(model_board),
            "skill": np.array([skill], dtype=np.int64),
        }
        logits = self.session.run(["logits"], inputs)[0][0]

        # Applying softmax *after* the legal move mask lets us interpret the
        # remaining scores as a distribution over playable moves.
        indices = []
        for move in moves:
            key = move
            if black:
                key = chess.Move(
                    chess.square_mirror(move.from_square),
                    chess.square_mirror(move.to_square),
                    promotion=move.promotion,
                )
            indices.append(self.move_index[key.uci()])
        scores = logits[indices].astype(np.float64)
        weights = np.exp(scores - scores.max())
        options = [
            {"uci": move.uci(), "p": float(p)}
            for move, p in zip(moves, weights / weights.sum())
        ]
        return sorted(options, key=lambda option: -option["p"])


class TorchMaia:
    """Optional reference backend using CSSLab's original PyTorch checkpoint."""

    def __init__(self, checkpoint_dir: Path):
        # Keep the research dependencies optional for ordinary games.
        from maia2 import inference, model

        self.network = model.from_pretrained(
            "rapid", device="cpu", save_root=str(checkpoint_dir)
        ).eval()
        self.prepared = inference.prepare()

    def predict(self, board: chess.Board, skill: int) -> list[dict]:
        from maia2 import inference

        if not any(board.legal_moves):
            return []
        elo = 1000 + 100 * skill
        probabilities, _ = inference.inference_each(
            self.network, self.prepared, board.fen(), elo, elo
        )
        # The reference API rounds to four decimals. Restore unit mass before
        # sampling to avoid assigning the rounding residual to the last move.
        mass = sum(probabilities.values())
        return [{"uci": uci, "p": p / mass} for uci, p in probabilities.items()]
