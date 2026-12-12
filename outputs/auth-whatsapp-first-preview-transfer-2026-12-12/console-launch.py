"""Launch only the reviewed installer after its fresh complete preflight."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

APPROVED = 'cfa6a270bc068efb57aee65c8f19c6a5b29895cde332bc27bda9f0abe786e8e1'
PIN = 'SHA256:ex98yadF+Tv5eAoO3albIlooKO8U1+yL/aIoKMwyli0'
TARGET = Path('/root/nexaflow-migration/deploy-auth-whatsapp-first-preview-20261212.py')
LOG = Path('/root/nexaflow-migration/auth-preview-console-launch-20261212.log')

def check_host():
    if os.geteuid() != 0:
        raise RuntimeError('Use the existing root console')
    key = subprocess.run(['ssh-keygen', '-lf', '/etc/ssh/ssh_host_ed25519_key.pub'], capture_output=True, text=True, timeout=10, check=True).stdout
    if PIN not in key.split():
        raise RuntimeError('Pinned server identity differs; nothing launched')

def launch(target=TARGET, log=LOG):
    check_host()
    if target.is_symlink() or hashlib.sha256(target.read_bytes()).hexdigest() != APPROVED:
        raise RuntimeError('Approved installer bytes differ')
    preflight = subprocess.run([sys.executable, str(target), '--preflight'], capture_output=True, text=True, timeout=300, check=True)
    result = json.loads(preflight.stdout.splitlines()[-1])
    print(json.dumps(result), flush=True)
    if result.get('status') == 'already_deployed_and_verified':
        return
    if not (result.get('status') == 'read_only_preflight_passed' and result.get('rootReview') == 'approved' and result.get('apiWorkerCaddyApksPreserved') is True):
        raise RuntimeError('Fresh approved preflight required; nothing launched')
    fd = os.open(log, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as stream:
        process = subprocess.Popen([sys.executable, str(target)], stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT, start_new_session=True, close_fds=True)
    print(json.dumps({'status': 'approved_web_installer_started', 'pid': process.pid, 'detachedFromConsole': True}), flush=True)
    while process.poll() is None:
        time.sleep(3)
    print(log.read_text()[-24000:], flush=True)
    if process.returncode:
        raise RuntimeError('Installer failed; inspect its existing log/result before retry')

if __name__ == '__main__':
    launch()
