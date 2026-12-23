"""Prepare the verified source overlay and immutable image tags without starting services."""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

base = Path('/opt/nexaflow/releases/8ec5cad5e24fc47a06aed6068b0c4a1b8af213ef')
work = Path.cwd()
overlay = Path(__file__).resolve().parents[1]
commit = sys.argv[1]
if not re.fullmatch('[0-9a-f]{40}', commit) or Path('/opt/nexaflow/current').resolve() != base:
    sys.exit("Check deployment baseline")
target = base.parent / commit
def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest() if file.is_file() else None
manifest = json.loads((overlay/'tour-files.json').read_text())
errors = []
for path, (before, after) in manifest.items():
    if not path.startswith(('apps/web/', 'apps/api/', 'packages/')) or '..' in Path(path).parts:
        sys.exit("Unsafe overlay path")
    if digest(base/path) != before or digest(overlay/path) != after:
        errors.append(path)
if errors:
    sys.exit('Mismatches: ' + '\n'.join(errors))
print('Verified', len(manifest), 'files')
shutil.copytree(base, target, symlinks=True)
for path in manifest:
    (target/path).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(overlay/path, target/path)
config = json.loads((work.parent/'nx-8ec5cad5/run.json').read_text())
for service in ('api','web'):
    config['services'][service]['image'] = f'nexaflow-{service}:nx{commit[:8]}'
config['services']['worker'] = {'image':config['services']['api']['image'],'pull_policy':'never'}
(work/'run.json').write_text(json.dumps(config))
(work/'release').write_text(str(target))
