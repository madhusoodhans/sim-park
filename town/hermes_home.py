"""Create the shared Hermes home (hermes/home) the NPC gateway runs from: config.yaml, .env and .town-key.
Idempotent: an existing key is kept, config.yaml is rewritten only when it differs. Run before town.profiles.

  python -m town.hermes_home
"""
import os, secrets

import yaml

from . import content

HOME = os.path.join(content.ROOT, "hermes", "home")
PORT = os.environ.get("TOWN_GATEWAY_PORT", "8695")

CONFIG = {
    # one gateway process serves every NPC profile at /p/<profile>/v1/... (multiplexing)
    "gateway": {"multiplex_profiles": True, "api_server": {"max_concurrent_runs": 0}},
    "model": {"provider": "town", "default": "town/npc", "api_mode": "chat_completions", "context_length": 65536},
    "providers": {"town": {"api": "http://127.0.0.1:8693/a/host/v1", "api_key": "local-no-key",
                           # Hermes sends no max_tokens; without one the router finds no eligible model
                           "extra_body": {"max_tokens": 4096, "metadata": {"town_role": "npc"}}}},
}


def write(path, text, mode=None):
    if not os.path.exists(path) or open(path).read() != text:
        open(path, "w").write(text)
    if mode:
        os.chmod(path, mode)


def main():
    os.makedirs(HOME, exist_ok=True)
    os.chmod(HOME, 0o700)
    kp = os.path.join(HOME, ".town-key")
    key = open(kp).read().strip() if os.path.exists(kp) else secrets.token_hex(16)
    write(kp, key + "\n", 0o600)
    write(os.path.join(HOME, ".env"), f"API_SERVER_ENABLED=true\nAPI_SERVER_KEY={key}\nAPI_SERVER_PORT={PORT}\n", 0o600)
    cp = os.path.join(HOME, "config.yaml")
    cur = yaml.safe_load(open(cp)) if os.path.exists(cp) else {}
    write(cp, yaml.safe_dump({**(cur or {}), **CONFIG}, sort_keys=False, width=200), 0o600)
    print("hermes home ready:", HOME)


if __name__ == "__main__":
    main()
