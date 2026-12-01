#!/usr/bin/env python3
"""Lokaler Server für Viewer und Georeferenzierung: python3 tools/serve.py [port]"""
import functools, json, pathlib, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_POST(self):
        # nur Anfragen der eigenen Seite annehmen
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "")
        if self.path != "/save-georef" or origin != f"http://{host}" or host.split(":")[0] not in ("localhost", "127.0.0.1"):
            return self.send_error(403)
        try:
            data = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 20000)))
            assert data["scale"] > 0 and len(data["quaternion_xyzw"]) == 4 and len(data["translation_enu"]) == 3
        except Exception:
            return self.send_error(400)
        (DOCS / "data" / "georef.json").write_text(json.dumps(data, indent=1))
        self.send_response(204)
        self.end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
print(f"Viewer:            http://localhost:{port}/\nGeoreferenzierung: http://localhost:{port}/georef.html")
ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=str(DOCS))).serve_forever()
