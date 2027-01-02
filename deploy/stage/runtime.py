"""Install the optional pinned Linux companion. Never run archive contents."""
import hashlib
import os
import platform
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

PIN = {
    "x86_64": ("64", "0bbcb82064445b3bac014f36769a5edb0450572648663980b37348c4ecd2b6dd",
               "ef3092f3fd22a027102a4bada7119a5e4741f8eccc3f182be44d30490cb8d956"),
    "aarch64": ("arm64-v8a", "4ec39fc76592cc756f213157852600e2b973721367f84cae63015ddffa8b3b03",
                "baa3c10832fd2c53b7a0c113c7130c3db373b7b1b9804bef9f82159cd9e76673"),
}


BOX = {
    "x86_64": ("amd64-musl", "a80076c89e8f9fcd49c74cf8a75e3a4625fe5d0e8061d65780fba3be595e4d55",
               "b6ed5e0c2d2f19454e612eab74d1c27705de734c139923ff1107a87169bd3d53"),
    "aarch64": ("arm64-musl", "8ce379c657fb5122ca6bc1482064908913c44bebb289b3f993f2371e387300fd",
                "74c3a0aaba0c759a80937ac6286013a858db2d083bfe7e009d1abb011bbd93c4"),
}


def verify(path, digest):
    if (path.is_symlink() or not path.is_file() or path.stat().st_size > 120_000_000
            or hashlib.sha256(path.read_bytes()).hexdigest() != digest):
        sys.exit("校验失败 / Runtime integrity check failed")


def main():
    if (len(sys.argv) != 2 or sys.argv[1] not in ("install", "check")
            or sys.platform != "linux" or platform.machine() not in PIN):
        sys.exit("仅限 Linux x86_64 / aarch64 · runtime.py install|check")
    base = Path("/var/lib/xp-edge-test")
    if os.geteuid() != 0:
        base = Path(".local")
    root = base / "runtime"
    if not base.is_dir() or root.is_symlink() or base.is_symlink():
        sys.exit("运行目录不安全 / Invalid runtime directory")
    install(root, "xray", PIN[platform.machine()])
    install(root, "sing-box", BOX[platform.machine()])


def install(root, name, pin):
    arch, bundle, binary = pin
    target = root / name
    if sys.argv[1] == "install" and not target.exists():
        root.mkdir(exist_ok=True)
        root.chmod(0o755)
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            path = Path(tmp) / "release.zip"
            url = f"https://github.com/XTLS/Xray-core/releases/download/v26.12.31/Xray-linux-{arch}.zip"
            package = f"sing-box-1.14.13-linux-{arch}"
            if name == "sing-box":
                url = f"https://github.com/SagerNet/sing-box/releases/download/v1.14.13/{package}.tar.gz"
            subprocess.run(["curl", "-q", "--proto", "=https", "-fsSL", "--retry", "2",
                            "--max-time", "120", "-o", str(path), url], check=True)
            verify(path, bundle)
            exe = Path(tmp) / name
            if name == "sing-box":
                with tarfile.open(path) as archive:
                    exe.write_bytes(archive.extractfile(package + "/sing-box").read())
            else:
                with zipfile.ZipFile(path) as archive:
                    exe.write_bytes(archive.read("xray"))
            verify(exe, binary)
            exe.chmod(0o755)
            os.link(exe, target)
    verify(target, binary)
    if any(p.stat().st_uid != os.geteuid() or p.stat().st_mode & 0o022 for p in (root, target)):
        sys.exit("权限无效 / Unsafe runtime permissions")
    print("内核已校验 / Runtime verified", name, "OK")


if __name__ == "__main__":
    main()
