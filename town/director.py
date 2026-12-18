"""The director agent loop: once per game hour, summarise state, let the Hermes director ask the judge and act."""
import asyncio, random, time

from . import content, story


class Director:
    def __init__(self, eng):
        self.e, self.w = eng, eng.w
        self.rng = random.Random(99)
        self.used = []
        self.started = time.time()

    def event_menu(self, k=8):
        evs = [e for e in content.events() if e["id"] not in self.used[-12:]]
        pick = self.rng.sample(evs, min(k, len(evs)))
        return "\n".join(f"- {e['id']}: {e['title']} (stakes: {e['stakes'][:60]})" for e in pick)

    async def loop(self):
        w = self.w
        await asyncio.sleep(5)
        while not self.e.stop.is_set():
            hs = float(w.get("hour_seconds"))
            if w.get("paused") or not getattr(self.e, "active_ids", None):
                await asyncio.sleep(2); continue
            t0 = time.time()
            msg = (f"[{w.hhmm()}] Hourly review.\n{story.summary(w)}\n\nAvailable events:\n{self.event_menu()}\n"
                   "Ask the judge up to two questions, then inject an event or nudge someone if the story needs it, or close a finished thread.")
            reply = await self.e.turn("director", msg)
            w.log("director", npc="director", text=(reply or "(no reply)")[:300], op="review", wall_s=round(time.time() - t0, 1))
            r = w.one("select max(ts) t from events where kind='director' and data_json like '%inject_event%'")
            last_ev = max(r["t"] or 0, self.started)
            if time.time() - last_ev > 3 * hs:
                e = self.rng.choice(content.events())
                story.inject_event(w, e["id"])
                w.log("director", npc="director", text=f"fallback event {e['id']}", op="fallback")
            await asyncio.sleep(max(1.0, hs - (time.time() - t0)))
