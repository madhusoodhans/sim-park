"""S1/O4/O5: deploy/serve_qwen4.sh takes the tuning flags by environment variable, and changes nothing by default.

`docker` is replaced by a stub that only records its arguments, so no container is created and no GPU is touched.
The default command line is compared with the one the live fleet-qwen4 container was started with
(docker inspect, 2026-12-22), minus the KV offload, which the live server gets from KV_OFFLOAD_GB=64.
"""
import os, stat, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "deploy", "serve_qwen4.sh")

LIVE = ["--served-model-name", "qwen4-35b-a3b", "--max-model-len", "131072", "--gpu-memory-utilization", "0.68",
        "--max-num-seqs", "64", "--enable-prefix-caching", "--enable-prompt-tokens-details", "--language-model-only",
        "--trust-remote-code", "--reasoning-parser", "qwen4", "--enable-auto-tool-choice", "--tool-call-parser", "qwen4",
        '--speculative-config', '{"method":"mtp","num_speculative_tokens":3,"index_share_for_mtp_iteration":true,'
        '"draft_lm_head_quantization":"fp8"}']


def run(tmp_path, **env):
    bin_ = tmp_path / "bin"
    bin_.mkdir(exist_ok=True)
    out = tmp_path / "args.txt"
    d = bin_ / "docker"
    d.write_text('#!/bin/bash\n[ "$1" = run ] && printf "%%s\\n" "$@" > "%s"\nexit 0\n' % out)
    d.chmod(d.stat().st_mode | stat.S_IEXEC)
    e = {**os.environ, "PATH": f"{bin_}:{os.environ['PATH']}", "ESCAPE_I_OWN_THE_GPU": "1", **env}
    r = subprocess.run(["bash", SCRIPT], env=e, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    return out.read_text().splitlines()


def model_args(argv):
    """Everything after the image name = what vLLM is started with."""
    i = [n for n, a in enumerate(argv) if a.startswith("vllm/vllm-openai-rocm")][0]
    return argv[i + 2:]          # + the model snapshot path


def test_defaults_match_the_live_server(tmp_path):
    assert model_args(run(tmp_path)) == LIVE


def test_each_knob_adds_exactly_its_flag(tmp_path):
    a = model_args(run(tmp_path, CAPTURE="2048", QUEUE_REQS="96", QUEUE_TOKENS="32768",
                        SCHED_POLICY="priority", BATCHED_TOKENS="8192", KV_OFFLOAD_GB="64"))
    for flag, val in (("--max-cudagraph-capture-size", "2048"), ("--max-num-queued-reqs", "96"),
                      ("--max-num-queued-tokens", "32768"), ("--scheduling-policy", "priority"),
                      ("--max-num-batched-tokens", "8192"), ("--kv-offloading-size", "64")):
        assert a[a.index(flag) + 1] == val, flag
    assert "--kv-offloading-backend" in a
    assert set(LIVE) - set(a) == set()        # the baseline flags are all still there


def test_speculative_decoding_can_be_switched_off_and_resized(tmp_path):
    assert not any("speculative" in x for x in run(tmp_path, SPEC_TOKENS="off"))
    a = run(tmp_path, SPEC_TOKENS="1")
    assert any('"num_speculative_tokens":1' in x for x in a)
