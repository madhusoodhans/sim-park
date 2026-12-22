"""Daily backup of what cannot be made again. Safe while the game runs (SQLite online backup).

  .venv/bin/python scripts/backup.py [--dest DIR]        (default: ESCAPE_BACKUP_DIR or data/backups; keeps BACKUP_KEEP = 7)

One directory per run, mode 0700, files 0600: every data/*.db except telemetry.db (graphs only), the visit, session and settings files in
data/, the keys, content/access.json, and the NPCs' memory files. manifest.json holds a checksum and the row counts of each file.
Not included: the Hermes stores (hermes/home*/**/state.db, over 4 GB). They hold conversation history that the game throws away by itself:
NPC sessions roll over after 8,000 tokens and visitor sessions end at the player's next sunset. Losing them costs one forgotten chat.
Saves, keys, clues and the leaderboard are in town.db. The profiles are built again by `python -m town.profiles`.
A deleted player (scripts/delete_player.py) is gone from the backups after BACKUP_KEEP days. Same disk by default: copy them elsewhere too.
"""
import glob, gzip, hashlib, json, os, shutil, sqlite3, sys, tarfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS = ("ui/.access-key", "hermes/home/.town-key", "hermes/home/.env", "content/access.json")
SKIP = ("telemetry.db", "health.json")


def counts(path):
    c = sqlite3.connect(path)
    try:
        t = [r[0] for r in c.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'")]
        return {n: c.execute(f'select count(*) from "{n}"').fetchone()[0] for n in t}
    finally: c.close()


def copy_db(src, dst):
    """Consistent copy in one step: in WAL mode the readers and the writer go on meanwhile."""
    a, b = sqlite3.connect(f"file:{src}?mode=ro", uri=True, timeout=30), sqlite3.connect(dst)
    try:
        a.backup(b); b.execute("pragma journal_mode=delete")
        ok = b.execute("pragma quick_check").fetchone()[0]
        if ok != "ok": raise RuntimeError(f"{src}: copy is damaged: {ok}")
        return b.execute("pragma user_version").fetchone()[0]
    finally: a.close(); b.close()


def pack(src, dst):
    with open(src, "rb") as f, gzip.open(dst, "wb", 6) as g: shutil.copyfileobj(f, g)


def sha(path):
    with open(path, "rb") as f: return hashlib.file_digest(f, "sha256").hexdigest() if hasattr(hashlib, "file_digest") else hashlib.sha256(f.read()).hexdigest()


def main(root=ROOT, dest=None, keep=None):
    os.umask(0o077)
    data = os.path.join(root, "data")
    dest = dest or os.environ.get("ESCAPE_BACKUP_DIR") or os.path.join(data, "backups")
    keep = int(keep or os.environ.get("BACKUP_KEEP", "7"))
    dbs = [f for f in sorted(glob.glob(data + "/*.db")) if os.path.basename(f) not in SKIP]
    files = [f for pat in ("*.jsonl", "*.json", "*.env", "deleted_players.txt") for f in sorted(glob.glob(os.path.join(data, pat))) if os.path.basename(f) not in SKIP]
    files += [f for f in (os.path.join(root, k) for k in KEYS) if os.path.exists(f)]
    os.makedirs(dest, exist_ok=True); os.chmod(dest, 0o700)
    need = 2 * sum(os.path.getsize(f + x) for f in dbs + files for x in ("", "-wal") if os.path.exists(f + x)) + int(float(os.environ.get("BACKUP_MIN_FREE_GB", "2")) * 2**30)
    free = shutil.disk_usage(dest).free
    if free < need:
        raise SystemExit(f"FAIL backup: {free / 2**30:.1f} GB free in {dest}, {need / 2**30:.1f} GB needed. Nothing was written or removed.")
    name = time.strftime("%Y%m%d-%H%M%S"); tmp = os.path.join(dest, name + ".partial"); os.makedirs(tmp)
    man = {"made": name, "files": {}}
    try:
        for f in dbs:
            n, raw = os.path.basename(f), os.path.join(tmp, "raw.db")
            ver = copy_db(f, raw); c = counts(raw)
            pack(raw, os.path.join(tmp, n + ".gz")); os.remove(raw)
            man["files"][n + ".gz"] = {"to": f"data/{n}", "layout": ver, "rows": c}
        for f in files:
            rel = os.path.relpath(f, root); n = rel.replace("/", "__") + ".gz"
            pack(f, os.path.join(tmp, n)); man["files"][n] = {"to": rel}
        mem = sorted(glob.glob(root + "/hermes/home/profiles/*/memories") + glob.glob(root + "/hermes/home/memories"))
        if mem:
            with tarfile.open(os.path.join(tmp, "memories.tar.gz"), "w:gz") as t:
                for m in mem: t.add(m, os.path.relpath(m, root))
            man["files"]["memories.tar.gz"] = {"to": None}
        for n in man["files"]: man["files"][n]["sha256"] = sha(os.path.join(tmp, n))
        with open(os.path.join(tmp, "manifest.json"), "w") as f: json.dump(man, f, indent=1)
        os.rename(tmp, os.path.join(dest, name))
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True); raise
    # only now, with a good new one, remove old ones
    old = sorted(d for d in os.listdir(dest) if len(d) == 15 and d[8] == "-" and d.replace("-", "").isdigit())
    for d in old[:-keep]: shutil.rmtree(os.path.join(dest, d))
    size = sum(os.path.getsize(os.path.join(dest, name, f)) for f in os.listdir(os.path.join(dest, name)))
    print(f"backup {os.path.join(dest, name)}: {len(man['files'])} files, {size / 2**20:.1f} MB, {min(len(old), keep)} kept, {free / 2**30:.0f} GB free")
    return os.path.join(dest, name)


if __name__ == "__main__":
    main(dest=sys.argv[sys.argv.index("--dest") + 1] if "--dest" in sys.argv else None)
