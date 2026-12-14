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


c["recipes"] = [{
    "name": "town-npc",
    "description": "NPC and director turns on Qwen4-35B-A3B. D3 decides thinking: on for work (ledgers, code, "
                   "lookups), hard turns and the director; off for chatter, trade, plans and conflict.",
    "strategy": "priority",
    "candidate_requirements": {"capabilities": "declared", "context": "known_limits"},
    "fallback": FALLBACK,
    "signals": {
        "metadata": [{"name": "director", "description": "The town director (chief) is calling.",
                      "key": "town_role", "predicate": {"equals": "director"}}],
        "systemone": [
            {"name": "turn", "description": "What this NPC turn is about.",
             "question": {"type": "choice",
                          "instructions": "This is what a character in a modern suburb notices right now, before they act. What does the moment mostly call for?",
                          "choices": [
                              {"key": "chatter", "description": "an ordinary moment: nothing new, a greeting, small talk, gossip, weather, going about the usual day, walking somewhere, a simple question from a visitor"},
                              {"key": "trade", "description": "someone wants to buy, sell or bargain, or a debt, price or payment must be settled"},
                              {"key": "plan", "description": "someone asks them to organise or decide something for the town: an event, a project, a meeting, a plan for several people"},
                              {"key": "work", "description": "a WORK TASK must be solved: accounts and ledgers, calculations, writing or fixing code, looking facts up in books, writing a report"},
                              {"key": "conflict", "description": "an argument, accusation, crime, threat, danger or emergency, or a tense emotional moment"}]}},
            {"name": "hard", "description": "Needs careful multi-step thinking.",
             "question": {"type": "noul",
                          "instructions": "Does doing this turn well need careful multi-step reasoning, calculation or checking facts?",
                          "choices": [{"key": "false", "description": "No: a natural reply is enough"},
                                      {"key": "true", "description": "Yes: it needs reasoning, calculation or checking"}]},
             "predicate": {"gte": 0.7}}]},
    "decisions": [
        {"name": "director", "description": "The director keeps the story on track: Qwen4, thinking on.",
         "priority": 300, "rules": {"operator": "AND", "conditions": [{"type": "metadata", "name": "director"}]},
         "modelRefs": [ref("qwen4-35b-a3b", True)]},
        {"name": "think", "description": "Skilled work or a hard turn: Qwen4, thinking on.",
         "priority": 200, "rules": {"operator": "OR", "on_unknown": "no_match", "conditions": [
             {"type": "systemone", "name": "hard"}, {"type": "systemone", "name": "turn", "label": "work"}]},
         "modelRefs": [ref("qwen4-35b-a3b", True)]},
        {"name": "story", "description": "Trade, plans and conflict: Qwen4, thinking off.",
         "priority": 150, "rules": {"operator": "OR", "on_unknown": "no_match", "conditions": [
             {"type": "systemone", "name": "turn", "label": "trade"},
             {"type": "systemone", "name": "turn", "label": "plan"},
             {"type": "systemone", "name": "turn", "label": "conflict"}]},
         "modelRefs": [ref("qwen4-35b-a3b", False)]},
        {"name": "chatter", "description": "Small talk and ordinary moments: Qwen4, thinking off.",
         "priority": 100, "rules": {"operator": "AND", "conditions": []},
         "modelRefs": [ref("qwen4-35b-a3b", False)]},
    ]}]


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
