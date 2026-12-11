"""Verify local HTTPS using a trusted ephemeral certificate, without modifying trust stores."""
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.request

from auth_fixture import fixture_otp, provision, TEST_PASSWORD

ROOT = Path(__file__).resolve().parents[1]
OPENSSL = os.environ.get("EXAMWATCH_OPENSSL") or shutil.which("openssl")


@unittest.skipUnless(OPENSSL, "OpenSSL is only required to generate the local TLS test certificate")
class HttpsTests(unittest.TestCase):
    def test_https_login_enforces_transport_origin_and_secure_cookie(self):
        with tempfile.TemporaryDirectory(prefix="edumind-https-") as temporary:
            folder = Path(temporary)
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                port = listener.getsockname()[1]
            cert, key = folder / "tls-cert.pem", folder / "tls-key.pem"
            subprocess.run(
                [OPENSSL, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                 "-subj", "/CN=EduMind localhost fixture",
                 "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", str(key), "-out", str(cert)],
                capture_output=True, check=True,
            )
            env = {**os.environ, "PORT": str(port), "EXAMWATCH_DATA_DIR": temporary,
                   "EXAMWATCH_TLS_CERT": str(cert), "EXAMWATCH_TLS_KEY": str(key)}
            seed = provision(ROOT, env)
            with_missing_key = dict(env)
            del with_missing_key["EXAMWATCH_TLS_KEY"]
            broken = subprocess.run(["node","server.js"], cwd=ROOT, env=with_missing_key,
                                    capture_output=True, timeout=10)
            self.assertNotEqual(broken.returncode, 0)
            base = f"https://127.0.0.1:{port}"
            process = subprocess.Popen(["node","server.js"], cwd=ROOT, env=env,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                context = ssl.create_default_context(cafile=str(cert))
                opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=context))
                for _ in range(100):
                    self.assertIsNone(process.poll())
                    try:
                        with opener.open(base, timeout=1) as landing:
                            self.assertEqual(landing.status, 200)
                            self.assertIn("frame-ancestors 'none'", landing.headers["Content-Security-Policy"])
                        break
                    except OSError:
                        time.sleep(.05)
                else:
                    self.fail("Instance HTTPS temporaire indisponible")
                payload = json.dumps({"username":"fixture-admin", "password":TEST_PASSWORD,
                                      "otp":fixture_otp(seed)}).encode()
                for origin in (base.replace("https:", "http:"), base):
                    request = urllib.request.Request(base + "/api/auth/login", data=payload,
                        headers={"Content-Type":"application/json", "Origin":origin})
                    if origin != base:
                        with self.assertRaises(urllib.error.HTTPError) as denied:
                            opener.open(request, timeout=5)
                        self.assertEqual(denied.exception.code, 400)
                    else:
                        with opener.open(request, timeout=5) as response:
                            header = response.headers["Set-Cookie"]
                            self.assertIn("; Secure", header)
                            self.assertIn("; HttpOnly", header)
                            self.assertIn("; SameSite=Strict", header)
                            cookie = header.split(";",1)[0]
                me = urllib.request.Request(base+"/api/auth/me", headers={"Cookie":cookie})
                with opener.open(me,timeout=5) as response:
                    self.assertEqual(json.load(response)["role"], "superadmin")
            finally:
                process.terminate()
                process.wait(timeout=10)
