"""Admission control for vela3_server: input size limits, a bounded queue, one call at a time, and dropping
work whose caller has already gone. Pure Python (no torch, no FastAPI) so it can be tested without a GPU.

Defaults keep today's behaviour for real callers: the judge clips states to 16,000 characters
(town/judge.MAX_STATE_CHARS) and the router's guard states are player lines, so the 64 KB cap only ever
rejects a caller that is not the game. Everything is settable by environment variable.
"""
import asyncio, json, os, time


def _int(name, default):
    return int(os.environ.get(name, default))


MAX_CHARS = _int("VELA3_MAX_CHARS", 65536)        # per state; the warm-up covers lengths up to 65,536
MAX_QUESTIONS = _int("VELA3_MAX_QUESTIONS", 16)   # per state (the game asks 1-3)
MAX_STATES = _int("VELA3_MAX_STATES", 16)         # states in one batch request
MAX_QUEUE = _int("VELA3_MAX_QUEUE", 8)            # requests waiting for the model, besides the one running
DEADLINE_S = float(os.environ.get("VELA3_DEADLINE_S", "30"))   # drop work older than this before starting it


class TooBig(Exception):
    """Input over a limit -> 413."""
    status = 413


class Busy(Exception):
    """Queue full or the request has waited too long -> 429."""
    status = 429


class Gone(Exception):
    """The caller hung up before we started the work; nothing is computed and nothing is sent."""
    status = 499


def size(state):
    return len(state) if isinstance(state, str) else len(json.dumps(state, default=str))


def check(state, questions, label=""):
    """Raise TooBig when one state or its question set is over the limits. Checked before tokenisation."""
    n = size(state)
    if n > MAX_CHARS:
        raise TooBig(f"state{' ' + label if label else ''} is {n} characters, limit {MAX_CHARS}")
    if len(questions or {}) > MAX_QUESTIONS:
        raise TooBig(f"{len(questions)} questions{' in ' + label if label else ''}, limit {MAX_QUESTIONS}")


def check_batch(states):
    if len(states or {}) > MAX_STATES:
        raise TooBig(f"{len(states)} states in one request, limit {MAX_STATES}")
    for name, st in (states or {}).items():
        check(st.get("state", ""), st.get("questions"), name)


class Gate:
    """One model call at a time, with a bounded queue of waiters.

    Use: `async with gate.enter(is_gone): ...`. Raises Busy when MAX_QUEUE requests are already waiting,
    and Gone when the caller disconnected (or the request is older than the deadline) by the time its turn
    comes, so the GPU never computes an answer nobody is waiting for.
    """

    def __init__(self, max_queue=None, deadline_s=None):
        self.max_queue = MAX_QUEUE if max_queue is None else max_queue
        self.deadline_s = DEADLINE_S if deadline_s is None else deadline_s
        self.waiting = 0
        self.dropped = 0      # callers gone or too late
        self.rejected = 0     # 429s
        self._lock = asyncio.Lock()

    def enter(self, is_gone=None):
        return _Enter(self, is_gone)

    @property
    def busy(self):
        return self._lock.locked()


class _Enter:
    def __init__(self, gate, is_gone):
        self.g, self.is_gone, self.t0 = gate, is_gone, time.time()

    async def __aenter__(self):
        g = self.g
        if g.waiting >= g.max_queue:
            g.rejected += 1
            raise Busy(f"{g.waiting} requests already waiting, limit {g.max_queue}")
        g.waiting += 1
        try:
            await g._lock.acquire()
        finally:
            g.waiting -= 1
        gone = False
        try:
            if time.time() - self.t0 > g.deadline_s:
                gone = True
            elif self.is_gone is not None:
                gone = bool(await self.is_gone())
        except Exception:
            gone = False      # a broken disconnect check must not drop real work
        if gone:
            g.dropped += 1
            g._lock.release()
            raise Gone("caller gone before the work started")
        return self

    async def __aexit__(self, *exc):
        self.g._lock.release()
        return False
