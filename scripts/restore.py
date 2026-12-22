"""Restore a backup made by scripts/backup.py.

  .venv/bin/python scripts/restore.py                       list the backups
  .venv/bin/python scripts/restore.py DIR                   check it and show what would change (writes nothing)
  .venv/bin/python scripts/restore.py DIR --yes             restore. The game must be stopped first (KEEP_GPU=1 ./down.sh)
  .venv/bin/python scripts/restore.py DIR --to /some/dir    unpack somewhere else, to look at it or test it

The present files are moved to data/before-restore-<time>/, not deleted. Players deleted after the backup are deleted again.
"""
import gzip, json, os, shutil, sqlite3, subprocess, sys, tarfile, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from backup import ROOT, counts, sha


def check(d):
    man = json.load(open(os.path.join(d, "manifest.json")))
    for n, m in man["files"].items():
        if sha(os.path.join(d, n)) != m["sha256"]: raise SystemExit(f"FAIL {n} is damaged (checksum differs). Nothing was changed.")
    return man


def running(root):
    out = subprocess.run(["bash", "-c", '. "$0/scripts/lib.sh"; for n in $SERVICES; do [ -n "$(pids_of $n)" ] && echo $n; done', root], capture_output=True, text=True).stdout
    return out.split()


def restore(d, root):
    os.umask(0o077)
    man, old = check(d), os.path.join(root, "data", "before-restore-" + time.strftime("%Y%m%d-%H%M%S"))
    for n, m in man["files"].items():
        if n == "memories.tar.gz":
            with tarfile.open(os.path.join(d, n)) as t: t.extractall(root, **({"filter": "data"} if hasattr(tarfile, "data_filter") else {}))
            continue
        dst = os.path.join(root, m["to"]); os.makedirs(os.path.dirname(dst), exist_ok=True)
        with gzip.open(os.path.join(d, n), "rb") as g, open(dst + ".new", "wb") as f: shutil.copyfileobj(g, f)
        if "rows" in m and counts(dst + ".new") != m["rows"]: raise SystemExit(f"FAIL {m['to']}: row counts differ from the backup")
        for x in ("", "-wal", "-shm"):     # a left-over WAL of the old file would corrupt the restored one
            if os.path.exists(dst + x): os.makedirs(old, exist_ok=True); shutil.move(dst + x, os.path.join(old, m["to"].replace("/", "__") + x))
        os.replace(dst + ".new", dst)
    return old


def main():
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    to = sys.argv[sys.argv.index("--to") + 1] if "--to" in sys.argv else None
    if to in a: a.remove(to)
    if not a:
        dest = os.environ.get("ESCAPE_BACKUP_DIR") or os.path.join(ROOT, "data", "backups")
        for d in sorted(os.listdir(dest)) if os.path.isdir(dest) else []:
            if os.path.exists(os.path.join(dest, d, "manifest.json")): print(os.path.join(dest, d))
        return
    man = check(a[0])
    print(f"backup of {man['made']}, all checksums good")
    for n, m in man["files"].items(): print(f"  {m['to'] or 'NPC memory files'}" + (f"  layout {m['layout']}, {sum(m['rows'].values())} rows" if "rows" in m else ""))
    if to: restore(a[0], os.path.abspath(to)); print("unpacked into", to); return
    if "--yes" not in sys.argv: print("Nothing was changed. Add --yes to restore."); return
    up = running(ROOT)
    if up: raise SystemExit(f"FAIL still running: {' '.join(up)}. Stop the game first: KEEP_GPU=1 ./down.sh")
    gone = os.path.join(ROOT, "data", "deleted_players.txt")
    ids = open(gone).read().split() if os.path.exists(gone) else []      # read before the backup's older list replaces it
    old = restore(a[0], ROOT)
    import delete_player
    for p in ids: delete_player.delete(p, ROOT, really=True)
    print(f"restored. The files from before are in {old}" + (f"; {len(ids)} earlier deletions applied again" if ids else "") + ". Start with ./up.sh")


if __name__ == "__main__":
    main()
