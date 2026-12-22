"""vela3-flash (vllm-sr/vela3-flash on d3-flash) behind a tiny HTTP API, for Figure Coach's guard on typed requests and checks.

The model is loaded once at start-up on the GPU (cuda:0 = HIP device $GPU), from the local Hugging Face cache only.
One request runs at a time (a lock); the questions of one request are answered in one system_one call.

  GET  /health -> {"ok", "model", "revision", "device", "load_s"}
  GET  /v1/models -> {"models": [{"name", "description", "max_input_tokens", "modalities"}]}  (vLLM-SR probes it)
  POST /v1/systemone {"state": str | {"context", "answer"} | ..., "questions": {...}}
       -> {"answers": {...}, "ms": float}       (same questions / answers as model.system_one)
  GET  /v1/decisions/models, POST /v1/decisions   the vLLM-SR decision deployment form (batch + single vllm-sr/5.0)
Copied from Scene Search's deploy/vela3 (without its grounding endpoint) so the two demos run on their own.
"""
import asyncio
import json
import logging
import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # limits.py sits next to this file

import torch
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel
from transformers import AutoModel

from limits import Busy, Gate, Gone, TooBig, check, check_batch   # input limits + bounded queue (same folder)

log = logging.getLogger("uvicorn.error")
PICO = os.environ.get("PICO_PATH")   # a vela3.1-pico package dir: one small encoder, loaded through its own runtime
MODEL_ID = os.environ.get("MODEL_ID", "vllm-sr/vela3.1-pico-150m" if PICO else "vllm-sr/vela3-flash")
REVISION = os.environ.get("VELA3_REVISION", "47c6eaaef64e87a06a95767920e8357e5f5036f9")  # = vela3-notebooks REVISIONS

assert torch.cuda.is_available(), "no GPU visible (check --device /dev/kfd /dev/dri)"
t0 = time.time()
if PICO:
    import sys
    sys.path.insert(0, PICO)
    from vela3_encoder import Vela3Encoder
    REVISION = os.path.basename(PICO.rstrip("/"))
    model = Vela3Encoder.load(PICO, device="cuda")
    for _n in (64, 512, 4096, 16384):
        model.system_one(state=("Mira argued with Tomas about the mill debt near the harbour. " * 300)[:_n],
                         questions={"a": {"type": "noul", "instructions": "Is the story stalling?"},
                                    "b": {"type": "choice", "instructions": "Which?", "criteria": {"x": None, "y": None}}})
