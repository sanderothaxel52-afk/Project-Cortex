#!/usr/bin/env python3
"""
Project Cortex local Python reinforcement learning worker.
Listens strictly on 127.0.0.1 and reports real dependency availability honestly.
"""

from __future__ import annotations

import json
import os
import signal
import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

HOST = "127.0.0.1"
PORT = int(os.environ.get("RL_WORKER_PORT", "4102"))


def probe_modules() -> dict:
    info = {
        "python": sys.version.split()[0],
        "numpy": False,
        "gymnasium": False,
        "torch": False,
        "cuda_available": False,
        "device": "cpu",
    }
    try:
        import numpy  # noqa: F401
        info["numpy"] = True
    except Exception:
        pass
    try:
        import gymnasium  # noqa: F401
        info["gymnasium"] = True
    except Exception:
        pass
    try:
        import torch
        info["torch"] = True
        cuda = bool(torch.cuda.is_available())
        info["cuda_available"] = cuda
        info["device"] = "cuda" if cuda else "cpu"
    except Exception:
        pass
    return info


STATE = {
    "started_at": datetime.now(timezone.utc).isoformat(),
    "active_episode": False,
    "episodes_completed": 0,
    "modules": probe_modules(),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002
        return

    def _send(self, code: int, payload: dict):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path == "/health":
            self._send(
                200,
                {
                    "ok": True,
                    "service": "cortex-learning-worker",
                    "pid": os.getpid(),
                    "host": HOST,
                    "port": PORT,
                    "modules": STATE["modules"],
                },
            )
            return
        if path == "/status":
            self._send(200, {"ok": True, **STATE})
            return
        self._send(404, {"ok": False, "error": "Not found"})

    def do_POST(self):  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path == "/stop":
            STATE["active_episode"] = False
            self._send(200, {"ok": True, "message": "Learning worker stopped active episode."})
            return
        if path == "/episode/start":
            mods = STATE["modules"]
            if not mods["gymnasium"] or not mods["numpy"]:
                self._send(
                    503,
                    {
                        "ok": False,
                        "error": "gymnasium and numpy are not installed in the worker virtual environment yet.",
                        "modules": mods,
                    },
                )
                return
            self._send(
                200,
                {
                    "ok": False,
                    "error": "Environment adapter ready; attach a concrete Gymnasium env before starting policy updates.",
                    "modules": mods,
                },
            )
            return
        self._send(404, {"ok": False, "error": "Not found"})


def main():
    server = HTTPServer((HOST, PORT), Handler)

    def shutdown(*_args):
        STATE["active_episode"] = False
        server.server_close()
        sys.exit(0)

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    print(f"[cortex-learning-worker] listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
