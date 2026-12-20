"""Reproduce the e4 walkthrough and a small controlled learning experiment."""

import json
from pathlib import Path

from . import policy

ROOT = Path(__file__).resolve().parents[1]
CONTEXT = "5/e4"


def e4_candidates():
    """Use the rounded PyTorch reference values, no model download needed."""
    positions = json.loads((ROOT / "tests/positions.json").read_text())
    after_e4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b"
    case = next(
        row for row in positions
        if row["skill"] == 5 and row["fen"].startswith(after_e4)
    )
    return [{"uci": move, "p": p} for move, p in case["probabilities"].items()]


def simulate(adaptive, games=500, seed=567):
    """Replace the rest of each game with a coin flip of known probability.

    I give the second candidate a 70% win chance and the others 30%. This is
    a deliberately synthetic test of learning, not an estimate of chess Elo.
    """
    options = e4_candidates()
    memory = None
    rewards = []

    def draw():
        # Keep the original demo's random stream so the port is comparable.
        nonlocal seed
        seed = seed * 16807 % 2147483647
        return seed / 2147483647

    for _ in range(games):
        choice = policy.choose(options, CONTEXT, memory, adaptive, draw)
        win_probability = 0.7 if choice["selected"] == options[1]["uci"] else 0.3
        reward = 1 if draw() < win_probability else -1
        memory = policy.finish(choice, memory, reward, adaptive)["memory"]
        rewards.append(reward)
    return rewards


def main():
    options = e4_candidates()
    choice = policy.choose(options, CONTEXT, rand=lambda: 0.25)
    result = policy.finish(choice, None, reward=1)

    print("After 1. e4 on Medium, suppose Black wins with 1...Nf6.")
    print("Move       Maia    Before     After")
    for raw, before, after in zip(options, choice["probs"], result["after"]):
        print(f"{raw['uci']}   {raw['p']:8.2%}  {before['p']:8.2%}  {after['p']:8.2%}")

    for mode in ("Frozen", "Adaptive"):
        rewards = simulate(adaptive=mode == "Adaptive")
        print(f"{mode} wins in the last 100 simulated games: {rewards[-100:].count(1)}")


if __name__ == "__main__":
    main()
