"""Run the API, model and UI as a single local stack or behind the Docker gateway."""

import os
import signal
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
os.chdir(root)
processes = []


def run(*args, cwd=root, commerce=False):
    env = os.environ.copy()
    if not commerce:
        for name in ("DATABASE_URL", "TWIGGY_TEST_URL", "PGPASSWORD"):
            env.pop(name, None)
    processes.append(subprocess.Popen(args, cwd=cwd, env=env))


if not os.getenv("DATABASE_URL"):
    if os.name != "nt":
        raise RuntimeError("Configure DATABASE_URL for a dedicated PostgreSQL database")
    subprocess.run([sys.executable, "runtime/database.py"], check=True)

# Scaling down an idle container is a normal stop. A child dying on its own
# still takes the nonzero exit path below.
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
try:
    run(
        sys.executable,
        "-m",
        "uvicorn",
        "backend.main:app",
        "--port",
        "8000",
        "--no-access-log",
        commerce=True,
    )
    run("node", "runtime/deps/model.mjs")
    run(
        "node",
        "node_modules/next/dist/bin/next",
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        "3000",
        cwd=root / "frontend",
    )
    run("node", "runtime/gateway.mjs")
    while all(proc.poll() is None for proc in processes):
        time.sleep(1)
    raise SystemExit("A service stopped. Check the logs.")
finally:
    for proc in reversed(processes):
        if proc.poll() is None:
            proc.terminate()
    deadline = time.monotonic() + 20
    for proc in processes:
        try:
            proc.wait(timeout=max(0, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
