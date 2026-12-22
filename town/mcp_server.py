"""Town MCP server (streamable HTTP, stateless) on 127.0.0.1:8692. Caller identified by path /mcp/<npc_id>."""
import contextvars, json, os, re, time

import uvicorn
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings

from . import content, grading, judge, story
from .world import World, HIDDEN

W = World()
W.init_npcs()
CALLER = contextvars.ContextVar("caller", default="anon")
VISITOR = contextvars.ContextVar("visitor", default=False)     # the call comes from a player's chat (/mcp/<npc_id>/visitor)
mcp = FastMCP("town", stateless_http=True, json_response=True, host="127.0.0.1", port=8692,
              transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))


def me():
    return CALLER.get()


def logt(tool, text="", **data):
    # in a player's chat the query is made of the player's words: not a public row
    W.log("system", npc=me(), text=f"{tool}: {text}"[:300], player=HIDDEN if VISITOR.get() else None, tool=tool, **data)


def name_of(i):
    n = content.npc(i)
    return n["name"] if n else i


@mcp.tool()
def look_around() -> str:
    """See where you are, who is here, the time, your cash and items."""
    s = W.state(me())
    if not s:
        return "unknown npc"
    pl = next((p for p in content.town()["places"] if p["id"] == s["place"]), {})
    here = [f"{name_of(i)} ({i})" for i in W.here(s["place"], me())]
    others = ", ".join(f"{p['id']}" for p in content.town()["places"])
    logt("look_around", s["place"])
    return (f"{W.hhmm()}. You are at {pl.get('name', s['place'])}: {pl.get('description', '')}\nHere: {', '.join(here) or 'nobody'}\n"
            f"Cash: ${s['money']:.0f}. Items: {json.dumps(W.inv(me())) if W.inv(me()) else 'none'}\nPlaces: {others}")


@mcp.tool()
def move_to(place: str) -> str:
    """Walk to a place (id or name)."""
    p = content.resolve_place(place)
    if not p:
        return "No such place. Places: " + ", ".join(content.places())
    old = W.state(me())["place"]
    if p != old and W.in_chat(me()):
        return "A visitor is talking with you right now. Stay here and finish the conversation first."
    kp = content.keeper_of(me())
    if kp and p != kp and content.is_day(W.clock()["hour"]):
        return f"You are minding the {content.place_name(kp)} until evening."
    W.set_state(me(), place=p, activity=f"walking to {content.place_name(p)}")
    W.log("move", npc=me(), place=p, text=f"{old} -> {p}", frm=old)
    return f"You arrive at {content.place_name(p)}. Here: {', '.join(W.here(p, me())) or 'nobody'}"


