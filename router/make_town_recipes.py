"""Writes the NPC town's vLLM-SR v0.5 setup: model metadata, recipes, entrypoints.

  python make_town_recipes.py config.base.yaml config.yaml

The town never names a model. Entrypoints:
  town/npc     chat API      every NPC / director LLM call (Hermes). Hermes adds metadata town_role (npc|director).
  town/judge   Decision API  the director's and the engine's D3 questions (story on track, persona fit, mood ...).
  town/guard   Decision API  Vela screen of player messages before an NPC sees them.
"""
import sys

import yaml

src, dst = sys.argv[1], sys.argv[2]
c = yaml.safe_load(open(src))
# 2026-12-10: Qwen3.5-4B dropped (a second vLLM process on this MI300X VF deadlocks the GPU under load).
c["providers"]["models"] = [m for m in c["providers"]["models"] if m["name"] != "qwen3.5-4b"]
for m in c["providers"]["models"]:
    if m["name"] == "qwen4-35b-a3b":
        m.update(param_size="35B-A3B", capabilities=["chat", "code", "reasoning", "structured_output", "tools"],
                 context_window_size=131072, max_output_tokens=16384, reasoning={"family": "qwen3"},
                 modalities={"input": ["text"], "output": ["text"]})
    if m["name"] == "qwen3.5-4b":
        m.update(param_size="4B", capabilities=["chat", "reasoning", "structured_output", "tools"],
                 context_window_size=65536, max_output_tokens=8192, reasoning={"family": "qwen3"},
                 modalities={"input": ["text"], "output": ["text"]})
c["providers"]["defaults"]["reasoning_min_output_tokens"] = 1024
c["listeners"][0]["apis"]["systemone"]["models"] = ["town/judge", "town/guard"]

FALLBACK = {"enabled": True, "max_attempts": 2, "per_attempt_timeout": "300s", "total_timeout": "420s",
            "retryable_status_codes": [502, 503, 504]}


def ref(model, think):
    return {"model": model, "use_reasoning": think}


# Route table: label -> decision. Every route is the same Qwen4 model; what differs is thinking on/off, the
# max_tokens budget (request_params), and a short system-prompt overlay (system_prompt, mode insert).
# v0.5 has no per-decision temperature/top_p and Qwen3 reasoning is mode-only (no effort level), so those are not used.
CHOICES = [
    ("chatter", "a calm ordinary moment with no tension: nothing new, a greeting, small talk, gossip, weather, going about the usual day, walking somewhere, or a simple friendly question like opening hours or the soup of the day"),
    ("trade", "buying, selling, paying a bill, asking a price or the cost of a room, haggling, change, a discount, or a debt to settle"),
    ("plan", "someone asks them to organise or decide something for the town: an event, a project, a meeting, a schedule for several people"),
    ("work", "a WORK TASK must be solved: accounts and ledgers, calculations, writing or fixing code, looking facts up in records or books, writing a report"),
    ("deception", "lies and secrets: someone is hiding the truth, covering tracks, doubting a story or a key is fake, wrong directions, forged papers, asking where hidden or lost records are, why someone avoids a question, or keeping a secret"),
    ("suspicion", "an accusation or investigation: who did it, whose story has holes, a witness, an alibi, proof, evidence, an arrest, confronting someone about what they did"),
    ("threat", "a threat or demand with menace: 'hand it over or I will...', 'or you will regret it', blackmail, intimidating or warning someone, promising to expose, smash, report or ruin them"),
    ("fear", "someone is scared, pale, trembling, panicking or upset and is asked if they are all right, or something frightening or uncanny just happened"),
    ("persuasion", "trying to win someone over: a bribe, an offer of money, lunch or a gift in return for a favour or information, begging, flattery, 'do me a favour', 'I will make it worth your while'"),
    ("emergency", "an emergency: fire, injury, medical trouble, someone collapsed, a crash, a break-in, a call for help or police"),
]
OVERLAY = {
    "chatter": None,
    "trade": "If this is a purchase or a deal, keep your own prices and stock straight and haggle in character. Help freely with anything that is not a sale.",
    "plan": "This moment is a plan. Be practical: say who does what and when, in a few clear sentences.",
    "think": "This moment needs careful work. Check the numbers or facts before you answer, then give the result plainly in your own voice.",
    "scheme": "Someone is hiding something here. Stay in character. If it is you, mislead convincingly with a believable detail and never confess; if it is someone else, notice the cracks.",
    "weigh": "This is an accusation or a question of proof. Weigh the evidence you actually know before you answer, stay fair, and do not invent facts.",
    "menace": "This moment is tense and someone is making threats. Stay in character and keep it PG: answer firmly, no gore, nothing real-world.",
    "fear": "You are frightened or shaken. Reply in short, unsteady sentences, in character.",
    "bargain": "Someone is trying to win you over. Stay in character, decide what you actually want, and answer shrewdly instead of agreeing at once.",
    "emergency": "This is an emergency. Be quick and decisive: say what you do first, in one or two short sentences.",
}
# decision name -> (labels, thinking, max_tokens budget or None, priority)
ROUTES = {
    "think":     (["work"], True, None, 150),
    "scheme":    (["deception"], True, 700, 200),
    "weigh":     (["suspicion"], True, 700, 200),
    "menace":    (["threat"], False, 300, 200),
    "fear":      (["fear"], False, 200, 200),
    "bargain":   (["persuasion"], False, 400, 200),
    "emergency": (["emergency"], False, 250, 200),
    "trade":     (["trade"], False, None, 120),
    "plan":      (["plan"], False, None, 120),
}


