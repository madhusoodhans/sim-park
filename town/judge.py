"""D3 / Vela decision calls through the metering proxy (/a/<caller>/v1/systemone)."""
import asyncio, contextlib, json, os

import aiohttp

PROXY = os.environ.get("TOWN_PROXY", "http://127.0.0.1:8693")
MAX_STATE_CHARS = int(os.environ.get("TOWN_JUDGE_MAX_CHARS", "16000"))   # vela3 compiles new length buckets (~6 s)
MAX_INFLIGHT = int(os.environ.get("TOWN_JUDGE_INFLIGHT", "4"))           # vela3 answers one request at a time
BACKGROUND = max(1, MAX_INFLIGHT // 4)                                   # of these, for checks nobody waits for: a player's guard always finds a slot
_sess = {}
_sem = {}


def _clip(state):
    """Keep the most recent part of long text states (vela3 reads the whole input; no silent server-side cut)."""
    if isinstance(state, str):
        return state if len(state) <= MAX_STATE_CHARS else "..." + state[-MAX_STATE_CHARS:]
    s = json.dumps(state)
    return state if len(s) <= MAX_STATE_CHARS else "..." + s[-MAX_STATE_CHARS:]


async def systemone(caller, model, state, questions, timeout=60, background=False):
    """timeout: seconds for the whole call, waiting for a free slot included. background: nobody waits for the answer."""
    key = id(asyncio.get_running_loop())
    if key not in _sess:
        _sess[key] = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None))
    if key not in _sem:
        _sem[key] = (asyncio.Semaphore(MAX_INFLIGHT), asyncio.Semaphore(BACKGROUND))
    slots, low = _sem[key]
    async with asyncio.timeout(timeout), low if background else contextlib.nullcontext(), slots:   # bounded in-flight, no retries: a slow judge never piles up a queue on the GPU
        async with _sess[key].post(f"{PROXY}/a/{caller}/v1/systemone",
                                   json={"model": model, "state": _clip(state), "questions": questions}) as r:
            j = await r.json()
            if r.status != 200:
                raise RuntimeError(f"systemone {r.status}: {str(j)[:200]}")
            return j


def noul(j, qid):
    return float(j["answers"][qid]["noul"])


def noul_q(instr):
    return {"type": "noul", "instructions": instr}
