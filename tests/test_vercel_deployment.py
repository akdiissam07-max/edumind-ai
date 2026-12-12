import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
from tempfile import TemporaryDirectory
import time
import unittest

from auth_fixture import provision, fixture_otp, TEST_PASSWORD


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = "https://examwatch-example.vercel.app"
PROXY = "https://backend-example.ts.net"


class VercelDeploymentTests(unittest.TestCase):
    def test_staged_frontend_contains_assets_and_api_rewrite_only(self):
        with TemporaryDirectory() as temporary:
            output = Path(temporary) / "static"
            subprocess.run(
                ["node", "deployment/prepare-vercel.js", PROXY, str(output)],
                cwd=ROOT, check=True, capture_output=True,
            )
            config = json.loads((output / "vercel.json").read_text(encoding="utf-8"))
            self.assertEqual(config["outputDirectory"], "public")
            self.assertEqual(config["rewrites"], [
                {"source": "/api/:path*", "destination": PROXY + "/api/:path*"},
            ])
            self.assertTrue((output / "public" / "auth-ui.js").is_file())
            self.assertEqual({path.name for path in output.iterdir()}, {"public", "vercel.json"})
            refused = subprocess.run(
                ["node", "deployment/prepare-vercel.js", PROXY + "/outside", str(output)],
                cwd=ROOT, capture_output=True,
            )
            self.assertNotEqual(refused.returncode, 0)

    def test_proxy_requires_vercel_origin_sets_secure_cookie_and_keeps_empty_db(self):
        with TemporaryDirectory() as temporary, socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            env = {
                **os.environ, "PORT": str(port), "EXAMWATCH_DATA_DIR": temporary,
                "EXAMWATCH_PUBLIC_ORIGIN": PUBLIC, "EXAMWATCH_PROXY_ORIGIN": PROXY,
            }
            secret = provision(ROOT, env)
            sock.close()
            with subprocess.Popen(
                ["node", "server.js"], cwd=ROOT, env=env,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            ) as process:
                try:
                    self.verify_proxy(port, secret)
                finally:
                    process.terminate()
                    process.wait(timeout=10)

    def verify_proxy(self, port, secret):
        def request(method, route, headers, content=None):
            link = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
            try:
                link.request(method, route, content, headers)
                response = link.getresponse()
                return response.status, response.getheader("Set-Cookie"), json.loads(response.read())
            finally:
                link.close()

        host = {"Host": "backend-example.ts.net"}
        for _ in range(60):
            try:
                status, _, _ = request("GET", "/api/auth/me", host)
                break
            except OSError:
                time.sleep(.1)
        else:
            self.fail("Le serveur Vercel de test ne répond pas.")
        self.assertEqual(status, 401)
        headers = {**host, "Content-Type": "application/json"}
        body = json.dumps({"username": "fixture-admin", "password": TEST_PASSWORD, "otp": fixture_otp(secret)})
        self.assertEqual(request("POST", "/api/auth/login", {**headers, "Origin": PROXY}, body)[0], 400)
        self.assertEqual(request("POST", "/api/auth/login", {
            **headers, "Host": "unconfigured.example", "Origin": PUBLIC,
        }, body)[0], 400)
        status, cookie, _ = request("POST", "/api/auth/login", {**headers, "Origin": PUBLIC}, body)
        self.assertEqual(status, 200)
        self.assertIn("; Secure", cookie)
        self.assertIn("; HttpOnly", cookie)
        status, _, state = request("GET", "/api/state", {**host, "Cookie": cookie.split(";")[0]})
        self.assertEqual(status, 200)
        self.assertEqual(state["students"], [])
        self.assertEqual(state["rooms"], [])


if __name__ == "__main__":
    unittest.main()
