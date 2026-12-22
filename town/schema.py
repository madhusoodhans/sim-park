"""Which database layout this code writes. The number is kept in the file itself (PRAGMA user_version).
Old code must not run on a newer database: it would ignore columns that newer code relies on. Raise the number when a change makes
older code unsafe (a new nullable column does not). Before going back to older code, restore a backup made by it (scripts/restore.py)."""
TOWN, METER = 1, 1


def guard(db, name, version):
    have = db.execute("pragma user_version").fetchone()[0]
    if have > version:
        raise SystemExit(f"{name} was written by newer code (layout {have}, this code knows {version}). Update the code, or restore an older backup: scripts/restore.py")
    if have < version:
        db.execute(f"pragma user_version={int(version)}")
