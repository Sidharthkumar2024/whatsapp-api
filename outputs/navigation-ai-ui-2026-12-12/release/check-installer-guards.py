#!/usr/bin/env python3
"""Actual-function checks with disposable dummy source/env and mocked Docker.

No SSH, Docker, build, provider request or production filesystem is used.
"""
import copy
import gzip
import hashlib
import json
import os
from pathlib import Path
import tempfile
import types
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUTPUTS = HERE.parents[1]
REVIEWED = HERE
FROZEN = json.loads(gzip.decompress((HERE / 'payload.json.gz').read_bytes()))
SOURCE_PROOF = json.loads((REVIEWED / 'runtime-source-manifest.json').read_bytes())['files']
RUNTIME_NAMES = list(SOURCE_PROOF)
TEMPLATE = (HERE / 'installer.pyfrag').read_text()
sha = lambda value: hashlib.sha256(value).hexdigest()
canonical = lambda value: json.dumps(value, sort_keys=True, separators=(',', ':')).encode()
IMAGES = {key: 'sha256:' + value * 64 for key, value in [('api', 'a'), ('web', 'b'), ('worker', 'a'), ('caddy', 'd'), ('built', 'e')]}


def write(path, raw, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    path.chmod(mode)


class Fixture:
    def __init__(self, folder):
        self.root = Path(folder).resolve()
        self.calls, self.up_count, self.build_count = [], 0, 0
        self.fail_build, self.fail_up, self.bad_compiled, self.bad_homepage = False, False, False, False
        self.after_build, self.worker_count = None, 1
        self.p = copy.deepcopy(FROZEN)
        # Fixture-only payload is reconstructed from frozen source/proof, not a
        # production candidate approval. Final post028 baseline is separate.
        self.p['files'] = [{'path': name, 'before': SOURCE_PROOF[name]['beforeSha256'], 'after': SOURCE_PROOF[name]['afterSha256'], 'content': (REVIEWED / 'after' / name).read_text()} for name in RUNTIME_NAMES]
        self.p['reviewedPatchSha256'] = sha((REVIEWED / 'source-only.patch').read_bytes())
        self.p['sourceProofSha256'] = sha((REVIEWED / 'runtime-source-manifest.json').read_bytes())
        self.p['compiledProofSource'] = (HERE / 'compiled-web-proof.cjs').read_text()
        self.p['compiledProofSha256'] = sha(self.p['compiledProofSource'].encode())
        self.p['selectedSourceSha256'] = sha(canonical({row['path']: row['after'] for row in self.p['files']}))
        self.p['rootReview'] = 'approved'
        hashes = {row['path']: (row['before'], row['after']) for row in self.p['files']}
        self.m = types.ModuleType('guarded_meta_web')
        self.m.__dict__['P'] = self.p
        body = TEMPLATE.replace('__SOURCE_HASHES__', repr(hashes)).replace('__PATCH_SHA__', self.p['reviewedPatchSha256'])
        for old, value in [('__EXPECTED_MANIFEST_SHA__', FROZEN['baseline']['sourceManifestSha256']), ('__EXPECTED_WEB_IMAGE__', FROZEN['baseline']['containers']['web']['image']), ('__EXPECTED_API_IMAGE__', FROZEN['baseline']['containers']['api']['image']), ('__EXPECTED_API_RECEIPT_SHA__', FROZEN['baseline']['apiPredecessor']['receiptSha256']), ('__EXPECTED_WEB_RECEIPT_SHA__', FROZEN['baseline']['webPredecessor']['receiptSha256'])]:
            body = body.replace(old, value)
        body = body.replace('__EXPECTED_RUNTIME_COUNT__', str(len(RUNTIME_NAMES)))
        exec(compile(body, '<reviewed installer template>', 'exec'), self.m.__dict__)
        m = self.m
        assert m.NEW_SOURCE_OWNER == (0, 0)
        m.NEW_SOURCE_OWNER = (os.getuid(), os.getgid())  # Simulate root-owned source in an unprivileged disposable fixture.
        m.R = self.root / 'releases' / self.p['base']
        m.R.mkdir(parents=True)
        m.CURRENT = self.root / 'current'
        m.CURRENT.symlink_to(m.R)
        m.E, m.D, m.LOCK = self.root / 'production.env', self.root / 'rollback', self.root / 'install.lock'
        write(m.E, b'DUMMY_SECRET=not-a-real-credential\nPUBLIC_API=https://example.test\n' + ''.join(key + '=false\n' for key in m.FLAGS).encode())
        self.original_env = m.E.read_bytes()
        self.original_env_inode = m.E.stat().st_ino
        for row in self.p['files']:
            if row['before'] is not None:
                raw = (REVIEWED / 'before' / row['path']).read_bytes()
                assert sha(raw) == row['before']
                write(m.R / row['path'], raw)
        self.protected = 'apps/web/src/lib/protected-previous-session-fix.ts'
        write(m.R / self.protected, b'previous-session-security-fix')
        self.containers = {}
        for index, service in enumerate(['api', 'web', 'worker', 'caddy']):
            self.containers[service] = {'Id': str(index + 1) * 64, 'Image': IMAGES[service], 'State': {'StartedAt': 'original', 'Status': 'running', 'Running': True, 'Health': {'Status': 'healthy'}}, 'Config': {'Env': ['KEEP=original'] + ([key + '=false' for key in m.FLAGS] if service == 'web' else []), 'Entrypoint': ['node'], 'Cmd': ['server.js'], 'User': 'nextjs', 'WorkingDir': '/app', 'Healthcheck': {}, 'ExposedPorts': {}, 'Labels': {}}, 'HostConfig': {'NetworkMode': 'nexaflow_internal', 'Binds': [], 'PortBindings': {}}, 'Mounts': []}
        self.original_containers = copy.deepcopy(self.containers)
        self.tags = {'nexaflow-api:local': IMAGES['api'], 'nexaflow-web:local': IMAGES['web']}
        self.image_labels = {}
        m.inspect = self.inspect
        m.image_id = lambda tag: self.tags.get(tag, tag if tag in self.image_labels else None)
        self.actual_run = m.run
        m.run = self.run
        files = {row['path']: {'sha256': row['before'], 'bytes': (m.R / row['path']).stat().st_size} for row in self.p['files'] if row['before'] is not None}
        files[self.protected] = {'sha256': sha(b'previous-session-security-fix'), 'bytes': 29}
        self.wa_files = {}
        wa = copy.deepcopy(FROZEN['baseline']['whatsappSignupPredecessor'])
        for name, expected in wa['files'].items():
            raw = (OUTPUTS / 'whatsapp-signup-restore-2026-12-12' / 'after' / name).read_bytes()
            assert sha(raw) == expected
            write(m.R / name, raw)
            files[name] = {'sha256': expected, 'bytes': len(raw)}
            self.wa_files[name] = raw
        self.manifest = {'files': files, 'previousVerifiedPatch': {'payload': 'keep-exactly'}, 'inboxTemplateBotStatusPatch': {'payloadSha256': 'fixture-api', 'apiSourceSha256': 'fixture-api-source', 'buildContextSha256': 'fixture-context', 'files': {}}, 'androidPreview027Publication': {'version': '0.2.7', 'retained': True}, 'androidPreview028Publication': {'version': '0.2.8', 'retained': True}, 'metaPublicAvailabilityPatch': {'payloadSha256': '45e3cfd58cc24636beb74e785a9672742971fbe45904ba383a9782e7c57d208c', 'keep': True}}
        badge = copy.deepcopy(FROZEN['baseline']['templatesApprovedContrastPredecessor'])
        self.badge_files = {}
        for name, expected in badge['files'].items():
            raw = (OUTPUTS / 'templates-approved-dark-contrast-2026-12-12' / 'after' / name).read_bytes()
            assert sha(raw) == expected
            write(m.R / name, raw); files[name] = {'sha256': expected, 'bytes': len(raw)}; self.badge_files[name] = raw
        self.manifest['templatesApprovedContrastPatch'] = badge
        self.manifest['whatsappSignupRestorePatch'] = wa
        customer = copy.deepcopy(FROZEN['baseline']['customerToolPresentationPredecessor'])
        self.customer_files = {}
        for name, expected in customer['files'].items():
            raw = (OUTPUTS / 'customer-tool-presentation-runtime-2026-12-12' / 'after' / name).read_bytes()
            assert sha(raw) == expected
            write(m.R / name, raw); files[name] = {'sha256': expected, 'bytes': len(raw)}; self.customer_files[name] = raw
        self.manifest['customerToolPresentationPatch'] = customer
        auth = copy.deepcopy(FROZEN['baseline']['authWhatsappFirstPreviewPredecessor'])
        self.auth_files = {}
        for name, expected in auth['files'].items():
            raw = (OUTPUTS / 'auth-whatsapp-first-preview-2026-12-12' / 'after' / name).read_bytes()
            assert sha(raw) == expected
            write(m.R / name, raw); files[name] = {'sha256': expected, 'bytes': len(raw)}; self.auth_files[name] = raw
        self.manifest['authWhatsappFirstPreviewPatch'] = auth
        self.old_manifest = json.dumps(self.manifest, indent=2).encode()
        m.M = m.R / '.nexaflow-reviewed-source.json'
        write(m.M, self.old_manifest)
        self.receipt = self.root / 'prior-receipt.json'
        write(self.receipt, b'{"status":"deployed","dummy":true}')
        self.apk = self.root / 'old-preview.apk'
        write(self.apk, b'DUMMY-APK-BYTES')
        baseline = {'manifestFiles': {name: row['sha256'] for name, row in files.items()}, 'sourceManifestSha256': sha(self.old_manifest), 'manifestMetadataSha256': sha(canonical({key: value for key, value in self.manifest.items() if key != 'files'})), 'manifestState': m.file_state(m.M), 'selectedSources': {row['path']: m.file_state(m.R / row['path'], True) for row in self.p['files']}, 'containers': {service: m.identity(service) for service in self.containers}, 'webContractWithoutRolloutFlags': m.web_contract(self.containers['web']), 'webOriginalFlags': m.public_runtime_flags(self.containers['web']), 'localTags': dict(self.tags), 'receipts': {str(self.receipt): {'sha256': sha(self.receipt.read_bytes())}}, 'activeCaddyConfigSha256': sha(canonical({'stable': True})), 'apks': {str(self.apk): {'sha256': sha(self.apk.read_bytes()), 'bytes': self.apk.stat().st_size}}, 'environment': m.file_state(m.E)}
        self.apk028 = self.root / 'Nexa-Flow-Preview-0.2.8.apk'
        self.apk027 = self.root / 'Nexa-Flow-Preview-0.2.7.apk'
        self.publication028 = self.root / 'publication028.json'
        write(self.apk028, b'SIMULATED-028-APK')
        write(self.apk027, b'SIMULATED-027-APK')
        write(self.publication028, b'{"status":"published","dummy":true}')
        assert m.APK028_SHA == 'bc601d6d378f86cff771f3242b14ea62592dd50ac6efe7047bbbf2ba31a16627'
        assert m.APK028_BYTES == 104391264
        assert m.APK028_RECEIPT_SHA == '8807c2b00c1820d4bf19e4b6748243c2f52d4edfee5169c9daca2822cd93ac2c'
        # Only the disposable module fixture substitutes tiny APK/receipt bytes.
        m.APK028_SHA, m.APK028_BYTES = sha(self.apk028.read_bytes()), self.apk028.stat().st_size
        m.APK028_RECEIPT_SHA = sha(self.publication028.read_bytes())
        baseline['receipts'][str(self.publication028)] = {'sha256': m.APK028_RECEIPT_SHA, 'status': 'published'}
        for path in [self.apk027, self.apk028]: baseline['apks'][str(path)] = {'sha256': sha(path.read_bytes()), 'bytes': path.stat().st_size}
        baseline['androidPreview028Predecessor'] = {'receiptPath': str(self.publication028), 'receiptSha256': m.APK028_RECEIPT_SHA, 'freshFullPublicSha256': m.APK028_SHA, 'freshPublicBytes': m.APK028_BYTES, 'freshRangeStatus': 206}
        assert m.EXPECTED_MANIFEST_SHA == FROZEN['baseline']['sourceManifestSha256']
        assert m.EXPECTED_WEB_IMAGE == FROZEN['baseline']['containers']['web']['image']
        assert m.EXPECTED_API_IMAGE == 'sha256:e461afd53742a1fa08306d12aa2f850226ac26df057d543af48565ea89651dbe'
        m.EXPECTED_MANIFEST_SHA, m.EXPECTED_WEB_IMAGE, m.EXPECTED_API_IMAGE = sha(self.old_manifest), IMAGES['web'], IMAGES['api']
        for key in ['apiPredecessor', 'webPredecessor']:
            path = self.root / (key + '.json'); raw = canonical({'status': 'deployed', 'fixture': key}); write(path, raw)
            baseline['receipts'][str(path)] = {'sha256': sha(raw), 'status': 'deployed'}
            baseline[key] = {'receiptPath': str(path), 'receiptSha256': sha(raw), 'payloadSha256': 'fixture-api', 'apiSourceSha256': 'fixture-api-source', 'buildContextSha256': 'fixture-context', 'runtimeAfter': {}}
        m.EXPECTED_API_RECEIPT_SHA = baseline['apiPredecessor']['receiptSha256']; m.EXPECTED_WEB_RECEIPT_SHA = baseline['webPredecessor']['receiptSha256']
        projected, untouched = m.environment_projection(self.original_env)
        baseline.update(environmentAfterFlagsSha256=sha(projected), environmentWithoutFlagsSha256=untouched, buildInputs=m.inventory())
        baseline['whatsappSignupPredecessor'] = wa
        baseline['templatesApprovedContrastPredecessor'] = badge
        baseline['customerToolPresentationPredecessor'] = customer
        baseline['authWhatsappFirstPreviewPredecessor'] = auth
        baseline['newSourceParents'] = {}
        for name in FROZEN['baseline']['newSourceParents']:
            directory = m.R / name; directory.mkdir(parents=True, exist_ok=True)
            state = directory.stat(); baseline['newSourceParents'][name] = {'mode': state.st_mode & 0o777, 'uid': state.st_uid, 'gid': state.st_gid}
        self.p['baseline'] = baseline
        self.rehash()

    def rehash(self):
        m = self.m
        desired = {**self.p['baseline']['manifestFiles'], **m.expected_inventory('after'), **{row['path']: row['after'] for row in self.p['files']}}
        self.p['buildContextSha256'] = sha(canonical(desired))
        self.p['payloadSha256'] = sha(canonical({key: value for key, value in self.p.items() if key != 'payloadSha256'}))

    def inspect(self, service, missing=False):
        result = self.containers.get(service)
        if result is None and not missing:
            raise RuntimeError('Required dummy container absent')
        return result

    def run(self, args, timeout=120):
        self.calls.append(args)
        m = self.m
        if args == ['hostname', '-I']:
            return '129.121.186.160'
        if args[:2] == ['docker', 'ps']:
            return '\n'.join(['nexaflow-worker-1'] * self.worker_count)
        if args[:3] == ['docker', 'image', 'inspect']:
            assert args[3] in self.image_labels
            return json.dumps(self.image_labels[args[3]])
        if args[:3] == ['docker', 'exec', 'nexaflow-caddy-1']:
            return json.dumps({'stable': True})
        if args[:3] == ['docker', 'exec', 'nexaflow-web-1']:
            if args[3] == 'node':
                return json.dumps({'status': 'running_feature_catalog_verified', 'compiledAuthPreview': True, 'authPreviewLegacyPromotionsAbsent': True, 'authPreviewMarkupVerified': not getattr(self, 'bad_running_auth', False) or self.up_count != 1, 'authPreviewTemplateIconVerified': True, 'whatsappSignupPreparedDespiteLegacyFalseFlag': True, 'compiledExtraNumberSynchronousPopup': True, 'compiledApprovedTemplateContrast': True, 'compiledCustomerToolPolicy': True, 'compiledCustomerToolPublicRead': True, 'compiledCustomerToolDefaultHidden': True, 'featureCatalogVerified': not getattr(self, 'bad_running_catalog', False) or self.up_count != 1, 'mobilePreviewDownloadVerified': not getattr(self, 'bad_running_mobile', False) or self.up_count != 1})
            return '<main>WhatsApp campaigns Instagram</main>' if self.bad_homepage and self.up_count == 1 else '<main>WhatsApp campaigns <div aria-label="WhatsApp website chat"></div></main><footer>Instagram trademark</footer>'
        if args[:2] == ['docker', 'run']:
            assert '--network' in args and args[args.index('--network') + 1] == 'none'
            assert '--read-only' in args and '--cap-drop' in args and '--security-opt' in args
            for key in m.FLAGS:
                assert key + '=false' in args
            return json.dumps({'status': 'compiled_web_and_homepage_verified', 'compiledAuthPreview': not getattr(self, 'bad_auth_compiled', False), 'authPreviewLegacyPromotionsAbsent': True, 'authPreviewMarkupVerified': True, 'authPreviewTemplateIconVerified': True, 'compiledAvailability': not self.bad_compiled, 'compiledCustomerToolPolicy': not getattr(self, 'bad_customer_policy', False), 'compiledCustomerToolPublicRead': True, 'compiledCustomerToolDefaultHidden': True, 'compiledCustomerToolEditorPresent': True, 'compiledCustomerToolScopedCss': True, 'controlledCustomerToolCmsWrites': False, 'compiledApprovedTemplateContrast': not getattr(self, 'bad_compiled_contrast', False), 'compiledApprovedTemplateLightColor': True, 'compiledApprovedTemplateDarkColor': True, 'homepageWhatsAppFirst': True, 'publicWorkflowsPaused': 2, 'whatsappSignupPreparedDespiteLegacyFalseFlag': not getattr(self, 'bad_compiled_signup', False), 'compiledExtraNumberSynchronousPopup': not getattr(self, 'bad_compiled_popup', False), 'compiledCancelDoesNotSave': True, 'compiledTemplatePickerOptIn': not getattr(self, 'bad_compiled_picker', False), 'featureCatalogVerified': True, 'mobilePreviewDownloadVerified': not getattr(self, 'bad_compiled_mobile', False)})
        assert args[:2] == ['docker', 'compose'], args
        assert args[-1] == 'web' and not any(value in args for value in ['api', 'worker', 'caddy'])
        override = Path(args[max(index for index, value in enumerate(args) if value == '-f') + 1])
        data = json.loads(override.read_bytes())
        assert set(data['services']) == {'web'}
        web = data['services']['web']
        if 'build' in args:
            self.build_count += 1
            assert web['build']['args'] == m.FLAGS and web['environment'] == m.FLAGS
            assert all(key + '=false\n' in m.E.read_text() for key in m.FLAGS)
            if self.fail_build:
                raise RuntimeError('Dummy build failure')
            self.tags[web['image']] = IMAGES['built']
            self.image_labels[IMAGES['built']] = web['build']['labels']
            if self.after_build:
                self.after_build()
            return ''
        assert 'up' in args and '--no-deps' in args and '--no-build' in args and '--pull' in args
        self.up_count += 1
        image = self.tags.get(web['image'], web['image'])
        assert image in [IMAGES['built'], IMAGES['web']]
        failure = getattr(self, 'old_image_failed_up_state', None)
        if failure and self.up_count == 1:
            original = copy.deepcopy(self.original_containers['web'])
            if failure == 'stopped': original['State'].update(Status='exited', Running=False)
            else: original['State']['Health']['Status'] = 'unhealthy'
            self.containers['web'] = original
            raise RuntimeError('Dummy old-image cutover failure')
        updated = copy.deepcopy(self.original_containers['web'])
        updated['Id'] = ('e' if image == IMAGES['built'] else 'f') * 64
        updated['Image'] = image
        updated['State']['StartedAt'] = 'new-dummy'
        if image == IMAGES['built']:
            assert web['environment'] == m.FLAGS
            updated['Config']['Env'] = [entry for entry in updated['Config']['Env'] if entry.partition('=')[0] not in m.FLAGS] + [key + '=false' for key in m.FLAGS]
        self.containers['web'] = updated
        if self.fail_up and self.up_count == 1:
            raise RuntimeError('Dummy partial web recreation failure')
        return ''

    def install(self, mode='--install'):
        with patch.object(self.m.os, 'geteuid', return_value=0):
            return self.m.install(mode)

    def preserved(self):
        for service in ['api', 'worker', 'caddy']:
            assert self.containers[service] == self.original_containers[service]
        assert self.apk.read_bytes() == b'DUMMY-APK-BYTES'
        assert self.apk027.read_bytes() == b'SIMULATED-027-APK'
        assert self.apk028.read_bytes() == b'SIMULATED-028-APK'
        assert self.publication028.read_bytes() == b'{"status":"published","dummy":true}'
        assert self.tags['nexaflow-web:local'] == IMAGES['web']
        assert self.tags['nexaflow-api:local'] == IMAGES['api']
        assert self.receipt.read_bytes() == b'{"status":"deployed","dummy":true}'
        assert all((self.m.R / name).read_bytes() == raw for name,raw in self.customer_files.items() if name not in self.m.SOURCE_HASHES)
        assert all((self.m.R / name).read_bytes() == raw for name,raw in self.auth_files.items())

    def restored(self):
        self.preserved()
        assert self.m.E.read_bytes() == self.original_env
        assert self.m.M.read_bytes() == self.old_manifest
        self.m.selected('before')
        assert self.containers['web']['Image'] == IMAGES['web']


def reject(action, marker):
    try:
        action()
    except RuntimeError as error:
        assert marker in str(error), (marker, str(error))
    else:
        raise AssertionError('Expected rejection: ' + marker)


count = 0
def case(name, action):
    global count
    with tempfile.TemporaryDirectory(prefix='meta-public-guards-') as folder:
        action(Fixture(folder))
    count += 1
    print('PASS ' + name)


def success(f):
    result = f.install()
    assert result['status'] == 'deployed' and f.build_count == f.up_count == 1
    f.preserved()
    new = [row for row in f.p['files'] if row['before'] is None]
    assert len(new) == 0
    assert f.m.E.stat().st_ino == f.original_env_inode
    assert all((f.m.R / name).read_bytes() == raw for name, raw in f.wa_files.items())
    assert all((f.m.R / name).read_bytes() == raw for name, raw in f.badge_files.items())
    assert all((f.m.R / row['path']).stat().st_mode & 0o777 == 0o644 for row in new)
    before = f.p['baseline']['selectedSources'][f.p['files'][0]['path']]
    state = f.m.file_state(f.m.R / f.p['files'][0]['path'])
    assert all(state[key] == before[key] for key in ['mode', 'uid', 'gid'])
    f.m.context('after', f.m.manifest_after(f.old_manifest))
    assert f.m.environment_projection(f.m.E.read_bytes())[1] == f.p['baseline']['environmentWithoutFlagsSha256']
    manifest = json.loads(f.m.M.read_bytes())
    assert manifest['previousVerifiedPatch'] == f.manifest['previousVerifiedPatch']
    assert manifest['androidPreview027Publication'] == f.manifest['androidPreview027Publication']
    assert f.install()['status'] == 'already_deployed_and_verified' and f.build_count == f.up_count == 1
    assert f.install('--rollback')['status'] == 'rolled_back'
    f.restored()
    assert f.m.E.stat().st_ino == f.original_env_inode
    assert json.loads(f.m.M.read_bytes())['androidPreview028Publication'] == f.manifest['androidPreview028Publication']
    assert f.install('--rollback')['status'] == 'already_rolled_back'
    assert f.build_count == 1 and f.up_count == 2
case('web-only success;exact flags;metadata/preserved services;completion and rollback idempotence', success)


def deterministic_environment(f):
    m = f.m
    real_run = types.ModuleType('real_environment_runner')
    real_run.__dict__['P'] = f.p
    exec(compile(TEMPLATE.replace('__SOURCE_HASHES__', repr({row['path']: (row['before'], row['after']) for row in f.p['files']})), '<actual environment functions>', 'exec'), real_run.__dict__)
    real_run.R, real_run.E = m.R, m.E
    observed = []
    def subprocess_spy(args, **kwargs):
        observed.append((args, kwargs))
        assert kwargs['env'] == {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'LANG': 'C.UTF-8'}
        assert 'DOMAIN_API' not in kwargs['env'] and 'DOCKER_HOST' not in kwargs['env'] and 'COMPOSE_FILE' not in kwargs['env']
        if args[:2] == ['docker', 'compose']:
            assert args[args.index('--env-file') + 1] == str(m.E)
            assert m.E.read_bytes() == f.original_env
        return types.SimpleNamespace(returncode=0, stdout=b'[]' if args[:2] == ['docker', 'inspect'] else b'')
    with patch.dict(os.environ, {'DOMAIN_API': 'attacker.invalid', 'DOCKER_HOST': 'tcp://foreign.invalid:2375', 'COMPOSE_FILE': '/foreign/compose.yml', 'NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED': 'true'}), patch.object(real_run.subprocess, 'run', side_effect=subprocess_spy):
        real_run.compose(f.root / 'build.json', 'build', 'web')
        real_run.compose(f.root / 'run.json', 'up', '-d', '--no-deps', '--no-build', '--pull', 'never', 'web')
        real_run.compose(f.root / 'rollback.json', 'up', '-d', '--no-deps', '--no-build', '--pull', 'never', 'web')
        real_run.image_id('original-image')
        # inspect() also receives the deterministic environment; [] intentionally
        # causes its JSON object lookup to fail after the subprocess assertions.
        try: real_run.inspect('web')
        except IndexError: pass
    assert len(observed) == 5
case('ambient Compose and Docker overrides excluded from actual build,cutover,androllback commands', deterministic_environment)


def ambient_failure_rollback(f):
    f.fail_up = True
    observed = []
    def subprocess_spy(args, **kwargs):
        assert kwargs['env'] == f.m.execution_env()
        assert 'DOMAIN_API' not in kwargs['env'] and 'DOCKER_HOST' not in kwargs['env']
        result = f.run(args, kwargs.get('timeout', 120))
        if args[:2] == ['docker', 'compose']: observed.append(args)
        return types.SimpleNamespace(returncode=0, stdout=result.encode())
    f.m.run = f.actual_run
    with patch.dict(os.environ, {'DOMAIN_API': 'attacker.invalid', 'DOCKER_HOST': 'tcp://foreign.invalid:2375', 'COMPOSE_FILE': '/foreign.yml'}), patch.object(f.m.subprocess, 'run', side_effect=subprocess_spy):
        reject(f.install, 'Dummy partial web recreation failure')
    f.restored()
    # The first cutover fails inside its mock subprocess; the actual restore()
    # must issue a second pinned web up using exactly the same sanitized env.
    assert f.build_count == 1 and f.up_count == 2
    assert len(observed) == 2 and 'build' in observed[0] and 'up' in observed[1]
case('actual failed cutover restores pinned web with sanitized Compose environment under ambient attack', ambient_failure_rollback)


def partial_source_write(f):
    target = f.m.M
    original_write = f.m.write
    failed = False
    def write_once(path, raw, *args, **kwargs):
        nonlocal failed
        if path == target and raw != f.old_manifest and not failed:
            failed = True
            raise RuntimeError('Dummy manifest write failure after catalog source')
        return original_write(path, raw, *args, **kwargs)
    f.m.write = write_once
    reject(f.install, 'Dummy manifest write failure after catalog source')
    assert failed and not f.build_count and not f.up_count
    f.restored()
case('manifest write failure after single catalog mutation restores exact source without environment rewrite', partial_source_write)



for kind in ['image', 'flags', 'contract', 'stopped', 'unhealthy']:
    def rolled_back_drift(f, kind=kind):
        f.install()
        f.install('--rollback')
        before_calls = len(f.calls)
        before_up = f.up_count
        web = f.containers['web']
        if kind == 'image': web['Image'] = IMAGES['built']
        if kind == 'flags': web['Config']['Env'] = [entry.replace('=false', '=true') if entry.partition('=')[0] == next(iter(f.m.FLAGS)) else entry for entry in web['Config']['Env']]
        if kind == 'contract': web['Config']['Env'].append('FOREIGN_RUNTIME=1')
        if kind == 'stopped': web['State'].update(Running=False, Status='exited')
        if kind == 'unhealthy': web['State']['Health']['Status'] = 'unhealthy'
        reject(lambda: f.install('--rollback'), 'Restored web')
        assert f.up_count == before_up
        assert not any(call[:2] == ['docker', 'compose'] for call in f.calls[before_calls:])
    case('rollback idempotence rejects foreign ' + kind + ' without mutation', rolled_back_drift)



def preflight(f):
    f.p['rootReview'] = 'pending'
    f.rehash()
    assert f.install('--preflight')['status'] == 'read_only_preflight_passed'
    assert not f.m.D.exists() and not f.m.LOCK.exists() and not f.build_count and not f.up_count
    f.restored()
    reject(f.install, 'Candidate only')
    assert not f.m.D.exists() and not f.m.LOCK.exists()
case('pending root review permits only truly read-only preflight', preflight)

for kind in ['http-sha', 'http-size', 'receipt', 'protected-apk']:
    def predecessor_drift(f, kind=kind):
        predecessor = f.p['baseline']['androidPreview028Predecessor']
        if kind == 'http-sha': predecessor['freshFullPublicSha256'] = '0' * 64
        if kind == 'http-size': predecessor['freshPublicBytes'] += 1
        if kind == 'receipt': f.p['baseline']['receipts'][str(f.publication028)]['sha256'] = '0' * 64
        if kind == 'protected-apk': del f.p['baseline']['apks'][str(f.apk028)]
        f.rehash()
        reject(lambda: f.install('--preflight'), 'Published028')
        assert not f.m.D.exists() and not f.build_count and not f.up_count
    case('028 prerequisite rejects wrong ' + kind + ' without mutation', predecessor_drift)



for kind in ['selected', 'dependency', 'environment', 'receipt', 'apk', 'worker', 'caddy', 'tag', 'inventory', 'metadata', 'manifest']:
    def drift(f, kind=kind):
        m = f.m
        if kind == 'selected': write(m.R / f.p['files'][0]['path'], b'foreign source')
        if kind == 'dependency': write(m.R / f.protected, b'foreign protection')
        if kind == 'environment': write(m.E, f.original_env + b'FOREIGN=1\n')
        if kind == 'receipt': write(f.receipt, b'{"foreign":true}')
        if kind == 'apk': write(f.apk, b'foreign APK')
        if kind in ['worker', 'caddy']: f.containers[kind]['Id'] = '9' * 64
        if kind == 'tag': f.tags['nexaflow-web:local'] = IMAGES['built']
        if kind == 'inventory': write(m.R / 'apps/web/foreign-source.ts', b'foreign build source')
        if kind == 'metadata': (m.R / f.p['files'][0]['path']).chmod(0o644)
        if kind == 'manifest': write(m.M, b'{"foreign":true}')
        try: f.install('--preflight')
        except RuntimeError: pass
        else: raise AssertionError('Foreign preflight state accepted')
        assert not m.D.exists() and not f.build_count and not f.up_count
    case('preflight rejects ' + kind + ' drift without mutation', drift)


def failed_build(f):
    f.fail_build = True
    reject(f.install, 'Dummy build failure')
    assert f.up_count == 0
    f.restored()
case('failed build restores sources,manifest,and byte-identical environment without live restart', failed_build)


def failed_compiled(f):
    f.bad_compiled = True
    reject(f.install, 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    assert f.up_count == 0
    f.restored()
case('missing actual compiled false-flag proof blocks cutover and rolls back', failed_compiled)


def failed_compiled_signup(f):
    f.bad_compiled_signup = True
    reject(f.install, 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    f.restored(); assert f.up_count == 0
case('compiled hook must prepare despite retained false WA flag before cutover', failed_compiled_signup)

def failed_compiled_popup(f):
    f.bad_compiled_popup = True
    reject(f.install, 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    f.restored(); assert f.up_count == 0
case('compiled popup must launch synchronously before cutover', failed_compiled_popup)

def failed_up(f):
    f.fail_up = True
    reject(f.install, 'Dummy partial web recreation failure')
    assert f.up_count == 2
    f.restored()
case('partial web recreation failure restores pinned original web only', failed_up)


for state in ['stopped', 'unhealthy']:
    def failed_old_image_cutover(f, state=state):
        f.old_image_failed_up_state = state
        reject(f.install, 'Dummy old-image cutover failure')
        assert f.up_count == 2
        assert any('--force-recreate' in call for call in f.calls if call[:2] == ['docker', 'compose'])
        f.restored()
    case('partial cutover old-image ' + state + ' is actively restored healthy by web-only rollback', failed_old_image_cutover)


def failed_homepage(f):
    f.bad_homepage = True
    reject(f.install, 'Deferred Meta homepage promotion remains')
    assert f.up_count == 2
    f.restored()
case('unapproved homepage promotion triggers verified original web rollback', failed_homepage)


def failed_running_catalog(f):
    f.bad_running_catalog = True
    reject(f.install, 'Running public feature catalog/signup/contrast/customer-policy proof failed')
    assert f.up_count == 2
    f.restored()
case('wrong actual running feature catalog triggers verified previous web rollback', failed_running_catalog)


def failed_compiled_mobile(f):
    f.bad_compiled_mobile = True
    reject(f.install, 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    assert f.up_count == 0
    f.restored()
case('old compiled mobile preview link blocks cutover and restores sources', failed_compiled_mobile)


def failed_compiled_picker(f):
    f.bad_compiled_picker = True
    reject(f.install, 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    assert f.up_count == 0
    f.restored()
case('missing compiled template picker opt-in blocks cutover and restores sources', failed_compiled_picker)



def failed_running_mobile(f):
    f.bad_running_mobile = True
    reject(f.install, 'Running public feature catalog/signup/contrast/customer-policy proof failed')
    assert f.up_count == 2
    f.restored()
case('old actual running mobile preview link triggers previous web rollback', failed_running_mobile)




def bad_label(f):
    f.after_build = lambda: f.image_labels[IMAGES['built']].update({f.m.SOURCE_LABEL: 'wrong'})
    reject(f.install, 'Candidate image provenance mismatch')
    assert f.up_count == 0
    f.restored()
case('wrong image provenance blocks restart', bad_label)


for kind in ['environment', 'dependency', 'worker', 'manifest', 'selected', 'web', 'apk028']:
    def concurrent(f, kind=kind):
        def change():
            m = f.m
            if kind == 'environment': write(m.E, m.E.read_bytes() + b'FOREIGN=2\n')
            if kind == 'dependency': write(m.R / f.protected, b'concurrent newer source')
            if kind == 'worker': f.containers['worker']['Id'] = '9' * 64
            if kind == 'manifest': write(m.M, b'{"newer":true}')
            if kind == 'selected': write(m.R / f.p['files'][0]['path'], b'concurrent selected source')
            if kind == 'web': f.containers['web']['Id'] = '9' * 64
            if kind == 'apk028': write(f.apk028, b'foreign concurrent028artifact')
        f.after_build = change
        try: f.install()
        except RuntimeError: pass
        else: raise AssertionError('Concurrent state accepted')
        assert f.up_count == 0 and not (f.m.D / 'result.json').exists()
        if kind == 'environment': assert b'FOREIGN=2' in f.m.E.read_bytes()
        if kind == 'dependency': assert (f.m.R / f.protected).read_bytes() == b'concurrent newer source'
        if kind == 'manifest': assert f.m.M.read_bytes() == b'{"newer":true}'
        if kind == 'selected': assert (f.m.R / f.p['files'][0]['path']).read_bytes() == b'concurrent selected source'
        if kind == 'apk028': assert f.apk028.read_bytes() == b'foreign concurrent028artifact'
    case('concurrent ' + kind + ' change refuses foreign overwrite or cutover', concurrent)


def bad_environment(f):
    m = f.m
    assert m.environment_projection(b'KEEP=x\n')[0] == b'KEEP=x\n' + ''.join(key + '=false\n' for key in m.FLAGS).encode()
    reject(lambda: m.environment_projection(b'NO_FINAL_NEWLINE=x'), 'final newline')
    key = next(iter(m.FLAGS))
    reject(lambda: m.environment_projection((key + '=false\n' + key + '=true\n').encode()), 'Duplicate')
case('environment projection rejects ambiguity and preserves all unrelated bytes', bad_environment)


def restored_wa_source_drift(f):
    name = next(iter(f.wa_files)); write(f.m.R / name, b'foreign WhatsApp pause regression')
    reject(lambda: f.install('--preflight'), 'Unselected source drift')
    assert not f.m.D.exists() and f.build_count == f.up_count == 0
case('restored WhatsApp source drift refuses one-file contrast preflight before any mutation', restored_wa_source_drift)

def restored_wa_metadata_drift(f):
    value = json.loads(f.old_manifest); value['whatsappSignupRestorePatch']['payloadSha256'] = 'foreign'
    f.old_manifest = json.dumps(value, indent=2).encode(); write(f.m.M, f.old_manifest)
    f.p['baseline']['sourceManifestSha256'] = sha(f.old_manifest); f.m.EXPECTED_MANIFEST_SHA = sha(f.old_manifest)
    f.p['baseline']['manifestState'] = f.m.file_state(f.m.M); f.rehash()
    reject(lambda: f.install('--preflight'), 'Current restored WhatsApp signup metadata drift')
    assert not f.m.D.exists() and f.build_count == f.up_count == 0
case('exact prior WhatsApp restore metadata required despite a synthetically rebound fixture manifest', restored_wa_metadata_drift)

def failed_compiled_contrast(f):
    f.bad_compiled_contrast = True
    reject(lambda: f.install(), 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    f.restored(); assert f.up_count == 0
    assert all((f.m.R / name).read_bytes() == raw for name, raw in f.wa_files.items())
case('missing new compiled Templates contrast proof restores current WA-restored source and never cuts over', failed_compiled_contrast)


def new_parent_drift(f):
    name=next(iter(f.p['baseline']['newSourceParents'])); directory=f.m.R/name; directory.chmod((directory.stat().st_mode & 0o777) ^ 0o020)
    reject(lambda:f.install('--preflight'), 'New source parent metadata drift')
    assert not f.m.D.exists() and f.build_count==f.up_count==0
case('new-file parent metadata drift refuses preflight without source creation',new_parent_drift)

def failed_customer_policy(f):
    f.bad_customer_policy=True
    reject(f.install, 'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    f.restored(); assert f.up_count==0
    assert all(not (f.m.R/row['path']).exists() for row in f.p['files'] if row['before'] is None)
    assert all((f.m.R/name).read_bytes()==raw for name,raw in f.badge_files.items())
case('failed retained policy proof restores Auth and preserves runtime8/badge/WA/current web',failed_customer_policy)

def failed_auth_compiled(f):
    f.bad_auth_compiled=True
    reject(f.install,'Actual compiled flag/homepage/feature-catalog/contrast/customer-policy proof failed')
    f.restored(); assert f.up_count==0
case('missing candidate compiled auth copy blocks cutover and restores exact source',failed_auth_compiled)

def failed_auth_running(f):
    f.bad_running_auth=True
    reject(f.install,'Running public feature catalog/signup/contrast/customer-policy proof failed')
    f.restored(); assert f.up_count==2
case('wrong actual running Auth preview triggers verified prior web rollback',failed_auth_running)

def runtime8_metadata_drift(f):
    value=json.loads(f.old_manifest);value['customerToolPresentationPatch']['payloadSha256']='foreign'
    f.old_manifest=json.dumps(value,indent=2).encode();write(f.m.M,f.old_manifest)
    f.p['baseline']['sourceManifestSha256']=sha(f.old_manifest);f.m.EXPECTED_MANIFEST_SHA=sha(f.old_manifest)
    f.p['baseline']['manifestState']=f.m.file_state(f.m.M);f.rehash()
    reject(lambda:f.install('--preflight'),'Current runtime customer presentation metadata drift')
    assert not f.m.D.exists() and f.build_count==f.up_count==0
case('current runtime8 metadata must match despite synthetically rebound fixture manifest',runtime8_metadata_drift)

def runtime8_source_drift(f):
    name=next(n for n in f.customer_files if n not in f.m.SOURCE_HASHES);write(f.m.R/name,b'foreign presentation source')
    reject(lambda:f.install('--preflight'),'Unselected source drift')
    assert not f.m.D.exists() and f.build_count==f.up_count==0
case('current runtime8 source drift blocks Auth preflight without mutation',runtime8_source_drift)

def auth_metadata_drift(f):
    value=json.loads(f.old_manifest);value['authWhatsappFirstPreviewPatch']['payloadSha256']='foreign'
    f.old_manifest=json.dumps(value,indent=2).encode();write(f.m.M,f.old_manifest)
    f.p['baseline']['sourceManifestSha256']=sha(f.old_manifest);f.m.EXPECTED_MANIFEST_SHA=sha(f.old_manifest)
    f.p['baseline']['manifestState']=f.m.file_state(f.m.M);f.rehash()
    reject(lambda:f.install('--preflight'),'Current Auth preview metadata drift')
    assert not f.m.D.exists() and f.build_count==f.up_count==0
case('current Auth metadata drift refuses UI successor before mutation',auth_metadata_drift)

print(json.dumps({'status': 'all_mocked_release_guards_passed', 'cases': count, 'noDockerSshProviderOrProductionExecution': True}))