@mcp.tool()
def say(to: str, text: str) -> str:
    """Speak to an npc id, a visitor name, or 'all here'. Keep it short."""
    s = W.state(me())
    text = re.sub(r"\b([a-z]+(?:_[a-z]+)+)(\(\))?", lambda m: m.group(1).replace("_", " "), text.strip()[:500])   # never show tool names like read_book
    t = (to or "").strip().lower()
    nm = name_of(me())
    if t in ("all here", "all", "everyone", "here"):
        tos = W.here(s["place"], me())
        for x in tos:
            W.send(x, me(), nm, text)
        W.log("say", npc=me(), target="all", text=text, to=tos)
        for x in tos[:3]:
            story.touch_thread(W, "talk:" + "-".join(sorted([me(), x])), [me(), x])
        return f"Said to {len(tos)} people here."
    # npc?
    target = next((n for n in content.npcs_all() if n["id"] == t or n["name"].lower() == t or n["name"].lower().split()[0] == t), None)
    if target:
        ts = W.state(target["id"])
        if not ts or not ts["active"]:
            return f"{target['name']} is not around right now."
        if ts["place"] != s["place"]:
            return f"{target['name']} is not here (at {content.place_name(ts['place'])})."
        W.send(target["id"], me(), nm, text)
        W.log("say", npc=me(), target=target["id"], text=text)
        story.touch_thread(W, "talk:" + "-".join(sorted([me(), target["id"]])), [me(), target["id"]])
        return "Said."
    v = W.one("select * from visitors where lower(name)=? and state='active' order by id desc", (t,)) or \
        W.one("select * from visitors where vid=? and state='active'", (to,))
    if v:
        W.send("v:" + v["vid"], me(), nm, text, "reply")
        W.log("say", npc=me(), target="v:" + v["vid"], text=text)
        return "Said."
    if t in ("player", "traveller", "a traveller", "visitor", "a visitor"):
        # Only while a human visitor is actually talking to me (their line arrived < 90 s ago) or stands here. Otherwise the model is
        # reusing an old addressee: say it to the people here instead, so town talk never leaks into the visitor chat.
        # Each visitor gets their own private row; those I have not greeted since they arrived come first, so nobody hears it twice.
        talked = {r["player"] for r in W.q("select distinct player from inbox where to_id=? and from_id='player' and ts>? and player is not null", (me(), time.time() - 90))}
        here = [r for r in W.players_at(s["place"]) if r["player"] not in talked]
        new = [r for r in here if not W.one("select 1 from inbox where player=? and from_id=? and kind='greet' and ts>=?", (r["player"], me(), r["since"] or 0))]
        for x in talked:     # an answer to the player's line is delivered by the chat call itself; only greetings go to the inbox feed
            W.send("player", me(), nm, text, "reply", player=x, read=1)
        for r in new or here:
            W.send("player", me(), nm, text, "greet", player=r["player"])
        for x in talked | {r["player"] for r in new or here}:
            W.log("say", npc=me(), target="player", text=text, player=x)
        if talked or here:
            return "Said."
        tos = W.here(s["place"], me())
        for x in tos:
            W.send(x, me(), nm, text)
        W.log("say", npc=me(), target="all", text=text, to=tos)
        return f"The visitor has gone. Said to {len(tos)} people here instead."
    return "No such person here."


@mcp.tool()
def shop_info(place: str = "") -> str:
    """Prices, stock, hours and facts of a shop or place (default: where you are). Use it before quoting a price or stock."""
    s = W.state(me())
    p = content.resolve_place(place) if place else (content.keeper_of(me()) or (s["place"] if s else None))
    sh = content.shop_sheet(p) if p else None
    logt("shop_info", p or place)
    if not sh:
        return f"There is no shop sheet for {place or p}."
    lines = [f"{sh['place_name']} (kept by {sh['npc_name']}), open {sh['hours']}. Prices:"]
    for i in sh["items"]:
        lines.append(f"- {i['name']}: {i['price_text']} per {i['unit']}" + ("" if i["in_stock"] else " (out of stock)"))
    lines += ["Facts:"] + [f"- {n}" for n in sh["notes"]]
    return "\n".join(lines)


@mcp.tool()
def trade(who: str, give: str, get: str, price: float = 0) -> str:
    """Trade with someone here (who=npc id): give/get are item names; price in dollars you pay (negative = you receive)."""
    s = W.state(me())
    other = W.state(who.lower())
    if not other or other["place"] != s["place"]:
        return "They are not here."
    inv = W.inv(me())
    if give and give != "-" and inv.get(give, 0) < 1:
        W.log("trade", npc=me(), target=who, text=f"failed: lacks {give}", ok=False)
        return f"You do not have {give}."
    if s["money"] < price or other["money"] < -price:
        return "Not enough cash."
    if give and give != "-":
        W.add_item(me(), give, -1); W.add_item(who.lower(), give, 1)
    if get and get != "-":
        W.add_item(me(), get, 1); W.add_item(who.lower(), get, -1)
    W.set_state(me(), money=s["money"] - price); W.set_state(who.lower(), money=other["money"] + price)
    W.send(who.lower(), me(), name_of(me()), f"[trade] gave {give}, got {get}, paid {price}", "trade")
    W.log("trade", npc=me(), target=who.lower(), text=f"gave {give} for {get} at {price}", give=give, get=get, price=price, ok=True)
    return "Done."


