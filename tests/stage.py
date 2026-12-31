"""Offline checks plus an opt-in lifecycle test confined to GitHub-hosted runners."""

import base64
import hashlib
import hmac
import http.client
import importlib.util
import json
import os
from pathlib import Path
import socket
import ssl
import struct
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

entry = Path(__file__).resolve().parents[1] / "deploy/stage/install.py"
spec = importlib.util.spec_from_file_location("stage", entry)
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)
single = dict(site="shop.test", admin="shop.test", portal="shop.test", api="", ip="")
multi = dict(
    site="shop.test",
    admin="admin.shop.test",
    portal="portal.shop.test",
    api="api.shop.test",
    ip="",
)


class Checks(unittest.TestCase):
    def test_domains(self):
        stage.validate(single)
        stage.validate(multi)
        for name in (
            "127.0.0.1",
            "admin.test:8080",
            "a.test/foo",
            "a.test\nbad.test",
            "-x.test",
            "a.test@evil.test",
            "localhost",
            "*.test",
            "UPPER.test",
            "a..test",
            "a.example.org",
        ):
            with self.assertRaises(stage.Problem):
                stage.validate({**multi, "site": name})
        with self.assertRaises(stage.Problem):
            stage.validate({**multi, "api": multi["admin"]})
        with self.assertRaises(stage.Problem):
            stage.validate({**single, "ip": "127.0.0.1"})

    def test_dns_and_tls(self):
        cfg = dict(
            site="ci.example.org",
            admin="ci.example.org",
            portal="ci.example.org",
            api="",
            ip="8.8.8.8",
        )
        # Synthetic resolution only. No packets are sent to this address.
        answer = (None, None, None, None, (cfg["ip"], 443))
        stage.dns_check(cfg, lambda *args, **kw: [answer])
        for answers in (
            [],
            [(None, None, None, None, ("127.0.0.1", 443))],
            [answer, (None, None, None, None, ("::1", 443))],
        ):
            with self.assertRaises(stage.Problem):
                stage.dns_check(cfg, lambda *args, **kw: answers)
        self.assertNotIn("tls internal", stage.caddyfile(cfg))
        self.assertIn("tls internal", stage.caddyfile(multi))

    def test_limits(self):
        stage.resources(2, 3000, 6144)
        for limits in ((1, 4096, 9000), (2, 500, 9000), (4, 4096, 4000)):
            with self.assertRaises(stage.Problem):
                stage.resources(*limits)
        with patch.object(socket, "socket") as sock:
            sock.return_value.__enter__.return_value.bind.side_effect = OSError
            with self.assertRaises(stage.Problem):
                stage.check_ports("127.0.0.1")


class Loopback(http.client.HTTPSConnection):
    def connect(self):
        self.sock = self._context.wrap_socket(
            socket.create_connection(("127.0.0.1", 443), timeout=8),
            server_hostname=self.host,
        )


