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

            def call(host, path, expected=200, body=None, cookie="", origin=None, bearer=""):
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
                            "Authorization": "Bearer " + bearer if bearer else "",
                            "X-Forwarded-Host": "attacker.test",
                        },
                    )
                    r = c.getresponse()
                    data = r.read()
                    self.assertEqual(r.status, expected, "private subscription" if path.startswith("/sub/") else path)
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
                command("install", "--edge-host", "node.shop.test")
                self.assertEqual(json.loads(call(api, "/health")[0])["version"], "integration-0.4")
                guest = json.loads(call(portal, "/api/user/state")[0])
                self.assertTrue(guest["integration"])
                self.assertNotIn("edgeHost", guest)
                self.assertEqual(json.loads(call(admin, "/api/admin/state", cookie=cookie)[0])["edgeHost"], "node.shop.test")
                command("install", "--edge-host", "changed.shop.test", success=False)
                self.assertEqual(fingerprints(), before)

                def manage(action, status=200, **data):
                    return json.loads(call(admin, url + action, status, dict(password=owner["password"], **data), cookie)[0])

                def sync(kind, key, status=200, **data):
                    return json.loads(call(api, "/sync/v1/" + kind, status, data, bearer=key)[0])

                command("install", "--edge-host", "node.shop.test,node.shop.test", success=False)
                command("install", "--edge-host", "node.shop.test,other.shop.test")
                hosts = json.loads(call(admin, "/api/admin/state", cookie=cookie)[0])["edgeHosts"]
                self.assertEqual(hosts, ["node.shop.test", "other.shop.test"])
                extra = manage("node", name=hosts[1], group="default")
                sync("enroll", extra["secret"], 403, name=hosts[0])
                extra_key = sync("enroll", extra["secret"], name=hosts[1])["token"]
                sync("node", extra_key, 403, port=443, name=hosts[0])
                extra_rev = sync("node", extra_key, port=443, name=hosts[1], running=True)["revision"]
                sync("node", extra_key, port=443, name=hosts[1], running=True, revision=extra_rev)
                manage("cloneNode",400,id=extra["id"],name="not-allowed.shop.test")
                node = manage("cloneNode", id=extra["id"], name=hosts[0])
                key = sync("enroll", node["secret"])["token"]
                sync("enroll", node["secret"], 403)
                revision = sync("node", key, port=443, running=True)["revision"]
                sync("node", key, port=443, running=True, revision=revision, build="0.5.0")
                probe = (home / "integration/probe").read_text()
                sync("probe", key, 403, port=443)
                sync("node", probe, 403, port=443)
                sync("probe", probe, reachable=True, port=443, latency=5)
                call(site, "/sync/v1/node", 403, {}, bearer=key)
                for action in ("registration", "payments"):
                    manage(action, enabled=True)
                plan = manage("plan", name="Test", en="Test", group="default", level=2, price=100,
                              currency="USD", months=1, quota=20, devices=2, speed=100)
                manage("testCode", 400, email="test@example.com", purpose="register")
                addr = "test@example.invalid"
                code = manage("testCode", email=addr, purpose="register")["secret"]
                password = os.urandom(24).hex()
                user = "/api/user/action/"
                headers = call(portal, user+"register", body=dict(email=addr,password=password,code=code,accepted=True))[1]
                session = headers.getheader("Set-Cookie").split(";")[0]

                def act(action, status=200, **data):
                    return json.loads(call(portal,user+action,status,data,session)[0])

                def state():
                    return json.loads(call(portal,"/api/user/state",cookie=session)[0])

                for action in ("pay","intent","confirm","topup","testCode"):
                    act(action,403)
                gift = manage("issue", amount=500,currency="USD",remaining=1,days=1)["secret"]
                act("redeem",code=gift)
                act("redeem",409,code=gift)
                oid = act("order",id=plan["id"],revision=1,key=os.urandom(12).hex())["id"]
                sync("probe", probe, reachable=False, port=443, latency=50)
                self.assertEqual(act("balance",409,id=oid)["error"],"offline")
                self.assertEqual(state()["wallet"][0]["balance"],500)
                self.assertFalse(state()["services"])
                sync("probe", probe, reachable=True, port=443, latency=5)
                for _ in range(2):
                    self.assertEqual(act("balance",id=oid)["status"], "paid")
                self.assertEqual(state()["wallet"][0]["balance"],400)
                act("device",name="Test")
                device = state()["devices"][0]["id"]
                sync("probe", probe, reachable=True, name=hosts[1], port=443, latency=7)
                feed = act("feed", password=password, device=device)
                restored = act("feed",password=password,device=device,kind="resume")
                self.assertTrue(restored["secret"] == feed["secret"])
                endpoint = "/api/user/subscription"
                def read_feed():
                    return json.loads(call(portal, endpoint, bearer=feed["secret"])[0])
                self.assertEqual({n["name"] for n in read_feed()["nodes"]}, set(hosts))
                config = json.loads(call(portal, endpoint+"?format=sing-box", bearer=feed["secret"])[0])
                entries = [entry for entry in config["outbounds"] if entry["type"]=="vless"]
                self.assertEqual(len(entries), 1)
                self.assertEqual(entries[0]["server"], hosts[0])
                self.assertTrue(entries[0]["tls"]["enabled"])
                credential = entries[0]["uuid"].replace("-", "")
                remote = act("prepareSubscription", password=password, platform="iOS", kind="singbox", transport="vless", device=device)
                path = remote["url"].removeprefix("https://" + portal)
                self.assertTrue(path.startswith("/sub/"))
                self.assertTrue(json.loads(call(portal, path)[0]) == config)
                for wrong in {admin, site, api} - {portal}:
                    if wrong:
                        call(wrong, path, 403)
                manage("pauseSubscription", id=state()["me"][0]["id"], enabled=True, note="pause")
                call(portal, path, 403)
                manage("pauseSubscription", id=state()["me"][0]["id"], enabled=False, note="resume")
                call(portal, path)
                sync("probe", probe, reachable=False, name=hosts[0], port=443, latency=5)
                call(portal, path, 409)
                sync("probe", probe, reachable=True, name=hosts[0], port=443, latency=5)
                self.assertTrue(json.loads(call(portal, path)[0]) == config)
                call(portal, endpoint+"?format=trojan", 409, bearer=feed["secret"])
                manage("reconfigure", id=extra["id"], group="isolated")
                def resync():
                    rev = sync("node",extra_key,port=443,name=hosts[1],running=True)["revision"]
                    return sync("node",extra_key,port=443,name=hosts[1],running=True,revision=rev)
                denied = resync()
                self.assertFalse(denied["users"])
                self.assertEqual([n["name"] for n in read_feed()["nodes"]], hosts[:1])
                sync("stream",extra_key,403,token=credential,bytes=1)
                def share(rev, text, status=200):
                    manage("shareGroups",status,id=extra["id"],revision=rev,text=text)
                share(denied["revision"],"default,default",400)
                share(denied["revision"],"default")
                share(denied["revision"],"",409)
                shared = resync()
                self.assertTrue(shared["users"])
                self.assertEqual({n["name"] for n in read_feed()["nodes"]},set(hosts))
                sync("stream",extra_key,token=credential)
                share(shared["revision"],"")
                self.assertFalse(resync()["users"])
                sync("stream",extra_key,403,token=credential,bytes=1)
                def access(rev, level, enabled=True, status=200):
                    manage("nodeAccess", status, id=extra["id"], revision=rev, level=level, enabled=enabled)
                original = resync()["revision"]
                access(original,65536,status=400)
                access(original,-1,status=400)
                access(original,1)
                access(original,0,status=409)
                for level in (2,3,0):
                    active = resync()
                    self.assertTrue(active["users"] if level != 0 else not active["users"])
                    allowed = level != 0
                    self.assertEqual(len(read_feed()["nodes"]), 2 if allowed else 1)
                    sync("stream",extra_key,200 if allowed else 403,token=credential)
                    access(active["revision"],level,level != 0)
                self.assertFalse(resync()["users"])
                manage("reconfigure",id=extra["id"],group="default")
                resync()
                reserve = sync("stream",key,token=credential,bytes=400,direction="download")
                sync("complete",extra_key,403,batch=reserve["batch"],bytes=100)
                sync("complete",key,409,batch=reserve["batch"],bytes=401)
                for _ in range(2):
                    sync("complete",key,batch=reserve["batch"],bytes=100)
                sync("complete",key,409,batch=reserve["batch"],bytes=99)
                self.assertEqual(state()["usage"][0]["raw_bytes"],100)
                sync("probe", probe, reachable=False, name=hosts[1], port=443, latency=5)
                self.assertEqual([n["name"] for n in read_feed()["nodes"]], hosts[:1])
                call(portal, endpoint, 403, cookie=session)
                profile = act("profile",password=password,kind="json",device=device,node=node["id"])
                call(portal, endpoint, 200, bearer=feed["secret"])
                sync("stream",key,token=credential)
                self.assertEqual(profile["endpoint"],"https://node.shop.test/content")
                sync("probe", probe, reachable=False, name=hosts[1], port=443, latency=5)
                sync("probe", probe, 403, reachable=True, name="unknown.shop.test", port=443)
                act("device",name="Tablet")
                tablet=state()["devices"][0]["id"]
                act("profile",password=password,kind="json",device=tablet,node=node["id"])
                sync("claim",key,403,device=tablet,token=profile["token"])
                self.assertNotIn("profile_digest",state()["devices"][0])
                batch = sync("claim",key,device=device,token=profile["token"])["batch"]
                for _ in range(2):
                    sync("complete",key,batch=batch)
                self.assertEqual(len(state()["usage"]),2)
                act("remove",id=tablet)
                act("credential",password=password)
                call(portal, path, 403)
                sync("claim",key,403,device=device,token=profile["token"])
                act("requestRefund",id=oid,note="integration")
                manage("refund",id=oid,note="integration")
                self.assertEqual(state()["wallet"][0]["balance"],500)
                sync("claim",key,403,device=device,token=profile["token"])
                manage("revoke",id=node["id"])
                sync("node",key,403,port=443)
                replacement=manage("renewNode",id=node["id"])["secret"]
                new_key=sync("enroll",replacement)["token"]
                sync("enroll",replacement,403)
                sync("node",key,403,port=443)
                sync("node",new_key,port=443,running=True)
                self.assertEqual(len(state()["usage"]),2)
                act("logout")
                self.assertNotIn("me",state())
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
