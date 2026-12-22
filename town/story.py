"""Shared story operations: events, threads, state summaries (used by MCP director tools, director loop and API)."""
import json, time

from . import content


def touch_thread(w, title, npcs, summary=""):
    r = w.one("select id,status from threads where title=?", (title,))
    if r:
        w.x("update threads set last_ts=?, status='open', npcs=?, summary=coalesce(nullif(?,''),summary) where id=?",
            (time.time(), json.dumps(npcs), summary, r["id"]))
        return r["id"]
    return w.x("insert into threads(ts,last_ts,title,status,npcs,summary) values(?,?,?,?,?,?)",
               (time.time(), time.time(), title, "open", json.dumps(npcs), summary))


def inject_event(w, event_id=None, text=None, title=None, places=None, by="director"):
    """Add a town event: banner, log, inbox lines to involved NPCs, a thread. Returns a short result string."""
    ev = next((e for e in content.events() if e["id"] == event_id or e.get("title", "").lower() == str(event_id).lower()), None)
    if ev is None and not text:
        return "unknown event id"
    title = title or (ev["title"] if ev else "Event")
    desc = text or ev["description"]
    places = places or (ev.get("places") if ev else []) or []
    roles = [r.lower() for r in (ev.get("involves_roles", []) if ev else [])]
    act = w.q("select n.npc, n.place from npc_state n where n.active=1")
    chosen = []
    for a in act:
        n = content.npc(a["npc"]) or {}
        if a["place"] in places or any(r in (n.get("role", "") + " " + n.get("job", "")).lower() for r in roles):
            chosen.append(a["npc"])
    chosen = chosen[:6] or [a["npc"] for a in act[:3]]
    for c in chosen:
        w.send(c, "director", "City Hall alerts", f"EVENT: {title}. {desc}", "event")
    w.set(event_banner=f"{title}: {desc}"[:200])
    w.log("director", npc=by, text=f"EVENT {title}: {desc}"[:300], op="inject_event", event_id=ev["id"] if ev else None, involved=chosen)
    touch_thread(w, title, chosen, desc[:200])
    return f"event '{title}' announced to {', '.join(chosen) or 'nobody'}"


def nudge(w, npc, text, by="director"):
    if not w.state(npc):
        return "no such npc"
    w.send(npc, "director", "A message from City Hall", text, "nudge")
    w.log("director", npc=by, target=npc, text=f"NUDGE {npc}: {text}"[:300], op="nudge")
    return "nudged"


def close_thread(w, tid, note=""):
    w.x("update threads set status='closed', summary=coalesce(nullif(?,''),summary), last_ts=? where id=?", (note, time.time(), tid))
    w.log("director", npc="director", text=f"CLOSE thread {tid} {note}"[:200], op="close_thread")
    return "closed"


def list_threads(w, limit=8):
    now = time.time(); hs = float(w.get("hour_seconds"))
    rows = w.q("select * from threads where status='open' order by last_ts desc limit ?", (limit,))
    return [{"id": r["id"], "title": r["title"], "npcs": json.loads(r["npcs"] or "[]"),
             "idle_game_hours": round((now - r["last_ts"]) / hs, 1), "summary": (r["summary"] or "")[:100]} for r in rows]


def summary(w, n_events=14):
    """Compact state text for the director and the judge."""
    c = w.clock()
    ev = w.q("select kind,npc,target,text from events where kind in ('say','trade','director','move') and player is null order by id desc limit ?", (n_events,))[::-1]
    lines = [f"{(e['npc'] or '-')}{'->' + e['target'] if e['target'] else ''} [{e['kind']}]: {(e['text'] or '')[:110]}" for e in ev]
    act = w.q("select npc,place,activity from npc_state where active=1")
    since = time.time() - 2.5 * float(w.get("hour_seconds"))
    talkers = {r["npc"] for r in w.q("select distinct npc from events where kind='say' and ts>?", (since,))}
    quiet = [a["npc"] for a in act if a["npc"] not in talkers][:12]
    th = list_threads(w)
    return (f"Day {c['day']} hour {int(c['hour'])}. Active npcs: {len(act)}. Open threads: "
            + "; ".join(f"#{t['id']} {t['title']} (idle {t['idle_game_hours']}h)" for t in th) + "\nQuiet npcs: " + ", ".join(quiet)
            + "\nRecent events:\n" + "\n".join(lines))