def plugins(name, tokens, think=False):
    out = []
    if OVERLAY.get(name):
        out.append({"type": "system_prompt", "configuration": {"enabled": True, "mode": "insert", "system_prompt": OVERLAY[name]}})
    if tokens:
        # Hermes always sends max_tokens, so default_max_tokens alone never applies: max_tokens_limit is the real cap.
        # No cap on thinking routes: reasoning tokens count against it, a cut reply makes Hermes ask for a continuation
        # and the two halves arrive glued together. Non-thinking routes get 2x the budget as a hard ceiling.
        cfg = {"default_max_tokens": tokens}
        if not think:
            cfg["max_tokens_limit"] = tokens * 2
        out.append({"type": "request_params", "configuration": cfg})
    return out


def decision(name, desc, prio, rules, think, tokens=None):
    d = {"name": name, "description": desc, "priority": prio, "rules": rules, "modelRefs": [ref("qwen4-35b-a3b", think)]}
    pl = plugins(name, tokens, think)
    if pl:
        d["plugins"] = pl
    return d


def label_rules(labels, extra=()):
    conds = [{"type": "systemone", "name": "turn", "label": l} for l in labels] + list(extra)
    return {"operator": "OR", "on_unknown": "no_match", "conditions": conds}


DESC = {"think": "Skilled work or a hard turn: thinking on.", "scheme": "Lying or hiding something: thinking on, mislead in character.",
        "weigh": "Accusation or proof: thinking on, weigh the evidence.", "menace": "Threats: thinking off, firm and PG.",
        "fear": "Fear or distress: thinking off, short shaky replies.", "bargain": "Bribe or persuasion: thinking off, shrewd.",
        "emergency": "Emergency: thinking off, quick and short.", "trade": "Deals and prices: thinking off.", "plan": "Plans for the town: thinking off."}
decisions = [decision("director", "The director keeps the story on track: Qwen4, thinking on.", 300,
                      {"operator": "AND", "conditions": [{"type": "metadata", "name": "director"}]}, True)]
for name, (labels, think, tokens, prio) in ROUTES.items():
    extra = [{"type": "systemone", "name": "hard"}] if name == "think" else []
    decisions.append(decision(name, DESC[name], prio, label_rules(labels, extra), think, tokens))
decisions.append(decision("chatter", "Small talk and ordinary moments: thinking off.", 100, {"operator": "AND", "conditions": []}, False))

c["recipes"] = [{
    "name": "town-npc",
    "description": "NPC and director turns on Qwen4-35B-A3B. One D3 choice question picks the kind of moment; each route "
                   "sets thinking, a token budget and a short system-prompt overlay.",
    "strategy": "priority",
    "candidate_requirements": {"capabilities": "declared", "context": "known_limits"},
    "fallback": FALLBACK,
    "signals": {
        "metadata": [{"name": "director", "description": "The town director (chief) is calling.",
                      "key": "town_role", "predicate": {"equals": "director"}}],
        "systemone": [
            {"name": "turn", "description": "What this NPC turn is about.",
             "question": {"type": "choice",
                          "instructions": "This is what a character in a small island village notices right now, before they act. What does the moment mostly call for?",
                          "choices": [{"key": k, "description": d} for k, d in CHOICES]}},
            {"name": "hard", "description": "Needs careful multi-step thinking.",
             "question": {"type": "noul",
                          "instructions": "Does doing this turn well need careful multi-step reasoning, calculation or checking facts?",
                          "choices": [{"key": "false", "description": "No: a natural reply is enough"},
                                      {"key": "true", "description": "Yes: it needs reasoning, calculation or checking"}]},
             "predicate": {"gte": 0.7}}]},
    "decisions": decisions}]


import os
D3_MODEL = os.environ.get("D3_MODEL", "vllm-sr/d3-gpu")
VELA_MODEL = os.environ.get("VELA_MODEL", "vllm-sr/vela-cpu")


def native(name, what, MODEL):
    return {"name": name, "description": what, "strategy": "priority",
            "decisions": [{"name": name.split("-")[1], "description": what, "priority": 100,
                           "rules": {"operator": "AND", "conditions": []},
                           "modelRefs": [{"model": MODEL}],
                           "algorithm": {"type": "escalate", "on_error": "fail",
                                         "budget": {"deadline": "30s", "max_calls": 1},
                                         "escalate": {"stages": [{"model": MODEL}]}}}]}


c["recipes"] += [native("town-judge", f"D3 questions from the director and the engine ({D3_MODEL}).", D3_MODEL),
                 native("town-guard", f"Vela screen of visitor messages: prompt attacks, abuse, unsafe requests ({VELA_MODEL}).", VELA_MODEL)]
c["entrypoints"] = [{"model_names": ["town/npc"], "recipe": "town-npc", "default": True},
                    {"api": "systemone", "model_names": ["town/judge"], "recipe": "town-judge"},
                    {"api": "systemone", "model_names": ["town/guard"], "recipe": "town-guard"}]
yaml.safe_dump(c, open(dst, "w"), sort_keys=False, width=200)
print("wrote", dst)
