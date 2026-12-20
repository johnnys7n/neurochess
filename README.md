# [![NeuroChess • Play Maia](docs/banner.svg)](https://johnnys7n.github.io/neurochess/)

*Pixel chess with Maia-2 and a personalized reinforcement learning policy*

**[Play a game](https://johnnys7n.github.io/neurochess/)** · [Python notebook](opening_lab.ipynb) · [How it learns](#how-does-it-learn) · [A short history of RL](#a-short-history-of-rl) · [Run it locally](#run-it-locally)

What happens if you play the same opening against a chess bot every day? I built NeuroChess so you can play a few games, peek at the probabilities, and see exactly what changed.

You play White. Black has two things going for it.

- **A feel for human chess.** [Maia-2](https://arxiv.org/abs/2409.20553) learned to predict human moves from recorded games. That’s **supervised learning**. Its weights stay fixed while you play.
- **A memory for your openings.** A separate policy learns from wins, draws, and losses in Adaptive mode. That’s where **reinforcement learning (RL)** comes in. I use REINFORCE to adjust how often Black picks each of Maia’s top three replies to your first move.

Try the same opening twice and see if you can spot what changed. You can play entirely in your browser or [play in a Python terminal](#run-it-locally). Both use the same [Python opening policy](neurochess/policy.py).

[![NeuroChess board with the Maia-2 rival and game controls against a pixel-art sunset](docs/game.png)](https://johnnys7n.github.io/neurochess/)

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> Try this in two games

1. Pick **Medium** and move the pawn from e2 to e4. Drag it, tap the two squares, or use Tab and Enter.
2. Open **Inside the AI** after Black replies. The first chart shows what Maia predicted. The second zooms in on three possible replies. The arrow marks the move it played.
3. Finish the game and reopen the panel. Compare the opening probabilities before and after. A resignation counts as a win for Maia. **New game** discards an unfinished game.
4. Hit **Rematch** and play e4 again at the same difficulty. Even if Maia makes the same move, its probability may have changed. Try **Frozen** to see the original policy again.

Stuck? **Hint** highlights a move Maia expects a human to play. You can open the clock-shaped history icon to review the moves.

<a name="how-does-it-learn"></a>

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> How does it learn?

Imagine I offer you three replies to e4 and ask you to pick one. After the game I tell you the result. You never see how the other two replies would have worked out. How do you decide what to try next time?

That little experiment is a **contextual bandit**, a one-decision version of reinforcement learning. The rest of the chess game provides feedback for the decision.

| RL concept | What it means here |
| --- | --- |
| Context | Your first move and the difficulty. Medium e4 has a separate memory from Hard e4. |
| Actions | Maia's three most likely legal replies. |
| Policy | The probabilities used to pick among those replies. |
| Reward | From Black's perspective, a win earns +1, a draw 0, and a loss −1. |
| Baseline | Black's average reward in earlier adaptive games with that context. It starts at zero. |
| Exploration | In 9% of adaptive games, choose uniformly among the three replies. Otherwise sample from the learned policy. |

### A real opening, one hypothetical result

Here are the [reference model predictions](tests/positions.json) after **1. e4** on Medium. Suppose the opening policy picks **1…Nf6** and Black wins the first game. The [Python demo](neurochess/demo.py) gives these numbers.

| Black's move | Maia, across all legal replies | Top three, before | Top three, after |
| --- | ---: | ---: | ---: |
| Knight g8 → f6 | 29.30% | 47.18% | 58.34% |
| Knight b8 → c6 | 25.79% | 41.53% | 31.62% |
| Pawn e7 → e5 | 7.01% | 11.29% | 10.04% |

Why did 29% become 47% before a single update? Together the three moves held 62.1% of Maia's probability. Dividing 29.3 by 62.1 gives the knight's share of that smaller pool. The last two columns show the policy before mixing in uniform exploration.

Now try e4 again on Medium. Maia still gives the knight move about **29%** across all legal replies. The opening policy now gives it **58%** among the three candidates. Same board, same neural network, different odds of facing that knight.

Here's the tricky part. Maybe that knight move helped. Maybe you hung your queen on move 32. The reward looks identical either way. This is the **credit assignment problem**. A single win gives the learner noisy evidence about an opening. It cannot prove the opening caused the win.

### What actually changes?

The opening policy keeps one adjustable number per reply. [REINFORCE](https://link.springer.com/article/10.1007/BF00992696) increases the preference for a sampled reply when the result beats its baseline and decreases it when the result falls short. A draw can therefore be good news for a rival that usually loses.

Only **Black's first reply** gets this update. Later moves come directly from Maia's distribution over legal moves. The network weights stay fixed throughout. Frozen mode ignores the learned preferences and turns off uniform exploration. The browser still records the game in your history. Sampling still gives it variety.

<details>
<summary><strong>Show me the math behind the update</strong></summary>

For each of the three moves, add a learned bias to the log of its initial probability. A softmax turns the scores into a policy π. The distribution that actually selects the action is μ, which includes exploration.

```text
π = softmax(log(base) + bias)
μ = 0.91 × π + 0.09 / 3
advantage = reward − previous mean reward
share = 0.91 × π(chosen) / μ(chosen)
bias[i] += 0.55 × advantage × share × (indicator[i was chosen] − π[i])
```

The share term comes from differentiating log μ. It accounts for the chance that the action came from the uniform part of the mixture. Biases are clipped to [−4, 4] to limit extreme preferences. The running mean is updated **after** the gradient step so the current reward doesn't leak into its own baseline.

Follow [`choose` and `update`](neurochess/policy.py) in Python or [try the notebook](opening_lab.ipynb) to see what a draw does after a loss. [Spinning Up's policy gradient walkthrough](https://spinningup.openai.com/en/latest/spinningup/rl_intro3.html) is a helpful next read.

</details>

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> Meet Maia-2

The [University of Toronto CSSLab team](https://github.com/CSSLab/maia2) trained Maia-2 to predict what people at different skill levels would play. That's **supervised learning**. A recorded human move gives the network a target. The [Maia-2 paper](https://arxiv.org/abs/2409.20553) explains how skill information changes its predictions.

NeuroChess uses the **Rapid** checkpoint. Convolutional layers extract board features, then a transformer uses both players' skill embeddings in its attention mechanism. The game sets both inputs to the same level to model peers. Easy, Medium and Hard use 1100, 1500 and 1900 respectively. Those numbers describe the inputs. We haven't measured the bot's competitive rating.

For each move, the game encodes the position in 18 planes covering pieces, turn, castling rights and en passant. Black's positions are mirrored so the network always sees the moving side as White. We keep the move prediction head, filter out illegal actions with chess.js in the browser or python-chess in the terminal, and normalize the remaining scores. A high probability means a human move looks likely. Even a popular move can be a blunder.

The first visit downloads roughly 40 MiB of model weights plus the WebAssembly runtime. A worker runs [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) while the board stays interactive. The browser caches the model when available and stores results and opening preferences in IndexedDB. **Inside the AI → Reset training and record** clears that local history. Other visitors get their own rival.

<a name="a-short-history-of-rl"></a>

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> A short history of RL

Chess is one place to see a much older idea at work. Can a learner improve from the consequences of its choices?

- **1988 — Learning from predictions.** Richard Sutton's [temporal-difference paper](https://doi.org/10.1007/BF00115009) showed how a prediction can improve from the next prediction, even before the final outcome arrives.
- **1992 — Two ways to choose.** Watkins and Dayan's [Q-learning](https://link.springer.com/article/10.1007/BF00992698) estimates the value of actions. Ronald Williams's [REINFORCE](https://link.springer.com/article/10.1007/BF00992696) directly adjusts the probabilities of choosing them. NeuroChess uses the second approach.
- **2013–2015 — Arcade games.** DeepMind's [DQN work](https://arxiv.org/abs/1312.5602) combined Q-learning with a neural network that could learn to play Atari games from pixels.
- **2016 — AlphaGo.** DeepMind combined human game records, reinforcement learning through self-play, and tree search. AlphaGo beat Lee Sedol 4–1. The [original paper](https://doi.org/10.1038/nature16961) describes how policy and value networks guided search.
- **2017–2018 — Starting from the rules.** [AlphaGo Zero](https://doi.org/10.1038/nature24270) learned Go through self-play without human game examples. [AlphaZero](https://doi.org/10.1126/science.aar6404) brought the approach to chess and shogi too.
- **2018 — Google Brain and real robots.** In a separate line of research, [Google Brain and X](https://research.google/blog/scalable-deep-reinforcement-learning-for-robotic-manipulation/) used [QT-Opt](https://arxiv.org/abs/1806.10293) to learn robotic grasping from real attempts. Imagine replacing the board with a camera image and the win signal with “did the robot pick it up?”

AlphaZero and Maia ask different questions. AlphaZero used self-play and search to find strong moves. Maia asks what a person would likely play. NeuroChess takes Maia's suggestions and asks one more question. Which of these opening replies has worked against **you**?

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> Which algorithm would you try next?

| Approach | What would it learn in chess? | What's the tradeoff? |
| --- | --- | --- |
| [Contextual bandit](https://arxiv.org/abs/1003.0146) with REINFORCE | How often to play each opening reply | Easy to inspect. A game gives just one noisy training signal. |
| Q-learning or DQN | How valuable each move is in a position, using estimates of future value | Can update during play. Full chess has an enormous number of positions. |
| [Actor–critic](https://arxiv.org/abs/1602.01783) | An actor picks moves and a critic estimates how promising the position is | A good critic can reduce update noise. It also needs training data. |
| [PPO](https://arxiv.org/abs/1707.06347) | A policy trained on batches of experience, often with a critic | The clipped objective discourages large updates. A single visitor provides very few games for those batches. |
| AlphaZero-style self-play | A policy and value network guided by Monte Carlo tree search | Can discover new strategies and needs substantial training and search compute. |

<a name="run-it-locally"></a>

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> Run it locally

Start in the repository root. If you're curious about the math, `python3 -m neurochess.demo` runs the e4 walkthrough with just the standard library. It also simulates 500 games with made-up win probabilities so you can check whether the learner finds the best reply in a controlled setting.

### Play in Python

The converted Maia-2 model ships with the repo. Python 3.12 is the version I tested.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m neurochess --level medium
```

You're White. Type `e4` or `e2e4`, then ask for a `hint` if you get stuck. Once Black has replied, `resign` gives Black a win and `quit` leaves the game unfinished. Run the command again for a rematch.

- Try `--level easy` or `--level hard` to change Maia's skill input. Add `--frozen` to play without reading or updating your preferences.
- The terminal saves opening preferences in `~/.neurochess/openings.json`, separate from your browser history. Use `--memory trial.json` for a fresh experiment and `--seed 41` to reproduce the random draws.

### Tinker with the learner

Open [the notebook](opening_lab.ipynb) to change the first move, play out a hypothetical win or loss, and compare Adaptive with Frozen across 20 random seeds. The notebook runs [Maia](neurochess/maia.py) locally and leaves your saved preferences alone. To run it in JupyterLab after the setup above, use

```sh
.venv/bin/python -m pip install jupyterlab
.venv/bin/python -m jupyterlab opening_lab.ipynb
```

### Play on the pixel board

The TypeScript app draws the board, handles drag and drop, and runs Maia in a Web Worker. MicroPython runs the same `policy.py` in your browser through WebAssembly. You can host the whole thing on GitHub Pages without a Python server.

With Node.js 24 installed, run `npm ci` and `npm run dev`. Open the URL printed by Vite, usually [localhost:5173/neurochess/](http://localhost:5173/neurochess/).

| Command | What to look for |
| --- | --- |
| `.venv/bin/python -m unittest discover -s tests` | Check the terminal game, learning, saved preferences and Python inference against 18 PyTorch reference cases. |
| `npm test` | Check the browser's Python bridge, frozen mode, special moves and WebAssembly inference against the same reference cases. |
| `npm run build` | Type-check and build the static site in `dist/`. GitHub Actions tests and publishes the main branch to Pages. |

<details>
<summary><strong>Play with the original PyTorch checkpoint or reproduce the model export</strong></summary>

Use Python 3.12 from the repository root. This pins the upstream source and uses the dependency versions from the reference run.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r tools/requirements.txt
git clone https://github.com/CSSLab/maia2.git .venv/maia2-source
git -C .venv/maia2-source checkout f2a55e6d616907c092aad73cde7db9fbcb863515
PYTHONPATH=.venv/maia2-source .venv/bin/python -m neurochess --pytorch .venv/checkpoints
```

The first game downloads the Rapid checkpoint. To regenerate the bundled ONNX model and test the browser code, install the Node dependencies as above, then run

```sh
PYTHONPATH=.venv/maia2-source .venv/bin/python tools/export.py .venv/checkpoints
npm test
```

[The exporter](tools/export.py) downloads the official checkpoint through Maia's loader, which verifies its checksum. It drops the unused prediction heads and stores large weights in half precision while keeping calculations in single precision. It also exports the move vocabulary and reference cases.

Across six positions and three skill settings, the largest absolute difference between the WASM probabilities and the rounded Python references was about **0.046 percentage points** in the reference run. This checks numerical agreement on those examples. It says nothing about Elo or whether the adaptive policy wins more often.

When replacing the model, change the cache version in [the worker](src/engine.worker.ts) so existing visitors receive the new weights.

</details>

## <img src="public/rival.svg" width="32" align="absmiddle" alt=""> Credits

Huge amazing thanks to the creators of Maia-2 Rapid, CSSLab! [Model license](public/MAIA-LICENSE.txt) · [Library, icon and font notices](public/NOTICES.txt) · [Maia-2 paper](https://arxiv.org/abs/2409.20553)
