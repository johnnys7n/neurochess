"""Thin JSON boundary for MicroPython. The game loads policy.py first."""

import json


def decide_json(payload):
    options, context, memory, adaptive, draws = json.loads(payload)
    stream = iter(draws)
    choice = choose(options, context, memory, adaptive, lambda: next(stream))
    return json.dumps(choice)


def finish_json(payload):
    return json.dumps(finish(*json.loads(payload)))


def sample_json(payload):
    return sample(*json.loads(payload))
