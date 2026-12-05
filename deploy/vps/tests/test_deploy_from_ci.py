"""Offline transport tests: synthetic key, mock SSH/SCP, isolated remote filesystem."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1]
COMMIT = "a" * 40
OLD_HOST = "129.121.171.118"
NEW_HOST = "129.121.186.160"
# Synthetic public host key: never use this fixture as a trusted production pin.
NEW_HOST_PIN = NEW_HOST + " ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEB fixture-only\n"

MOCK = r'''#!/usr/bin/env python3
import json, os, pathlib, shutil, subprocess, sys
name=pathlib.Path(sys.argv[0]).name
args=sys.argv[1:]
root=pathlib.Path(os.environ["TEST_ROOT"])
log=root/"events"
def record(value):
 with log.open("a") as f:f.write(value+"\n")
if name=="git":
 if args[0]=="rev-parse":print(os.environ["TEST_COMMIT"])
 elif args[0]=="archive":pathlib.Path(next(a.split("=",1)[1] for a in args if a.startswith("--output="))).write_bytes(b"synthetic archive")
 elif args[0]=="show":print(os.environ["TEST_PREPARE"])
 else:sys.exit(2)
elif name=="ssh-keygen":
 if args[0]=="-y":
  (root/"credential-validation").write_text("attempted")
  assert pathlib.Path(args[args.index("-f")+1]).read_text().strip()=="synthetic-not-a-real-key"
 else:sys.exit(subprocess.call([os.environ["TEST_KEYGEN"],*args]))
elif name in ("ssh","scp"):
 assert "StrictHostKeyChecking=yes" in args and "BatchMode=yes" in args
 hostfile=next(a.split("=",1)[1] for a in args if a.startswith("UserKnownHostsFile="))
 (root/"observed_known_hosts").write_text(pathlib.Path(hostfile).read_text())
 if name=="scp":
  stage=root/"remote/root/nexaflow-transfer/github.ABCDEF";stage.mkdir(parents=True,exist_ok=True)
  for value in args[:-1]:
   p=pathlib.Path(value)
   if p.is_file() and p.name in ("release.tar.gz","prepare-host.sh"):shutil.copyfile(p,stage/p.name)
 elif "bash" in args:
  script=sys.stdin.read().replace("/opt/nexaflow",str(root/"remote/opt/nexaflow"))
  script=script.replace("/etc/nexaflow",str(root/"remote/etc/nexaflow"))
  values=args[args.index("--")+1:]
  values[0]=str(root/"remote/root/nexaflow-transfer/github.ABCDEF")
  result=subprocess.run(["/bin/bash","-se","--",*values],input=script,text=True)
  sys.exit(result.returncode)
 elif "mktemp -d" in args[-1]:print("/root/nexaflow-transfer/github.ABCDEF")
 else:record("access-check")
elif name=="sha256sum":print("b"*64+"  "+args[0])
elif name=="mv":
 assert args[:2]==["-Tf","--"]
 assert "verified" in log.read_text().splitlines()
 record("marker-advance")
 os.replace(args[2],args[3])
else:sys.exit(2)
'''
PREPARE = r'''#!/usr/bin/env bash
set -euo pipefail
printf 'prepare\n' >> "$TEST_ROOT/events"
release="$TEST_ROOT/remote/opt/nexaflow/releases/$TEST_COMMIT"
mkdir -p "$release/deploy/vps"
cat > "$release/deploy/vps/deploy-release.sh" <<'DEPLOY'
set -euo pipefail
printf 'deploy-start\n' >> "$TEST_ROOT/events"
[[ ${TEST_DEPLOY_FAILURE:-0} == 0 ]] || exit 21
printf 'verified\n' >> "$TEST_ROOT/events"
DEPLOY
'''

class DeployTransport(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="nexa-ci-transport-")
        self.root = Path(self.temp.name)
        vps = self.root / "checkout/deploy/vps"
        vps.mkdir(parents=True)
        for name in ("deploy-from-ci.sh", "known_hosts.nexadly"):
            shutil.copyfile(SOURCE / name, vps / name)
        self.script = vps / "deploy-from-ci.sh"
        bins = self.root / "bin"
        bins.mkdir()
        for name in ("git", "ssh", "scp", "ssh-keygen", "sha256sum", "mv"):
            tool = bins / name
            tool.write_text(MOCK)
            tool.chmod(0o700)
        self.current = self.root / "remote/opt/nexaflow/current"
        self.current.parent.mkdir(parents=True)
        self.current.symlink_to("releases/previous")
        self.env = {**os.environ, "PATH": str(bins) + os.pathsep + os.environ["PATH"],
                    "TEST_ROOT": str(self.root), "TEST_COMMIT": COMMIT,
                    "TEST_PREPARE": PREPARE, "TEST_KEYGEN": shutil.which("ssh-keygen"),
                    "VPS_HOST": OLD_HOST, "VPS_SSH_PRIVATE_KEY": "synthetic-not-a-real-key", "RELEASE_COMMIT": COMMIT}
        for key in ("VPS_SSH_PORT", "VPS_SSH_KNOWN_HOSTS", "TEST_DEPLOY_FAILURE"):
            self.env.pop(key, None)

    def tearDown(self):
        self.temp.cleanup()

    def run_deploy(self, **overrides):
        env = dict(self.env)
        for key, value in overrides.items():
            if value is None:
                env.pop(key, None)
            else:
                env[key] = value
        return subprocess.run(["/bin/bash", str(self.script)], env=env,
                              capture_output=True, text=True)

    def test_explicit_old_host_uses_exact_public_pin_and_advances_after_verification(self):
        result = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "observed_known_hosts").read_bytes(),
                         (SOURCE / "known_hosts.nexadly").read_bytes())
        self.assertEqual(self.current.resolve(), (self.current.parent / "releases" / COMMIT).resolve())
        self.assertEqual((self.root / "events").read_text().splitlines(),
                         ["access-check", "prepare", "deploy-start", "verified", "marker-advance"])
        self.assertEqual(list(self.current.parent.glob(".current.*")), [])

    def test_missing_or_empty_host_fails_before_credentials_or_ssh(self):
        for host in (None, ""):
            with self.subTest(host=host):
                result = self.run_deploy(VPS_HOST=host)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Configure an explicit VPS_HOST", result.stderr)
                self.assertFalse((self.root / "credential-validation").exists())
                self.assertFalse((self.root / "events").exists())
                self.assertFalse((self.root / "observed_known_hosts").exists())
                self.assertEqual(os.readlink(self.current), "releases/previous")

    def test_new_host_requires_an_explicit_trusted_pin_before_credentials(self):
        result = self.run_deploy(VPS_HOST=NEW_HOST)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Configure trusted VPS_SSH_KNOWN_HOSTS", result.stderr)
        self.assertFalse((self.root / "credential-validation").exists())
        self.assertFalse((self.root / "events").exists())
        self.assertEqual(os.readlink(self.current), "releases/previous")

    def test_new_host_uses_only_its_explicit_pin(self):
        result = self.run_deploy(VPS_HOST=NEW_HOST, VPS_SSH_KNOWN_HOSTS=NEW_HOST_PIN)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "observed_known_hosts").read_text(), NEW_HOST_PIN + "\n")
        self.assertEqual((self.root / "events").read_text().splitlines()[-2:],
                         ["verified", "marker-advance"])

    def test_new_host_cannot_use_the_old_host_entry_as_a_fallback(self):
        result = self.run_deploy(VPS_HOST=NEW_HOST,
                                 VPS_SSH_KNOWN_HOSTS=(SOURCE / "known_hosts.nexadly").read_text())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("no entry for the configured VPS", result.stderr)
        self.assertFalse((self.root / "events").exists())
        self.assertEqual(os.readlink(self.current), "releases/previous")

    def test_explicit_secret_takes_precedence(self):
        trusted = (SOURCE / "known_hosts.nexadly").read_text().rstrip() + "\n# explicit trusted pin\n"
        result = self.run_deploy(VPS_SSH_KNOWN_HOSTS=trusted)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "observed_known_hosts").read_text(), trusted + "\n")

    def test_custom_hosts_and_ports_fail_closed_without_explicit_pin(self):
        for values in ({"VPS_HOST": "other.example.test"}, {"VPS_SSH_PORT": "2222"},
                       {"VPS_HOST": "129.121.171.119"}, {"VPS_SSH_PORT": "022"}):
            with self.subTest(values=values):
                result = self.run_deploy(**values)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Configure trusted VPS_SSH_KNOWN_HOSTS", result.stderr)
                self.assertFalse((self.root / "events").exists())
                self.assertEqual(os.readlink(self.current), "releases/previous")

    def test_custom_host_and_port_work_only_with_their_explicit_trusted_pin(self):
        trusted = (SOURCE / "known_hosts.nexadly").read_text().replace("129.121.171.118", "[other.example.test]:2222")
        result = self.run_deploy(VPS_HOST="other.example.test", VPS_SSH_PORT="2222", VPS_SSH_KNOWN_HOSTS=trusted)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "observed_known_hosts").read_text(), trusted + "\n")

    def test_explicit_wrong_host_pin_is_not_replaced_by_fallback(self):
        trusted = (SOURCE / "known_hosts.nexadly").read_text().replace("129.121.171.118", "other.example.test")
        result = self.run_deploy(VPS_SSH_KNOWN_HOSTS=trusted)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("no entry for the configured VPS", result.stderr)
        self.assertFalse((self.root / "events").exists())

    def test_failed_official_deployment_preserves_previous_current_marker(self):
        result = self.run_deploy(TEST_DEPLOY_FAILURE="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(os.readlink(self.current), "releases/previous")
        self.assertEqual((self.root / "events").read_text().splitlines(),
                         ["access-check", "prepare", "deploy-start"])
        self.assertEqual(list(self.current.parent.glob(".current.*")), [])

    def test_explicit_old_host_with_missing_fallback_pin_fails_closed(self):
        (self.script.parent / "known_hosts.nexadly").unlink()
        result = self.run_deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("verified Nexadly public host pin is missing", result.stderr)

if __name__ == "__main__":
    unittest.main()