@mcp.tool()
def read_book(book: str, query: str) -> str:
    """Read the town's lore book for passages about a query."""
    r = content.read_book(book, query)
    logt("read_book", f"{book}: {query}")
    return r + f"\n(books: {', '.join(content.book_names())})" if r == "No such book." else r


@mcp.tool()
def read_ledger(name: str, filter: str = "") -> str:
    """Read a ledger: rows (optional filter like column=value) and column sums."""
    logt("read_ledger", f"{name} {filter}")
    return content.read_ledger(name, filter or None)


@mcp.tool()
async def run_python(code: str, tests: str = "") -> str:
    """Run Python in a sandbox (10 s, no network). Optional tests (asserts / test_ functions) are run against it."""
    logt("run_python", code[:80])
    if tests:
        r = await grading.sandbox(code, tests)
        return f"tests passed={r['passed']} failed={r['failed']} {r['err']}\n{r['stdout']}".strip()
    return await grading.run_free(code)


@mcp.tool()
async def submit_work(task_id: str, answer: str) -> str:
    """Submit the answer (or Python code) for your assigned work task."""
    t = W.one("select * from tasks where task_id=? and npc=? and status='open' order by id desc", (task_id, me()))
    if not t:
        return "That task is not open for you."
    task = content.task(task_id)
    ok, d = await grading.grade(task, answer)
    W.x("update tasks set status=?, answer=?, graded_ts=? where id=?", ("passed" if ok else "failed", str(answer)[:500], time.time(), t["id"]))
    W.check(me(), task["skill"], ok, 1.0 if ok else 0.0, task_id=task_id, run_id=t["run_id"], **d)
    W.log("work", npc=me(), text=f"{task_id} {'PASS' if ok else 'FAIL'}", task_id=task_id, passed=ok, skill=task["skill"])
    return "Accepted. Well done." if ok else "Not correct. The task is closed."


# ---- director-only tools
@mcp.tool()
def list_threads() -> str:
    """Open story threads with idle time."""
    return json.dumps(story.list_threads(W))


@mcp.tool()
def inject_event(event_id: str, text: str = "") -> str:
    """Add a town event by id from the event list (optional custom text)."""
    return story.inject_event(W, event_id, text or None)


@mcp.tool()
def nudge(npc: str, text: str) -> str:
    """Whisper a short instruction to an npc."""
    return story.nudge(W, npc, text)


@mcp.tool()
def close_thread(thread_id: int, note: str = "") -> str:
    """Close a story thread."""
    return story.close_thread(W, thread_id, note)


@mcp.tool()
async def ask_judge(question: str) -> str:
    """Ask the judge a yes/no question about the current town state; returns probability of yes."""
    st = story.summary(W)
    j = await judge.systemone("director", "town/judge", st, {"q": judge.noul_q(question)})
    p = judge.noul(j, "q")
    W.log("judge", npc="director", text=f"{question[:150]} -> {p:.2f}", question=question, p=p, ms=j.get("ms"))
    return f"p(yes)={p:.2f}"


class CallerMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            m = re.match(r"^/mcp/([a-z0-9_-]+)(/visitor)?/?$", scope["path"])
            if m:
                CALLER.set(m.group(1)); VISITOR.set(bool(m.group(2)))
                scope = dict(scope, path="/mcp", raw_path=b"/mcp")
        await self.app(scope, receive, send)


def main():
    app = CallerMiddleware(mcp.streamable_http_app())
    uvicorn.run(app, host="127.0.0.1", port=8692, log_level="warning")


if __name__ == "__main__":
    main()