@unittest.skipUnless(
    os.getenv("XP_STAGE_CI") == "1" and sys.platform == "linux", "CI only"
)
class Lifecycle(unittest.TestCase):
    def exercise(self, instance, cfg):
        home = stage.BASE / ("xpstage-" + instance)
        self.assertFalse(home.exists())

        def command(action, *extra, success=True):
            args = [
                sys.executable,
                "-B",
                str(entry),
                action,
                "--instance",
                instance,
                "--site",
                cfg["site"],
                "--portal",
                cfg["portal"],
                "--admin",
                cfg["admin"],
                "--api",
                cfg["api"],
                *extra,
            ]
            result = subprocess.run(args, timeout=1500)
            self.assertEqual(result.returncode == 0, success)

        def fingerprints():
            return {
                name: hashlib.sha256((home / name).read_bytes()).hexdigest()
                for name in stage.KEYS
            }

        try:
            command("check")
            self.assertFalse(home.exists())
            if cfg["api"]:
                # Stop after atomic credential preparation, then resume via the CLI.
                stage.initialize(home, cfg)
                initial = fingerprints()
            command("install")
            before = fingerprints()
            if cfg["api"]:
                self.assertEqual(initial, before)
            ca = home / "certs/caddy/pki/authorities/local/root.crt"
            context = ssl.create_default_context(cafile=str(ca))

            def call(host, path, expected=200, body=None, cookie="", origin=None):
                c = Loopback(host, context=context)
                try:
                    c.request(
                        "POST" if body is not None else "GET",
                        path,
                        json.dumps(body) if body is not None else None,
                        {
                            "Content-Type": "application/json",
                            "Origin": "https://" + (origin or host),
                            "X-Panel": "local",
                            "Cookie": cookie,
                            "X-Forwarded-Host": "attacker.test",
                        },
                    )
                    r = c.getresponse()
                    data = r.read()
                    self.assertEqual(r.status, expected, path)
                    return data, r
                finally:
                    c.close()

            site, portal, admin, api = [
                cfg[k] for k in ("site", "portal", "admin", "api")
            ]
            for host, path in (
                (site, "/"),
                (site, "/pricing"),
                (portal, "/dashboard"),
                (admin, "/admin"),
            ):
                self.assertIn(b"<html", call(host, path)[0].lower())
            plain = http.client.HTTPConnection("127.0.0.1", 80, timeout=6)
            plain.request("GET", "/pricing", headers={"Host": site})
            self.assertEqual(
                plain.getresponse().getheader("Location"),
                "https://" + site + "/pricing",
            )
            plain.close()
            with self.assertRaises((ssl.SSLError, ConnectionError)):
                call("unknown.test", "/")
            if api:
                call(api, "/api/public/site")
                call(api, "/api/admin/state", 403)
                call(portal, "/api/admin/state", 403)
                self.assertEqual(
                    call(site, "/login?lang=en-US", 302)[1].getheader("Location"),
                    "https://" + portal + "/login?lang=en-US",
                )
                self.assertEqual(
                    call(site, "/admin", 302)[1].getheader("Location"),
                    "https://" + admin + "/admin",
                )
            call(site, "/sync/v1/node", 404, {})
            call(portal, "/api/user/action/pay", 403, {})
            url = "/api/admin/action/"
            call(admin, url + "prepare", 403, {}, origin="attacker.test")
            owner = {
                "email": "owner@example.invalid",
                "password": os.urandom(24).hex(),
                "key": (home / "runtime/setup.txt").read_text().strip(),
            }
            factor = json.loads(call(admin, url + "prepare", body=owner)[0])["secret"]
            if time.time() % 30 > 27:
                time.sleep(3)
            mac = hmac.digest(
                base64.b32decode(factor),
                struct.pack(">Q", int(time.time() / 30)),
                "sha1",
            )
            offset = mac[-1] & 15
            owner["code"] = str(
                (int.from_bytes(mac[offset : offset + 4], "big") & 0x7FFFFFFF) % 1000000
            ).zfill(6)
            cookie = call(admin, url + "setup", body=owner)[1].getheader("Set-Cookie")
            for flag in ("Secure", "HttpOnly", "SameSite=Strict"):
                self.assertTrue(flag in cookie)
            self.assertTrue("domain=" not in cookie.lower())
            cookie = cookie.split(";")[0]
            call(admin, "/api/admin/state?studio=1", cookie=cookie)
            if api:
                call(site, "/api/admin/state?studio=1", 403, cookie=cookie)
                call(admin, url + "logout", 403, {}, cookie, origin=portal)
            command("check")
            command("status")
            # A different project may not take the current gateway ports.
            command("check", "--instance", "ci-conflict", success=False)
            if api:
                command("install", "--site", "changed.test", success=False)
                key = home / "runtime/setup.txt"
                key.rename(key.with_suffix(".saved"))
                try:
                    command("install", success=False)
                    self.assertFalse(key.exists())
                    key.write_text(os.urandom(32).hex() + "\n")
                    os.chown(key, 10001, 10001)
                    key.chmod(0o600)
                    command("install", success=False)
                finally:
                    key.with_suffix(".saved").rename(key)
                # Simulate an interrupted start with data but no running application.
                stage.compose(home, cfg, "stop", "panel", "gateway")
                command("install")
                self.assertEqual(fingerprints(), before)
                command("install")
                self.assertEqual(fingerprints(), before)
                self.assertFalse(
                    json.loads(call(admin, "/api/admin/state")[0])["setup"]
                )
                call(admin, "/api/admin/state?studio=1", cookie=cookie)
                call(admin, url + "prepare", 409, owner)
            print(
                "PASS installation",
                instance,
                "TLS, role boundaries, admin, persistence",
                flush=True,
            )
        finally:
            if home.exists():
                stage.compose(home, cfg, "down", "--remove-orphans")

    def test_split(self):
        self.exercise("ci-split", multi)

    def test_single(self):
        self.exercise("ci-single", single)


if __name__ == "__main__":
    unittest.main(verbosity=2)
