"""Local preview server with the same clean URLs as Webflow: python3 serve.py"""
import http.server, os, urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_head(self):
        url = urllib.parse.urlsplit(self.path)
        name = url.path.rstrip("/") or "/index"
        for candidate in ([f"{name}.{url.query}.html"] if "_page=" in url.query else []) + [f"{name}.html"]:
            if os.path.isfile(self.translate_path(candidate)):
                self.path = candidate
                break
        return super().send_head()


http.server.ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()
