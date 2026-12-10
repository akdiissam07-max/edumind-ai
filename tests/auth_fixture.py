"""Provision ephemeral credentials through the same local CLI as real users."""
from http.cookiejar import CookieJar
import json
import base64
import hmac
import time
import subprocess
import urllib.request

TEST_PASSWORD = "EduMind fixture only, never a production password"


def provision(root, env):
    subprocess.run(
        ["node", "auth-admin.js", "fixture-admin"], input=TEST_PASSWORD.encode(),
        cwd=root, env=env, capture_output=True, check=True,
    )
    result = subprocess.run(
        ["node", "auth-admin.js", "--enroll-mfa", "fixture-admin"],
        cwd=root, env=env, capture_output=True, check=True,
    )
    return result.stdout.decode().strip()


def fixture_otp(secret):
    counter = (int(time.time()) // 30).to_bytes(8, "big")
    digest = hmac.digest(base64.b32decode(secret), counter, "sha1")
    offset = digest[-1] & 15
    return f"{(int.from_bytes(digest[offset:offset+4], 'big') & 0x7fffffff) % 1_000_000:06d}"


def login(base, username="fixture-admin", password=TEST_PASSWORD, otp=None):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))
    req = urllib.request.Request(
        base + "/api/auth/login", data=json.dumps({"username": username, "password": password, "otp": otp}).encode(),
        headers={"Content-Type": "application/json", "Origin": base},
    )
    with opener.open(req, timeout=10):
        pass
    return opener
