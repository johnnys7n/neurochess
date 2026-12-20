"""Export Maia-2 Rapid for the browser and compare it with the original model.

Run this once when changing the model. Playing the game only needs the exported
files. See the README for the Python environment and checkpoint location.
"""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import chess
import numpy as np
import onnx
import onnxruntime as ort
import torch
from maia2 import inference, model, utils
from onnx import TensorProto, helper, numpy_helper


ROOT = Path(__file__).resolve().parents[1]
SKILL_LEVELS = (1100, 1500, 1900)
# Absolute probability error of 0.002 corresponds to 0.2 percentage points.
MAX_ERROR = 0.002
# Vary the side to move and include positions with castling and en passant.
OPENINGS = (
    "",
    "e4",
    "d4 d5 c4",
    "e4 c5 Nf3 Nc6 Bb5",
    "e4 e5 Nf3 Nc6 Bc4 Bc5",
    "e4 h5 e5 d5",
)


class MovePolicy(torch.nn.Module):
    """Expose only the move logits that the game needs."""

    def __init__(self, maia: torch.nn.Module) -> None:
        super().__init__()
        self.maia = maia

    def forward(self, board: torch.Tensor, skill: torch.Tensor) -> torch.Tensor:
        # Maia conditions on both players' skills. I use the same bucket for
        # both so that changing difficulty represents a different peer group.
        logits, _, _ = self.maia(board, skill, skill)
        return logits


def export_policy(maia: torch.nn.Module, path: Path) -> None:
    """Trace a single position, then reduce the size of the downloaded weights."""
    example_board = torch.zeros(1, 18, 8, 8)
    example_skill = torch.tensor([5])
    torch.onnx.export(
        MovePolicy(maia).eval(),
        (example_board, example_skill),
        path,
        opset_version=17,
        input_names=["board", "skill"],
        output_names=["logits"],
        dynamo=False,
    )

    # Large matrices dominate the download. Store those at half precision and
    # cast them back before arithmetic so the browser can use FP32 operators.
    # A cast cannot recover discarded bits, so we measure the effect below.
    exported = onnx.load(path)
    for weight in list(exported.graph.initializer):
        values = numpy_helper.to_array(weight)
        if values.dtype != np.float32 or values.size < 2048:
            continue

        name = weight.name
        half_name = name + "_half"
        weight.CopyFrom(numpy_helper.from_array(values.astype(np.float16), half_name))
        cast = helper.make_node("Cast", [half_name], [name], to=TensorProto.FLOAT)
        exported.graph.node.insert(0, cast)

    onnx.checker.check_model(exported)
    onnx.save(exported, path)


def validate(maia: torch.nn.Module, path: Path) -> list[dict]:
    """Compare legal move distributions and save PyTorch targets for the JS test."""
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    prepared = inference.prepare()
    move_index, skill_buckets, _ = prepared
    cases = []

    for line in OPENINGS:
        board = chess.Board()
        for move in line.split():
            board.push_san(move)
        fen = board.fen()

        for elo in SKILL_LEVELS:
            reference, _ = inference.inference_each(maia, prepared, fen, elo, elo)
            planes, skill, _, legal = inference.preprocessing(
                fen, elo, elo, skill_buckets, move_index
            )
            inputs = {
                "board": planes.unsqueeze(0).numpy(),
                "skill": np.array([skill], dtype=np.int64),
            }
            logits = torch.from_numpy(session.run(["logits"], inputs)[0][0])
            # Normalize only over legal moves. Otherwise even an impossible
            # move can change the probability assigned to a legal alternative.
            probabilities = logits.masked_fill(~legal.bool(), -torch.inf).softmax(dim=0)

            errors = []
            for move, target in reference.items():
                # The reference API returns ordinary board coordinates. The
                # network always sees the side to move at the bottom as White.
                key = move if board.turn == chess.WHITE else utils.mirror_move(move)
                prediction = probabilities[move_index[key]].item()
                errors.append(abs(prediction - target))

            max_error = max(errors)
            print(f"{line or 'Starting position':24} {elo}   max error {max_error:.6f}")
            if not torch.isfinite(probabilities).all() or max_error > MAX_ERROR:
                raise ValueError(f"Policy mismatch at {fen} for skill {elo}")
            cases.append({"fen": fen, "skill": skill, "probabilities": reference})

    return cases


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint_dir", type=Path, help="Cache for rapid_model.pt")
    args = parser.parse_args()

    torch.set_num_threads(2)
    maia = model.from_pretrained("rapid", device="cpu", save_root=str(args.checkpoint_dir))
    maia.eval()

    # Keep the previous working model intact if any comparison fails.
    destination = ROOT / "public" / "maia-rapid.onnx"
    with TemporaryDirectory(dir=destination.parent) as work:
        candidate = Path(work) / destination.name
        export_policy(maia, candidate)
        cases = validate(maia, candidate)
        candidate.replace(destination)

    vocabulary = utils.get_all_possible_moves()
    (ROOT / "src/moves.json").write_text(json.dumps(vocabulary) + "\n")
    (ROOT / "tests/positions.json").write_text(json.dumps(cases, indent=2) + "\n")


if __name__ == "__main__":
    main()
