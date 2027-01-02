#!/usr/bin/env python3
"""X-Panel staging only. Requires Python 3.11+ and a local Docker daemon."""

import argparse
import contextlib
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
BASE = Path("/var/lib")
DOCKER = ["docker", "--host", "unix:///var/run/docker.sock"]
# Do not inherit a remote Docker context, project overrides, proxies or XP_* secrets.
ENV = {
    "PATH": "/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin",
    "HOME": "/root",
    "LANG": "C.UTF-8",
}
KEYS = {
    "db-password": 999,
    "runtime/setup.txt": 10001,
    "runtime/xp_runtime.txt": 10001,
    "migration/xp_migrate.txt": 10001,
}
DIRS = {
    "postgres": 999,
    "migration": 10001,
    "runtime": 10001,
    "config": 10001,
    "certs": 10001,
    "socket": 10001,
}


class Problem(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Problem(message)


def run(*cmd, data=None, silent=False, timeout=90):
    result = subprocess.run(
        cmd, env=ENV, text=True, input=data, capture_output=silent, timeout=timeout
    )
    require(
        result.returncode == 0,
        "命令失败，请检查上一阶段 / Command failed, check previous step: "
        + Path(cmd[0]).name,
    )
    return (result.stdout or "").strip()


def domain(name):
    parts = name.split(".")
    return (
        len(name) <= 253
        and len(parts) >= 2
        and re.fullmatch("[a-z]{2,63}", parts[-1])
        and all(re.fullmatch("[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?", s) for s in parts)
    )


def validate(cfg):
    hosts = names(cfg)
    require(
        all(domain(h) for h in hosts),
        "域名格式错误，请使用小写域名 / Use lowercase DNS names without ports",
    )
    require(
        not cfg["api"] or cfg["api"] not in (cfg["site"], cfg["admin"], cfg["portal"]),
        "独立 API 需要不同域名 / Use a distinct API host",
    )
    if cfg["ip"]:
        try:
            ip = ipaddress.IPv4Address(cfg["ip"])
        except ValueError:
            raise Problem("请填写公网 IPv4 / Expected a public IPv4 address") from None
        require(
            ip.is_global
            and not ip.is_multicast
            and not any(
                h.endswith((".test", ".local", ".invalid", ".localhost", ".example"))
                for h in hosts
            ),
            "公网模式需要有效域名和公网 IP / Public mode requires routable names and address",
        )
    else:
        require(
            all(h.endswith(".test") for h in hosts),
            "隔离测试请使用 .test 域名 / Use .test names for loopback",
        )


def names(cfg):
    return sorted(
        set(
            [cfg["site"], cfg["admin"], cfg["portal"]]
            + ([cfg["api"]] if cfg["api"] else [])
        )
    )


def caddyfile(cfg):
    validate(cfg)
    tls = "" if cfg["ip"] else "  tls internal\n"
    return (
        "{\n  admin off\n  persist_config off\n  skip_install_trust\n"
        "  servers {\n    strict_sni_host on\n  }\n}\n"
        + ", ".join("https://" + h for h in names(cfg))
        + " {\n"
        + tls
        + "  header -Server\n  reverse_proxy unix//run/panel/http.sock {\n"
        "    header_up Host {http.request.host}\n    header_up X-Forwarded-Proto https\n  }\n}\n"
    )


def dns_check(cfg, resolve=socket.getaddrinfo):
    if not cfg["ip"]:
        return
    for h in names(cfg):
        try:
            found = {x[4][0] for x in resolve(h, 443, type=socket.SOCK_STREAM)}
        except OSError:
            found = set()
        require(
            found == {cfg["ip"]},
            f"{h} DNS 需要单条直连 A 记录 / Expected only {cfg['ip']}, got {sorted(found)}",
        )


def resources(cpu, memory, disk):
    for label, actual, minimum in (
        ("vCPU", cpu, 2),
        ("RAM MiB", memory, 3000),
        ("Free MiB", disk, 6144),
    ):
        require(
            actual >= minimum,
            f"{label} {actual} < {minimum}，请增加资源 / Increase resources",
        )


def check_ports(bind):
    for port in (80, 443):
        with socket.socket() as s:
            try:
                # Allow a stopped gateway's TIME_WAIT connections, never a live listener.
                # SO_REUSEPORT is deliberately not used.
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                s.bind((bind, port))
                s.listen(1)
            except OSError:
                raise Problem(
                    f"TCP {port} 被占用，请检查现有服务 / TCP {port} unavailable, check existing services"
                ) from None


def system_check(cfg, occupied):
    osinfo = platform.freedesktop_os_release()
    debian = osinfo.get("ID") == "debian" and osinfo.get("VERSION_ID") in ("12", "13")
    runner = osinfo.get("ID") == "ubuntu" and osinfo.get("VERSION_ID") == "24.04"
    require(
        platform.machine() == "x86_64" and (debian or (not cfg["ip"] and runner)),
        "目标系统为 Debian 12/13 amd64 / Use Debian 12 or 13 amd64",
    )
    memory = (
        int(re.search(r"MemTotal:\s*(\d+)", Path("/proc/meminfo").read_text())[1])
        // 1024
    )
    disks = [shutil.disk_usage(BASE).free]
    if Path("/var/lib/docker").exists():
        disks.append(shutil.disk_usage("/var/lib/docker").free)
    cpu, disk = len(os.sched_getaffinity(0)), min(disks) // 1048576
    print(f"资源 / Resources: {cpu} vCPU, {memory} MiB RAM, {disk} MiB free")
    resources(cpu, memory, disk)
    require(time.time() > 1735689600, "检查系统时间 / Check system clock")
    if cfg["ip"]:
        require(
            run("timedatectl", "show", "-p", "NTPSynchronized", "--value", silent=True)
            == "yes",
            "请先同步时间 / Enable and synchronize NTP",
        )
    for command in ("curl", "docker"):
        require(
            shutil.which(command, path=ENV["PATH"]),
            "缺少依赖 / Install first: " + command,
        )
    engine = run(*DOCKER, "version", "--format", "{{.Server.Version}}", silent=True)
    compose = run(*DOCKER, "compose", "version", "--short", silent=True)
    require(
        int(engine.split(".")[0]) >= 28 and int(compose.lstrip("v").split(".")[0]) >= 2,
        "请升级 Docker 和 Compose / Require Docker 28+ and Compose v2+",
    )
    run(*DOCKER, "buildx", "version", silent=True)
    print(f"Docker {engine}, Compose {compose}")
    if not occupied:
        # Also catch Docker hosts that implement port publishing without a userland listener.
        exposed = run(*DOCKER, "ps", "--format", "{{.Ports}}", silent=True)
        require(
            not re.search(r":(80|443)->[0-9]+/tcp", exposed),
            "其他容器已发布 80 或 443 / Another container publishes port 80 or 443",
        )
        check_ports("0.0.0.0" if cfg["ip"] else "127.0.0.1")
    dns_check(cfg)
    if cfg["ip"]:
        for host in (
            "registry-1.docker.io",
            "registry.npmjs.org",
            "proxy.golang.org",
            "acme-v02.api.letsencrypt.org",
        ):
            try:
                with socket.create_connection((host, 443), timeout=6):
                    pass
            except OSError:
                raise Problem(
                    f"{host}:443 无法连接 / Check DNS and outbound HTTPS"
                ) from None
    print("预检通过 / Preflight passed")


def write_new(path, value, uid, mode=0o600):
    with path.open("x") as f:
        f.write(value)
        os.fchmod(f.fileno(), mode)
        os.fchown(f.fileno(), uid, uid)


def initialize(home, cfg):
    # Atomic publication prevents a partial set of credentials from becoming active.
    require(
        not home.exists() and not home.is_symlink(),
        "目录已存在 / Refusing to replace existing state",
    )
    root = Path(tempfile.mkdtemp(prefix=".xp-new-", dir=home.parent))
    for name, uid in DIRS.items():
        folder = root / name
        folder.mkdir(mode=0o700)
        os.chown(folder, uid, uid)
    for name, uid in KEYS.items():
        write_new(root / name, secrets.token_hex(32) + "\n", uid)
    write_new(
        root / "credentials.json",
        json.dumps(key_hashes(root), sort_keys=True) + "\n",
        0,
    )
    write_new(root / "Caddyfile", caddyfile(cfg), 0, 0o644)
    write_new(root / "instance.json", json.dumps(cfg, sort_keys=True) + "\n", 0)
    root.rename(home)


def key_hashes(root):
    return {
        name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in KEYS
    }


def verify(home, cfg):
    bad = "配置或凭证缺失、权限异常或域名已变化，请恢复原文件 / Restore the original files and configuration"
    require(
        not home.is_symlink()
        and home.stat().st_uid == 0
        and stat.S_IMODE(home.stat().st_mode) == 0o700,
        bad,
    )
    for name, uid in DIRS.items():
        p = home / name
        require(p.is_dir() and not p.is_symlink() and p.stat().st_uid == uid, bad)
    for name in ("instance.json", "credentials.json", "Caddyfile"):
        p = home / name
        require(p.is_file() and not p.is_symlink() and p.stat().st_uid == 0, bad)
    require(
        json.loads((home / "instance.json").read_text()) == cfg
        and (home / "Caddyfile").read_text() == caddyfile(cfg),
        bad,
    )
    values = set()
    for name, uid in KEYS.items():
        p = home / name
        require(
            p.is_file()
            and not p.is_symlink()
            and p.stat().st_uid == uid
            and stat.S_IMODE(p.stat().st_mode) == 0o600,
            bad,
        )
        value = p.read_text().strip()
        require(re.fullmatch("[a-f0-9]{64}", value) and value not in values, bad)
        values.add(value)
    require(
        json.loads((home / "credentials.json").read_text()) == key_hashes(home), bad
    )
    if (home / "initialized").exists():
        require(
            (home / "postgres/PG_VERSION").is_file(),
            "数据库目录不完整 / Restore the original database",
        )


def edge_config(home, cfg, host="", create=False):
    root = home / "integration"
    bad = "联调配置异常 / Check edge host and probe key"
    def allowed(value):
        hosts = value.split(",")
        return (cfg["api"] and len(hosts) <= 16 and len(set(hosts)) == len(hosts)
                and all(domain(entry) and entry not in names(cfg) for entry in hosts))

    if host:
        require(allowed(host), bad)
    if create and host and not root.exists():
        temp = Path(tempfile.mkdtemp(prefix=".edge-", dir=home))
        write_new(temp / "host", host, 0)
        write_new(temp / "probe", secrets.token_hex(32), 10001)
        temp.rename(root)
    if not root.exists():
        return ""
    require(not root.is_symlink() and root.stat().st_uid == 0, bad)
    path = root / "host"
    require(path.is_file() and not path.is_symlink() and path.stat().st_uid == 0, bad)
    stored = path.read_text()
    key = root / "probe"
    require(allowed(stored)
            and (not host or stored == host or host.startswith(stored + ",")) and key.is_file() and not key.is_symlink()
            and key.stat().st_uid == 10001 and stat.S_IMODE(key.stat().st_mode) == 0o600
            and re.fullmatch("[a-f0-9]{64}", key.read_text()), bad)
    if create and host and host != stored:
        temp = root / (".host-" + secrets.token_hex(12))
        write_new(temp, host, 0)
        os.replace(temp, path)
        return host
    return stored


def compose(home, cfg, *args, quiet=False, timeout=180):
    edge = edge_config(home, cfg)
    values = dict(
        ENV,
        XP_HOME=str(home),
        XP_EDGE_HOST=edge,
        XP_IMAGE="x-panel-" + home.name + ":ci",
        XP_BIND="0.0.0.0" if cfg["ip"] else "127.0.0.1",
        XP_SITE=cfg["site"],
        XP_PORTAL=cfg["portal"],
        XP_ADMIN=cfg["admin"],
        XP_PUBLIC_API=cfg["api"],
    )
    result = subprocess.run(
        [
            *DOCKER,
            "compose",
            "--env-file",
            "/dev/null",
            "-p",
            home.name,
            "-f",
            str(HERE / "compose.yaml"),
            *(["-f", str(HERE / "integration.yaml")] if edge else []),
            *args,
        ],
        env=values,
        text=True,
        capture_output=quiet,
        timeout=timeout,
    )
    require(
        result.returncode == 0,
        "Compose 失败，检查当前步骤后用原参数重试 / Compose failed, retry the same command: "
        + args[0],
    )
    return (result.stdout or "").strip()


def create_roles(home, cfg):
    # Secret SQL travels on stdin only, never command arguments or installer output.
    sql = ["BEGIN;"]
    for role, folder in (("xp_migrate", "migration"), ("xp_runtime", "runtime")):
        password = (home / folder / (role + ".txt")).read_text().strip()
        require(
            re.fullmatch("[0-9a-f]{64}", password), "凭证无效 / Invalid credentials"
        )
        sql.append(f"""DO $$ BEGIN
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='{role}') THEN
           CREATE ROLE {role} LOGIN PASSWORD '{password}';
          END IF;
        END $$;""")
    sql += [
        "ALTER DATABASE xpanel_stage OWNER TO xp_migrate;",
        "REVOKE CREATE ON SCHEMA public FROM PUBLIC;",
        "GRANT USAGE, CREATE ON SCHEMA public TO xp_migrate;",
        "COMMIT;",
    ]
    container = compose(home, cfg, "ps", "-q", "db", quiet=True)
    require(
        re.fullmatch("[a-f0-9]{12,64}", container), "数据库未就绪 / Database not ready"
    )
    run(
        *DOCKER,
        "exec",
        "-i",
        container,
        "psql",
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        "xpanel_stage",
        data="\n".join(sql),
        silent=True,
    )


def health(home, cfg):
    args = ["curl", "--silent", "--fail", "--max-time", "4", "--noproxy", "*"]
    if not cfg["ip"]:
        args.extend(
            ["--cacert", str(home / "certs/caddy/pki/authorities/local/root.crt")]
        )
    for host in names(cfg):
        result = run(
            *args,
            "--resolve",
            host + ":443:127.0.0.1",
            "https://" + host + "/health",
            silent=True,
        )
        require(
            json.loads(result).get("version") == ("integration-0.4" if edge_config(home, cfg) else "staging-0.3"),
            "服务版本异常 / Unexpected service version",
        )


def install(home, cfg):
    verify(home, cfg)

    def dc(*args, **kwargs):
        return compose(home, cfg, *args, **kwargs)

    dc("config", "--quiet")
    print("构建与网关配置 / Build and validate gateway")
    dc("build", "panel", timeout=1200)
    dc(
        "run",
        "--rm",
        "--no-deps",
        "gateway",
        "caddy",
        "validate",
        "--config",
        "/etc/caddy/Caddyfile",
        "--adapter",
        "caddyfile",
    )
    print("初始化及迁移 / Initialize and migrate")
    dc("up", "-d", "--wait", "--wait-timeout", "90", "db")
    create_roles(home, cfg)
    if not (home / "initialized").exists():
        write_new(home / "initialized", "db\n", 0)
    dc("run", "--rm", "--no-deps", "migrate", timeout=660)
    dc("run", "--rm", "--no-deps", "panel", "server", "--preflight")
    dc("up", "-d", "--no-build", "panel", "gateway", *(["external-probe"] if cfg["ip"] and edge_config(home, cfg) else []))
    for _ in range(60):
        try:
            health(home, cfg)
            break
        except (Problem, ValueError):
            time.sleep(2)
    else:
        raise Problem(
            "检查域名、证书和容器健康后重试 / Check DNS, certificates and health, then retry"
        )
    print("安装完成 / Ready: https://" + cfg["admin"] + "/admin")
    print("首次安装码文件 / First setup code file:", home / "runtime/setup.txt")


def main():
    parser = argparse.ArgumentParser(
        allow_abbrev=False, description="X-Panel 隔离安装 / Staging installer"
    )
    parser.add_argument("action", choices=["check", "install", "status"])
    parser.add_argument("--instance", default="default", help="实例名 / Instance name")
    parser.add_argument("--site", required=True, help="官网域名 / Website domain")
    for flag, label in (
        ("portal", "用户中心 / User"),
        ("admin", "后台 / Admin"),
        ("api", "只读 API / Public API"),
    ):
        parser.add_argument("--" + flag, default="", help=label)
    parser.add_argument(
        "--public", action="store_true", help="公网 HTTPS / Enable public HTTPS"
    )
    parser.add_argument("--public-ip", default="", help="预期 IPv4 / Expected IPv4")
    parser.add_argument("--edge-host", default="", help="节点域名用逗号分隔，按序追加 / Append comma-separated node hosts in order")
    args = parser.parse_args()
    require(
        re.fullmatch("[a-z][a-z0-9-]{0,24}", args.instance),
        "实例名无效 / Invalid instance name",
    )
    require(
        args.public == bool(args.public_ip),
        "公网模式请同时指定 / Specify both --public and --public-ip",
    )
    cfg = dict(
        ip=args.public_ip,
        site=args.site,
        portal=args.portal or args.site,
        admin=args.admin or args.site,
        api=args.api,
    )
    validate(cfg)
    require(
        sys.platform == "linux" and os.geteuid() == 0,
        "请在 Linux 使用 sudo / Use sudo on Linux",
    )
    import fcntl

    os.umask(0o077)
    home = BASE / ("xpstage-" + args.instance)
    with contextlib.ExitStack() as stack:
        if args.action == "install":
            lock = stack.enter_context(
                os.fdopen(
                    os.open(
                        "/run/" + home.name + ".lock",
                        os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW,
                        0o600,
                    ),
                    "r+",
                )
            )
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise Problem(
                    "安装任务已运行 / Another installation is running"
                ) from None
        existing = home.exists()
        require(not args.edge_host or existing, "请先安装面板 / Install the base panel first")
        if existing:
            verify(home, cfg)
            edge_config(home, cfg, args.edge_host)
        if args.action == "status":
            require(existing, "尚未安装 / Not installed")
            health(home, cfg)
            print("HTTPS 与数据库就绪 / HTTPS and database ready")
            return
        occupied = False
        if existing:
            occupied = bool(
                compose(
                    home, cfg, "ps", "--status", "running", "-q", "gateway", quiet=True
                )
            )
        system_check(cfg, occupied)
        if args.action == "install":
            if not existing:
                require(
                    not run(
                        *DOCKER,
                        "ps",
                        "-aq",
                        "--filter",
                        "label=com.docker.compose.project=" + home.name,
                        silent=True,
                    ),
                    "已有同名项目 / Existing Compose project, restore its state",
                )
                initialize(home, cfg)
            edge_config(home, cfg, args.edge_host, create=True)
            install(home, cfg)


if __name__ == "__main__":
    try:
        main()
    except Problem as err:
        sys.exit(str(err))
    except (OSError, ValueError, subprocess.TimeoutExpired) as err:
        sys.exit(
            "系统检查失败，请核对文件、权限和服务 / Check files, permissions and services: "
            + type(err).__name__
        )
