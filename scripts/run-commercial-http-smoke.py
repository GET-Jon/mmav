"""Exercise a locally built Lot Logic app with a synthetic Auth HTTP boundary.
Build using ONLY the documented fixture URL/keys; never run against a hosted DB.
This is an HTTP/SSR smoke test, not browser hydration, SMTP, or real Supabase Auth.
"""
import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
from http.cookiejar import CookieJar
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, HTTPRedirectHandler, build_opener, urlopen

ROOT = Path(__file__).resolve().parents[1]
AUTH_URL = "http://127.0.0.1:54391"
APP_URL = "http://127.0.0.1:54392"
USER_ID = "00000000-0000-4000-8000-000000000001"
USER = {"id": USER_ID, "aud": "authenticated", "role": "authenticated",
        "email": "smoke@example.invalid", "created_at": "2026-12-31T00:00:00Z",
        "user_metadata": {"company_name": "Fixture Auto", "dealership_zip": "29464",
                          "signup_source": "public_try_lot_logic"}, "app_metadata": {}}
def b64(data):
    return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")
# Synthetic token; verified only by the loopback test double, never a live Auth service.
TOKEN = b64({"alg": "HS256", "typ": "JWT"})+"."+b64({"sub": USER_ID, "exp": int(time.time())+3600, "role": "authenticated"})+".fixture"
calls = []

class FixtureAuth(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def reply(self, status, value):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(value).encode())

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}")
        calls.append(self.path)
        if self.path == "/auth/v1/verify" and body.get("token_hash") == "valid-fixture":
            self.reply(200, {"access_token": TOKEN, "refresh_token": "fixture-refresh",
                             "token_type": "bearer", "expires_in": 3600, "user": USER})
        else:
            self.reply(400, {"code": 400, "error_code": "otp_expired", "msg": "Synthetic expired token"})

    def do_GET(self):
        if self.path == "/auth/v1/user" and self.headers.get("Authorization") == "Bearer " + TOKEN:
            self.reply(200, USER)
        else:
            self.reply(401, {"code": 401, "msg": "No fixture session"})

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None

def get(opener, path):
    try:
        response = opener.open(APP_URL+path, timeout=15)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read().decode()

def ready():
    for _ in range(60):
        try:
            with urlopen(APP_URL+"/signup", timeout=1) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(.5)
    raise RuntimeError("Local Next.js server unavailable")

def main():
    server = ThreadingHTTPServer(("127.0.0.1", 54391), FixtureAuth)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    # The local subprocess receives only fixture application credentials.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "NODE_EXTRA_CA_CERTS") if k in os.environ}
    env.update(NEXT_PUBLIC_LL_ENGINE_AUTHORITY="1", NEXT_PUBLIC_SUPABASE_URL=AUTH_URL,
               NEXT_PUBLIC_SUPABASE_ANON_KEY="fixture_anon_only",
               SUPABASE_SERVICE_ROLE_KEY="fixture_service_only", NEXT_TELEMETRY_DISABLED="1")
    with tempfile.TemporaryFile(mode="w+") as log:
        process = subprocess.Popen([str(ROOT/"node_modules/.bin/next"), "start", "-H", "127.0.0.1", "-p", "54392"],
                                   cwd=ROOT, env=env, stdout=log, stderr=log)
        try:
            ready()
            opener = build_opener(NoRedirect(), HTTPCookieProcessor(CookieJar()))
            code, headers, body = get(opener, "/signup")
            assert code == 200 and "Create your dealership workspace" in body and "5 free evaluations" in body
            code, headers, _ = get(opener, "/evaluate")
            assert code in (303, 307, 308) and "/login" in headers["Location"]
            code, headers, _ = get(opener, "/auth/confirm?token_hash=expired-fixture&type=signup&next=/onboarding")
            assert code == 303 and headers["Location"].startswith("/login?") and "authError=confirmation" in headers["Location"]
            assert calls == ["/auth/v1/verify"]
            for next_path in ("//fixture.invalid", "/%5cfixture.invalid", "/%2ffixture.invalid", "javascript:alert(1)"):
                code, headers, _ = get(opener, "/auth/confirm?next="+next_path)
                assert code == 303 and headers["Location"].startswith("/login?next=%2F&"), headers["Location"]
            code, headers, _ = get(opener, "/auth/confirm?token_hash=valid-fixture&type=signup&next=/onboarding")
            assert code == 303 and headers["Location"] == "/onboarding" and headers.get("Set-Cookie"), (code, headers)
            code, _, body = get(opener, "/onboarding")
            assert code == 200 and "Starting your free Lot Logic trial" in body, code
            print("Built-app HTTP smoke passed: signup, protected route, expired confirmation, unsafe destinations, valid synthetic confirmation cookie and authenticated onboarding.")
        except Exception:
            log.seek(0)
            print(log.read())
            raise
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
            server.shutdown()

if __name__ == "__main__":
    main()
