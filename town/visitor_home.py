"""Build hermes/home-visitor: a second Hermes HERMES_HOME served by its own gateway process (port 8696) that only answers
player conversations. The main gateway is one Python process shared by all 48 NPC loops (~90% CPU): a visitor turn waited
~4.6 s in it before its first model call (0.2 s when the town is paused). A separate process removes that wait.
Profiles are copies of the main ones (config, SOUL, .env) with the memories dir symlinked, so persona and memory stay the same.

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


def visitor_config(src_text, keeper):
    """Visitor profiles get a small toolset (no move/trade/say/run_python/submit_work) and max_turns 4: fewer tokens, no tool loops."""
    c = yaml.safe_load(src_text) or {}
    c.setdefault("mcp_servers", {}).setdefault("town", {})["tools"] = {"include": VISITOR_TOOLS + (["shop_info"] if keeper else [])}
    c["agent"] = {**(c.get("agent") or {}), "max_turns": 4}
    return yaml.safe_dump(c, sort_keys=False, width=200)


def link(src, dst):
    if os.path.exists(src) and not os.path.lexists(dst):
        os.symlink(src, dst)


def main():
    os.makedirs(os.path.join(DST, "profiles"), exist_ok=True)
    os.chmod(DST, 0o700)
    cp(os.path.join(SRC, "config.yaml"), os.path.join(DST, "config.yaml"), 0o600)
    cp(os.path.join(SRC, "auth.json"), os.path.join(DST, "auth.json"), 0o600)
    cp(os.path.join(SRC, "SOUL.md"), os.path.join(DST, "SOUL.md"), 0o600)
    env = open(os.path.join(SRC, ".env")).read()
    env = re.sub(r"^API_SERVER_PORT=.*$", f"API_SERVER_PORT={PORT}", env, flags=re.M)
    if "API_SERVER_PORT=" not in env: env += f"API_SERVER_PORT={PORT}\n"
    p = os.path.join(DST, ".env")
    if not os.path.exists(p) or open(p).read() != env:
        open(p, "w").write(env); os.chmod(p, 0o600)
    for d in ("skills", "plugins", "memories"):
        link(os.path.join(SRC, d), os.path.join(DST, d))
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
        link(os.path.join(s, "memories"), os.path.join(d, "memories"))
    print("visitor home ready:", DST, "port", PORT)


if __name__ == "__main__":
    main()
