"""Delete everything stored about one player. Dry run by default: it only counts.

  .venv/bin/python scripts/delete_player.py --find "ana@example.com"     player ids for a name or email address
  .venv/bin/python scripts/delete_player.py PLAYER_ID                    what would be deleted (counts only)
  .venv/bin/python scripts/delete_player.py PLAYER_ID --yes              delete it (the game may keep running)

Covers: every table with a `player` column in data/*.db (game, access_log, leaderboard, events, checks, inbox, web sessions), session files
data/*sess*.json, lines in data/visits.jsonl, and the Hermes visitor sessions, whose names contain -u<player>-.
Not covered, because no id is stored with it: chat rows from before v0.9.2. They expire (ESCAPE_KEEP_DAYS). meter.db holds no chat text.
Backups still hold the player for BACKUP_KEEP days. The id goes into data/deleted_players.txt so that a restore deletes it again.
"""
import glob, json, os, re, sqlite3, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def tables(c):
    return {n: [r[1] for r in c.execute(f'pragma table_info("{n}")')] for (n,) in
            c.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'").fetchall()}


def purge(path, where, arg, really):
    """where(columns) -> column names to test with `test`, for each table. Returns {table: rows}. All tables of one file in one transaction."""
    out = {}
    c = sqlite3.connect(path if really else f"file:{path}?mode=ro", uri=not really, timeout=60, isolation_level=None)
    try:
        todo = [(t, " or ".join(w)) for t, cols in tables(c).items() if (w := where(t, cols))]
        if really: c.execute("pragma secure_delete=on"); c.execute("begin immediate")      # overwrite the text, not only unlink it
        for t, w in sorted(todo, key=lambda x: x[0] in ("sessions",)):     # Hermes refuses to delete a session before its runtime rows
            n = c.execute(f'select count(*) from "{t}" where {w}', {"p": arg}).fetchone()[0]
            if n: out[t] = n
            if n and really: c.execute(f'delete from "{t}" where {w}', {"p": arg})
        if really: c.execute("commit"); c.execute("pragma wal_checkpoint(truncate)")
    finally: c.close()
    return out


def is_player(rec, player):
    if not isinstance(rec, dict): return False
    return player in [rec.get(k) for k in ("player", "vid", "visitor")]


def purge_visits(path, player, really):
    def mine(line):
        try: return is_player(json.loads(line), player)
        except ValueError: return False
    for _ in range(10):      # the web server appends meanwhile: if the file grew while we worked, do it again
        size = os.path.getsize(path)
        with open(path, encoding="utf-8", errors="surrogateescape") as f: lines = f.readlines()
        keep = [l for l in lines if not mine(l)]
        if not really or len(keep) == len(lines): return len(lines) - len(keep)
        with open(path + ".tmp", "w", encoding="utf-8", errors="surrogateescape") as f: os.fchmod(f.fileno(), 0o600); f.writelines(keep)
        if os.path.getsize(path) == size: os.replace(path + ".tmp", path); return len(lines) - len(keep)
    raise SystemExit("visits.jsonl is being written all the time: stop the UI and try again")


def purge_json(path, player, really):
    """A JSON file of web sessions: {token: {player: ...}} or a list, possibly one level down."""
    n = 0
    def clean(x, depth=0):
        nonlocal n
        if depth > 2: return x
        if isinstance(x, dict):
            keep = {k: v for k, v in x.items() if not is_player(v, player)}; n += len(x) - len(keep)
            return {k: clean(v, depth + 1) for k, v in keep.items()}
        if isinstance(x, list):
            keep = [v for v in x if not is_player(v, player)]; n += len(x) - len(keep); return keep
        return x
    try: new = clean(json.load(open(path)))
    except ValueError: return 0
    if n and really:
        with open(path + ".tmp", "w") as f: os.fchmod(f.fileno(), 0o600); json.dump(new, f)
        os.replace(path + ".tmp", path)
    return n


def delete(player, root=ROOT, really=False):
    """Returns {place: rows}. Missing files, tables and columns are fine."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,128}", player): raise SystemExit("that is not a player id (try --find)")
    data, out = os.path.join(root, "data"), {}
    for f in sorted(glob.glob(data + "/*.db")):
        for t, n in purge(f, lambda t, cols: ["player=:p"] if "player" in cols else [], player, really).items(): out[f"{os.path.basename(f)} {t}"] = n
    for f in sorted(glob.glob(data + "/*sess*.json")):
        if n := purge_json(f, player, really): out[os.path.basename(f) + " (restart the UI: scripts/svc.sh restart ui)"] = n
    v = root == ROOT and os.environ.get("ESCAPE_VISITS") or data + "/visits.jsonl"
    if os.path.exists(v) and (n := purge_visits(v, player, really)): out["visits.jsonl lines"] = n
    # Any column that names a session: sessions.id, messages.session_id, gateway_routing.session_key, ...
    named = lambda t, cols: [f"instr(\"{c}\", '-u' || :p || '-')" for c in cols if re.search(r"session(_id|_key)?$|^conversation_id$", c) or (t == "sessions" and c == "id")]
    for home in ("home-visitor", "home"):
        for f in sorted(glob.glob(f"{root}/hermes/{home}/state.db") + glob.glob(f"{root}/hermes/{home}/profiles/*/state.db")):
            for t, n in purge(f, named, player, really).items(): out[f"hermes {t}"] = out.get(f"hermes {t}", 0) + n
        for f in glob.glob(f"{root}/hermes/{home}/sessions/*-u{player}-*") + glob.glob(f"{root}/hermes/{home}/profiles/*/sessions/*-u{player}-*"):
            out["hermes session files"] = out.get("hermes session files", 0) + 1
            if really and os.path.isfile(f): os.remove(f)
    if really:
        with open(data + "/deleted_players.txt", "a+") as f:
            os.fchmod(f.fileno(), 0o600); f.seek(0)
            if player not in f.read().split(): f.write(player + "\n")
    return out


def find(text, root=ROOT):
    c = sqlite3.connect(f"file:{root}/data/town.db?mode=ro", uri=True)
    try: return [r[0] for r in c.execute("select distinct player from access_log where lower(name)=lower(?) or lower(email)=lower(?)", (text, text))]
    except sqlite3.OperationalError: return []
    finally: c.close()


if __name__ == "__main__":
    if "--find" in sys.argv: print("\n".join(find(sys.argv[sys.argv.index("--find") + 1].strip())) or "nobody"); sys.exit()
    ids = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(ids) != 1: sys.exit(__doc__)
    really = "--yes" in sys.argv
    res = delete(ids[0], really=really)
    for k, n in res.items(): print(f"{n:7}  {k}")
    print("deleted" if really and res else "nothing found" if not res else "Dry run: nothing was deleted. Add --yes to delete.")
