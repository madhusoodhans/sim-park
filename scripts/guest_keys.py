"""Guest access keys for players (role "player": the game, without the host's controls).

  python scripts/guest_keys.py add "Friday demo" [--days 14]    # prints the new key once; only its hash is kept
  python scripts/guest_keys.py list
  python scripts/guest_keys.py revoke ID                        # its players are signed out at once, open streams included

Writes data/guest-keys.json (git-ignored, mode 600; ESCAPE_GUEST_KEYS overrides the path). ui/serve.py reads it again when it changes: no restart."""
import argparse, fcntl, hashlib, json, math, os, secrets, sys, time

PATH = os.environ.get("ESCAPE_GUEST_KEYS") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "guest-keys.json")


def load():
    try:
        d = json.load(open(PATH))
    except FileNotFoundError:
        return {"keys": []}
    if not isinstance(d, dict) or not isinstance(d.get("keys"), list): sys.exit(f"{PATH} is not a guest key file")
    return d


def save(d):
    tmp = f"{PATH}.tmp"
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump(d, f, indent=1)
    os.chmod(tmp, 0o600); os.replace(tmp, PATH)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    a = s.add_parser("add"); a.add_argument("label"); a.add_argument("--days", type=float, default=14)
    s.add_parser("list")
    r = s.add_parser("revoke"); r.add_argument("id")
    o = p.parse_args()
    os.makedirs(os.path.dirname(os.path.abspath(PATH)), exist_ok=True)
    with os.fdopen(os.open(PATH + ".lock", os.O_WRONLY | os.O_CREAT, 0o600), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        d, now, day = load(), time.time(), lambda t: time.strftime("%Y-%m-%d %H:%M", time.localtime(t))
        if o.cmd == "add":
            if not (math.isfinite(o.days) and 0 < o.days <= 3650): sys.exit("--days must be more than 0 and at most 3650")
            key, i = secrets.token_urlsafe(18), secrets.token_hex(3)
            d["keys"].append({"id": i, "label": o.label[:60], "hash": hashlib.sha256(key.encode()).hexdigest(), "created": now, "expires": now + o.days * 86400})
            save(d)
            print(f"id {i}, works until {day(now + o.days * 86400)}. Key (shown only now):\n{key}")
        elif o.cmd == "revoke":
            hit = [k for k in d["keys"] if k.get("id") == o.id]
            if not hit: sys.exit(f"no key with id {o.id}")
            hit[0]["revoked"] = now; save(d); print(f"revoked {o.id} ({hit[0].get('label', '')})")
        else:
            for k in d["keys"]:
                state = "revoked" if k.get("revoked") else "expired" if k["expires"] <= now else "active"
                print(f"{k['id']:8} {state:8} until {day(k['expires'])}  {k.get('label', '')}")
            if not d["keys"]: print("no guest keys")


if __name__ == "__main__":
    main()
