"""Play NeuroChess from a terminal with the same opening policy as the browser."""

import argparse
import json
from pathlib import Path
from random import Random
from tempfile import NamedTemporaryFile

import chess

from . import policy
from .maia import LEVELS, Maia, TorchMaia


def draw_board(board):
    print()
    for rank, line in enumerate(str(board).splitlines()):
        print(8 - rank, line)
    print("  a b c d e f g h")


def outcome(board):
    # Match the browser: stop at the third occurrence of the current position
    # or 100 reversible half-moves. Do not claim a draw one move in advance.
    if board.is_checkmate():
        return (1 if board.turn == chess.WHITE else -1), "Checkmate"
    if board.is_stalemate():
        return 0, "Stalemate"
    if board.is_insufficient_material():
        return 0, "Insufficient material"
    if board.is_repetition(3):
        return 0, "Threefold repetition"
    if board.is_fifty_moves():
        return 0, "Fifty-move rule"
    return None


def save(path, memory):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile("w", dir=path.parent, delete=False) as file:
        json.dump(memory, file, indent=2)
        file.write("\n")
    Path(file.name).replace(path)


def play(engine, skill, memory, adaptive, rng):
    """Return the opening decision and final reward. Abandoned games return None."""
    board = chess.Board()
    decision = None
    print("You play White. Try e4 or e2e4. Commands: hint, resign, quit.")
    while True:
        result = outcome(board)
        if result:
            draw_board(board)
            reward, reason = result
            break

        if board.turn == chess.WHITE:
            draw_board(board)
            text = input("Your move > ").strip()
            if text == "quit":
                return None
            if text == "resign":
                if decision is None:
                    return None
                reward, reason = 1, "Resignation"
                break
            if text == "hint":
                move = engine.predict(board, skill)[0]["uci"]
                print("Maia suggests", board.san(chess.Move.from_uci(move)))
                continue
            try:
                move = board.parse_san(text)
                if not move:  # python-chess also accepts a null move for analysis.
                    raise ValueError
            except ValueError:
                print("Try a legal move in algebraic or coordinate notation.")
                continue
            board.push(move)
        else:
            options = engine.predict(board, skill)
            if decision is None:
                first_move = chess.Board().san(board.peek())
                context = f"{skill}/{first_move}"
                decision = policy.choose(
                    options, context, memory.get(context), adaptive, rng.random
                )
                reply = decision["selected"]
            else:
                reply = policy.sample(options, rng.random())
            move = chess.Move.from_uci(reply)
            print("Maia plays", board.san(move))
            board.push(move)

    print(reason, {1: "0-1", 0: "½-½", -1: "1-0"}[reward])
    return decision, reward


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--level", choices=LEVELS, default="medium")
    parser.add_argument("--frozen", action="store_true", help="Ignore and preserve learned preferences")
    parser.add_argument("--seed", type=int, help="Reproduce a sequence of sampled moves")
    parser.add_argument("--memory", type=Path, default=Path.home() / ".neurochess" / "openings.json")
    parser.add_argument("--pytorch", type=Path, metavar="CHECKPOINT_DIR",
                        help="Use the upstream PyTorch model instead of bundled ONNX")
    args = parser.parse_args()
    engine = TorchMaia(args.pytorch) if args.pytorch else Maia()
    memory = {}
    if not args.frozen and args.memory.exists():
        memory = json.loads(args.memory.read_text())

    result = play(engine, LEVELS[args.level], memory, not args.frozen, Random(args.seed))
    if result is None or args.frozen:
        return

    decision, reward = result
    context = decision["context"]
    summary = policy.finish(decision, memory.get(context), reward)
    memory[context] = summary["memory"]
    save(args.memory, memory)
    print("Opening policy before and after this game")
    for before, after in zip(decision["probs"], summary["after"]):
        print(f"{before['uci']}   {before['p']:7.2%} → {after['p']:7.2%}")


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        print("\nGoodbye.")
