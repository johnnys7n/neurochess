"""A contextual bandit for Black's first reply.

This module runs unchanged in the browser. It uses only the Python standard
library and accepts ordinary dictionaries so a saved policy is easy to inspect.
Each context (e.g. "5/e4") has its own bias estimates and reward baseline.
"""

import math
import random

EXPLORATION = 0.09
LEARNING_RATE = 0.55
BIAS_LIMIT = 4.0


def distribution(candidates, memory=None):
    """Renormalize Maia's predictions with a learned preference per move."""
    bias = (memory or {}).get("bias", {})
    if not candidates:
        raise ValueError("At least one legal move is required")

    # The logits are log(p) + bias. Exponentiating gives p * exp(bias).
    # Biases are bounded, so the direct calculation is numerically stable.
    weights = [
        max(move["p"], 1e-12) * math.exp(bias.get(move["uci"], 0.0))
        for move in candidates
    ]
    total = sum(weights)
    return [
        {"uci": move["uci"], "p": weight / total}
        for move, weight in zip(candidates, weights)
    ]


def sample(options, roll):
    """Use one uniform draw in [0, 1) to select a move from a distribution."""
    for move in options:
        roll -= move["p"]
        if roll <= 0:
            return move["uci"]
    # Floating-point sums can fall a few ulps short of one.
    return options[-1]["uci"]


def choose(options, context, memory=None, adaptive=True, rand=random.random):
    """Return a snapshot of the decision, leaving memory unchanged.

    The caller supplies a random number generator for reproducible experiments.
    We keep the probabilities used at decision time because the reward arrives
    only when the game ends.
    """
    top_three = sorted(options, key=lambda move: -move["p"])[:3]
    base = distribution(top_three)
    probs = distribution(base, memory if adaptive else None)
    explored = adaptive and rand() < EXPLORATION
    if explored:
        selected = probs[int(rand() * len(probs))]["uci"]
    else:
        selected = sample(probs, rand())

    return {
        "context": context,
        "base": base,
        "probs": probs,
        "selected": selected,
        "explored": explored,
    }


def update(choice, memory, reward):
    """Apply one REINFORCE step to a completed adaptive game.

    Rewards are from Black's perspective. A draw can be better than expected
    for an opening that usually loses. That is why we subtract the *previous*
    mean reward before incorporating this result into the baseline.
    """
    if reward not in (-1, 0, 1):
        raise ValueError("Expected a chess reward of -1, 0, or 1")
    old = memory or {"bias": {}, "n": 0, "baseline": 0.0}
    bias = old["bias"].copy()
    advantage = reward - old["baseline"]
    probs = choice["probs"]
    selected = choice["selected"]

    # We sample from a mixture of the policy and uniform exploration.
    # Differentiating log(mixture) gives a scaled log-softmax gradient.
    # This correction applies even if the random branch picked the move.
    chosen_prob = next(move["p"] for move in probs if move["uci"] == selected)
    policy_mass = (1 - EXPLORATION) * chosen_prob
    mixture_prob = policy_mass + EXPLORATION / len(probs)
    share = policy_mass / mixture_prob

    for move in probs:
        uci = move["uci"]
        gradient = share * (int(uci == selected) - move["p"])
        step = LEARNING_RATE * advantage * gradient
        proposed = bias.get(uci, 0.0) + step
        bias[uci] = max(-BIAS_LIMIT, min(BIAS_LIMIT, proposed))

    count = old["n"] + 1
    return {"bias": bias, "n": count, "baseline": old["baseline"] + advantage / count}


def finish(choice, memory, reward, adaptive=True):
    """Return the new context and the probabilities shown in the results panel."""
    if not adaptive:
        return {"memory": memory, "after": choice["base"]}
    learned = update(choice, memory, reward)
    return {"memory": learned, "after": distribution(choice["base"], learned)}