else:
    model = AutoModel.from_pretrained(MODEL_ID, revision=REVISION, trust_remote_code=True, device="cuda:0")
    # The first call builds per-label caches / kernels (~18 s); do it here so the first visitor request is fast.
    model.system_one(state="warm-up", questions={"w": {"type": "choice", "instructions": "Which?", "criteria": {"a": "one", "b": "two"}}})
    model.system_one(state={"context": "A red car.", "answer": "A blue car."}, questions={"h": {"type": "span", "criteria": {"unsupported": None}}})
    # flash-linear-attention compiles Triton kernels per input-length bucket (~6 s each on first use). Warm the buckets
    # the town uses (router signals are short; judge states up to ~64k chars) so no live request pays for a compile.
    _w = "Mira argued with Tomas about the mill debt near the harbour. "
    for _n in (64, 128, 256, 512, 1024, 2048, 3072, 4096, 6144, 8192, 12288, 16384, 24576, 32768, 49152, 65536):
        _st = (_w * (_n // len(_w) + 1))[:_n]
        model.system_one(state=_st, questions={"a": {"type": "noul", "instructions": "Is the story stalling?"},
                                               "b": {"type": "choice", "instructions": "Which?", "criteria": {"x": None, "y": None}}})
LOAD_S = round(time.time() - t0, 1)
LOCK = threading.Lock()        # the model itself is not thread-safe; GATE already serialises callers
GATE = Gate()                  # one call at a time, bounded queue (429), drop work whose caller has gone
app = FastAPI(title="fleet-vela3")


async def run(request, fn, *a):
    """Admission + one-at-a-time + "is anyone still waiting?", then the blocking model call in a worker thread."""
    try:
        async with GATE.enter(request.is_disconnected if request is not None else None):
            return await asyncio.to_thread(fn, *a)
    except Gone:
        # Nothing is computed and nothing is returned: the client has already gone.
        raise HTTPException(499, {"error": {"code": "client_gone", "message": "caller gone"}})
    except (Busy, TooBig) as e:
        raise HTTPException(e.status, {"error": {"code": "too_many_requests" if e.status == 429 else "too_large", "message": str(e)}})


class Ask(BaseModel):
    state: str | dict | list
    questions: dict


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_ID, "busy": GATE.busy, "waiting": GATE.waiting,
            "rejected": GATE.rejected, "dropped": GATE.dropped, "revision": REVISION, "device": "cuda:0",
            "gpu": torch.cuda.get_device_name(0), "load_s": LOAD_S,
            "gpu_mem_gb": round(torch.cuda.memory_allocated() / 1e9, 1)}


@app.get("/v1/models")
def models():
    """Same listing shape as d3_server.py."""
    return {"models": [{"name": MODEL_ID, "description": "Typed decisions with a probability for every option "
                        f"({MODEL_ID})", "max_input_tokens": None, "modalities": ["text"]}]}


# ---- vLLM-SR decision deployment . The Router treats an attached endpoint as a vllm-srun
# runtime: GET <endpoint>/models, then POST <endpoint> with the internal batch form
# {"model", "options", "states": {name: {"state", "questions"}}} -> {"model", "states": {name: {"model", "answers",
# "usage"}}, "usage"} (shapes copied from the Router's own CPU runtime). Endpoint: http://fc-vela3:8000/v1/decisions
@app.get("/v1/decisions/models")
def decision_models():
    return {"object": "list", "api_version": "5.0.0",
            "data": [{"id": MODEL_ID, "object": "model", "owned_by": "agent-fleet", "family": "vela3",
                      "repo": MODEL_ID, "revision": REVISION, "surfaces": ["decisions"],
                      "question_types": ["choice", "noul", "span"], "accelerator": "gpu", "device": "cuda:0",
                      "ready": True, "status": "ready", "reason": None}]}


class Batch(BaseModel):
    model: str | None = None
    states: dict | None = None      # batch form (request-stage signals)
    state: str | dict | list | None = None   # single vllm-sr/5.0 form (escalate's answer check, response-stage signals)
    questions: dict | None = None
    roles: dict | None = None
    options: dict | None = None


# 5.0 question members the model does not take. require_full_input is honoured by construction: d3/vela3 never truncate
# (an over-long input is an error, max_length_exceeded), so every answer that comes back read the whole input.
_DROP = ("require_full_input", "over", "overflow", "preset", "decision_adapter")


def _one(state, questions, roles=None):
    log.warning("d3 call chars=%d questions=%s", len(state if isinstance(state, str) else json.dumps(state)), list(questions))
    if isinstance(state, dict) and roles:   # 5.0 names each state part's role: {"request": "user", "answer": "answer"}
        state = {roles.get(k, k): v for k, v in state.items()}
    qs = {k: {f: v for f, v in q.items() if f not in _DROP} for k, q in questions.items()}
    r = model.system_one(state=state, questions=qs)
    answers = {k: ({**a, "input_coverage": "complete"} if "error" not in a else a) for k, a in r["answers"].items()}
    return {"model": MODEL_ID, "answers": answers, "usage": r.get("usage") or {}}


def _decisions(req, t):
    with LOCK:
        try:
            if req.states is None:   # single form
                out = _one(req.state if req.state is not None else "", req.questions or {}, req.roles)
                return {**out, "ms": round((time.perf_counter() - t) * 1000, 1)}
            out = {}
            for name, st in req.states.items():
                t1 = time.perf_counter()
                out[name] = _one(st.get("state", ""), st["questions"], st.get("roles"))
                log.warning("decisions state=%s chars=%d questions=%d ms=%.0f", name, len(str(st.get("state", ""))),
                            len(st["questions"]), (time.perf_counter() - t1) * 1000)
        except (ValueError, KeyError, TypeError) as e:
            raise HTTPException(422, {"error": {"code": "invalid_request", "message": f"{type(e).__name__}: {e}"}})
    return {"model": MODEL_ID, "states": out, "ms": round((time.perf_counter() - t) * 1000, 1)}


@app.post("/v1/decisions")
async def decisions(req: Batch, request: Request = None):
    t = time.perf_counter()
    try:                      # size is checked before the queue and before any tokenisation
        if req.states is None:
            check(req.state if req.state is not None else "", req.questions or {})
        else:
            check_batch(req.states)
    except TooBig as e:
        raise HTTPException(e.status, {"error": {"code": "too_large", "message": str(e)}})
    return await run(request, _decisions, req, t)


def _systemone(req):
    with LOCK:
        t = time.perf_counter()
        try:
            r = model.system_one(state=req.state, questions=req.questions)
        except (ValueError, KeyError, TypeError) as e:
            raise HTTPException(422, f"{type(e).__name__}: {e}")
        ms = (time.perf_counter() - t) * 1000
    return {"model": MODEL_ID, "answers": r["answers"], "ms": round(ms, 1)}


@app.post("/v1/systemone")
async def systemone(req: Ask, request: Request = None):
    try:
        check(req.state, req.questions)
    except TooBig as e:
        raise HTTPException(e.status, {"error": {"code": "too_large", "message": str(e)}})
    return await run(request, _systemone, req)
