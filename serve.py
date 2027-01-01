import http.server, socketserver, sys, os
os.chdir('c:/Users/Myst/Desktop/prizgames-p')
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        super().end_headers()
    def log_message(self, *args):
        pass
with socketserver.TCPServer(('127.0.0.1', 8090), Handler) as httpd:
    print('serving on http://localhost:8090')
    httpd.serve_forever()
