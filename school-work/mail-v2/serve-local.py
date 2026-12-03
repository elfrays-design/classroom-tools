"""Run the institution edition on the loopback interface only."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]

class LocalHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.wasm': 'application/wasm'}

    def allowed(self):
        host = self.headers.get('Host', '').split(':', 1)[0]
        path = unquote(urlsplit(self.path).path)
        if host not in ('127.0.0.1', 'localhost') or not path.startswith('/school-work/') or '..' in path.split('/'):
            self.send_error(404)
            return False
        return True

    def do_GET(self):
        if self.allowed():
            super().do_GET()

    def do_HEAD(self):
        if self.allowed():
            super().do_HEAD()

    def end_headers(self):
        if self.path.split('?', 1)[0].startswith(('/school-work/ai-mail.html', '/school-work/mail-v2/')):
            self.send_header('Content-Security-Policy',
                "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; "
                "connect-src 'self'; worker-src 'self' blob:; object-src 'none'; "
                "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    print(f'http://127.0.0.1:{args.port}/school-work/ai-mail.html', flush=True)
    handler = partial(LocalHandler, directory=str(ROOT))
    with ThreadingHTTPServer(('127.0.0.1', args.port), handler) as server:
        server.serve_forever()

if __name__ == '__main__':
    main()
