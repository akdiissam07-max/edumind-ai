"""Provision ephemeral credentials through the same local CLI as real users."""
from http.cookiejar import CookieJar
import json
import subprocess
import urllib.request

TEST_PASSWORD = "EduMind fixture only, never a production password"


def provision(root, env):
    subprocess.run(
        ["node", "auth-admin.js", "fixture-admin"], input=TEST_PASSWORD.encode(),
        cwd=root, env=env, capture_output=True, check=True,
    )


def login(base, username="fixture-admin", password=TEST_PASSWORD):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))
    req = urllib.request.Request(
        base + "/api/auth/login", data=json.dumps({"username": username, "password": password}).encode(),
        headers={"Content-Type": "application/json", "Origin": base},
    )
    with opener.open(req, timeout=10):
        pass
    return opener
