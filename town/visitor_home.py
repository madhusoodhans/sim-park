"""Build hermes/home-visitor: a second Hermes HERMES_HOME served by its own gateway process (port 8696) that only answers
player conversations. The main gateway is one Python process shared by all 48 NPC loops (~90% CPU): a visitor turn waited
~4.6 s in it before its first model call (0.2 s when the town is paused). A separate process removes that wait.
Profiles are copies of the main ones (config, SOUL, .env) without the memory tool and folder: one player's words must not reach another.
A home built by an older version is repaired: its links to the shared memories go, the memories themselves stay.

  python -m town.visitor_home            # idempotent
"""
import os, re, shutil

import yaml

from . import content

ROOT = content.ROOT
SRC = os.path.join(ROOT, "hermes", "home")
DST = os.path.join(ROOT, "hermes", "home-visitor")
PORT = os.environ.get("VISITOR_GATEWAY_PORT", "8696")


def cp(src, dst, mode=None):
    if os.path.exists(src) and (not os.path.exists(dst) or open(src, "rb").read() != open(dst, "rb").read()):
        shutil.copyfile(src, dst)
        if mode: os.chmod(dst, mode)


VISITOR_TOOLS = ["look_around", "read_book", "read_ledger"]


def quiet(c):
    """Hermes logs the start of every message at INFO, together with the session name (which holds the player id). Players' chats are not for log files."""
    c["logging"] = {**(c.get("logging") or {}), "level": "WARNING"}
    return c


def visitor_config(src_text, keeper):
    """Visitor profiles get a small toolset (no move/trade/say/run_python/submit_work) and max_turns 4: fewer tokens, no tool loops."""
    c = yaml.safe_load(src_text) or {}
    c.setdefault("mcp_servers", {}).setdefault("town", {})["tools"] = {"include": VISITOR_TOOLS + (["shop_info"] if keeper else [])}
    t = c["mcp_servers"]["town"]
    if t.get("url") and not t["url"].endswith("/visitor"): t["url"] = t["url"].rstrip("/") + "/visitor"      # the MCP server keeps what is looked up for a player private
    c["platform_toolsets"] = {k: [x for x in v if x != "memory"] for k, v in (c.get("platform_toolsets") or {}).items()}
    c["memory"] = {**(c.get("memory") or {}), "memory_enabled": False, "user_profile_enabled": False}
    c["agent"] = {**(c.get("agent") or {}), "max_turns": 4}
    return yaml.safe_dump(quiet(c), sort_keys=False, width=200)


def link(src, dst):
    if os.path.exists(src) and not os.path.lexists(dst):
        os.symlink(src, dst)


def unlink(p):
    if os.path.islink(p): os.unlink(p)      # the link only, never what it points to


def main():
    os.makedirs(os.path.join(DST, "profiles"), exist_ok=True)
    os.chmod(DST, 0o700)
    if os.path.exists(os.path.join(SRC, "config.yaml")):
        root = yaml.safe_dump(quiet(yaml.safe_load(open(os.path.join(SRC, "config.yaml"))) or {}), sort_keys=False, width=200)
        rp = os.path.join(DST, "config.yaml")
        if not os.path.exists(rp) or open(rp).read() != root:
            open(rp, "w").write(root)
        os.chmod(rp, 0o600)
    cp(os.path.join(SRC, "auth.json"), os.path.join(DST, "auth.json"), 0o600)
    cp(os.path.join(SRC, "SOUL.md"), os.path.join(DST, "SOUL.md"), 0o600)
    env = open(os.path.join(SRC, ".env")).read()
    env = re.sub(r"^API_SERVER_PORT=.*$", f"API_SERVER_PORT={PORT}", env, flags=re.M)
    if "API_SERVER_PORT=" not in env: env += f"API_SERVER_PORT={PORT}\n"
    p = os.path.join(DST, ".env")
    if not os.path.exists(p) or open(p).read() != env:
        open(p, "w").write(env); os.chmod(p, 0o600)
    for d in ("skills", "plugins"):
        link(os.path.join(SRC, d), os.path.join(DST, d))
    unlink(os.path.join(DST, "memories"))
    for n in content.npcs_all():
        s, d = os.path.join(SRC, "profiles", n["id"]), os.path.join(DST, "profiles", n["id"])
        if not os.path.isdir(s): continue
        os.makedirs(d, exist_ok=True)
        for f in ("SOUL.md", ".env", "profile.yaml"):
            cp(os.path.join(s, f), os.path.join(d, f), 0o600 if f == ".env" else None)
        if os.path.exists(os.path.join(s, "config.yaml")):
            cfg = visitor_config(open(os.path.join(s, "config.yaml")).read(), bool(content.keeper_of(n["id"])))
            cp_p = os.path.join(d, "config.yaml")
            if not os.path.exists(cp_p) or open(cp_p).read() != cfg: open(cp_p, "w").write(cfg)
        unlink(os.path.join(d, "memories"))
    print("visitor home ready:", DST, "port", PORT)


if __name__ == "__main__":
    main()
