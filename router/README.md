# Router routes (town/npc)

`make_town_recipes.py` writes `config.yaml` from `config.base.yaml`. Every NPC turn is classified by ONE D3 choice question
("turn", 10 labels) plus the existing yes/no "hard" question: no extra D3 calls. All routes use the same model
(Qwen4-35B-A3B); a route changes thinking, the token budget and a short system-prompt overlay (inserted into the system prompt).

| Label (turn) | Decision (meter name) | Thinking | max_tokens default | Overlay (summary) |
|---|---|---|---|---|
| (metadata town_role=director) | director | on | none | none |
| work, or hard=yes | think | on | none | check numbers/facts, answer plainly |
| deception | scheme | on | 700 | stay in character, mislead convincingly if it is you, notice cracks if not |
| suspicion | weigh | on | 700 | weigh the evidence, stay fair, invent nothing |
| threat | menace | off | 300 | tense, answer firmly, PG |
| fear | fear | off | 200 | short unsteady sentences |
| persuasion | bargain | off | 400 | shrewd, decide what you want, do not agree at once |
| emergency | emergency | off | 250 | quick, decisive, one or two sentences |
| trade | trade | off | none | keep prices straight, haggle, no freebies |
| plan | plan | off | none | practical: who does what and when |
| chatter (default) | chatter | off | none | none |

Priorities: director 300 > emotional/story routes 200 > think 150 > trade/plan 120 > chatter 100.
`default_max_tokens` applies only when the client sends no max_tokens.

## What v0.5 does not offer per decision
- No temperature/top_p override (only blocked_params, default_max_tokens, max_tokens_limit, max_n in `request_params`).
- Qwen3 reasoning is mode-only (on/off): `reasoning_effort` is rejected for this model family.
- Other plugins exist (tools filtering, header_mutation, fast_response, response_guard) but are unused.

## Guard (town/guard)
Three Vela questions (attack, abuse, unsafe), same count as before, reworded to block real-world harm and prompt attacks only.
Per-question yes thresholds in `town/guard.py` `THRESH` (attack .9, abuse .8, unsafe .95). In-game villainy passes.

## Evals (dev stack only)
- `.venv/bin/python scripts/guard_eval.py [-v]`  (content/guard_eval.json: normal + story must pass, attack + harm must block)
- `.venv/bin/python scripts/routing_eval.py [-v]` (content/routing_eval.json, 64 moments)
Apply: `router/up.sh` (stack escape only).
