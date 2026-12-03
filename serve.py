"""Yerel önizleme sunucusu. Hiçbir şey kurmaz.

Çalıştırma:  python serve.py
Sonra tarayıcıda:
  http://localhost:8080/          -> site
  http://localhost:8080/_tests/   -> testler

Her sayfa açılışında site yeniden üretilir; dosyayı kaydedip sayfayı yenilemeniz yeterli.
Durdurmak için: Ctrl + C
"""
import functools
import http.server
import importlib
import threading
from pathlib import Path

import build

ROOT = Path(__file__).resolve().parent
PORT = 8080
_lock = threading.Lock()

# Yalnızca geliştirme sırasında görünen klasörler (yayına gitmez)
DEV_MOUNTS = {"/_tests/": ROOT / "tests", "/src/": ROOT / "src"}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json"}

    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        for prefix, folder in DEV_MOUNTS.items():
            if clean.startswith(prefix):
                rel = clean[len(prefix):]
                target = (folder / rel).resolve()
                if folder.resolve() in target.parents or target == folder.resolve():
                    return str(target)
                return str(folder / "__yok__")
        return super().translate_path(path)

    def do_GET(self):
        clean = self.path.split("?", 1)[0]
        if clean.endswith("/") or clean.endswith(".html"):
            with _lock:
                try:
                    importlib.reload(build)  # build.py değiştiyse en güncelini kullan
                    build.build()
                except Exception as e:  # Hata olursa tarayıcıda göster
                    self.send_response(500)
                    self.send_header("Content-Type", "text/plain; charset=utf-8")
                    self.end_headers()
                    self.wfile.write(f"Derleme hatası:\n{e}".encode("utf-8"))
                    return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    build.build()
    handler = functools.partial(Handler, directory=str(ROOT / "dist"))
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as httpd:
        print(f"Site:    http://localhost:{PORT}/")
        print(f"Testler: http://localhost:{PORT}/_tests/")
        print("Durdurmak için Ctrl + C")
        httpd.serve_forever()
