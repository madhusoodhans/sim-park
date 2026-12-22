"""The real telemetry collector without rocm-smi and docker sampling."""
import asyncio
import telemetry.collector as t


async def off(*a): await asyncio.sleep(1e9)
t.gpu_loop = t.docker_loop = off
t.web.run_app(t.app, host="127.0.0.1", port=t.PORT, access_log=None, print=None)
