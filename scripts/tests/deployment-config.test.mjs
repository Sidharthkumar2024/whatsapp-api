import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// Explicit empty env file and bounded synthetic values: never render a local
// operator's .env or contact a host/registry/start a container in these checks.
const environment = () => ({ PATH: process.env.PATH, HOME: process.env.HOME,
  DOMAIN_WEB: 'workspace.example.test', DOMAIN_API: 'api.example.test',
  POSTGRES_PASSWORD: 'fixture-database', JWT_SECRET: 'fixture-jwt',
  TENANT_TOKEN_ENCRYPTION_KEY: 'fixture-encryption' });
function compose(extra = {}) {
  const result = spawnSync('docker', ['compose', '--env-file', '/dev/null', '-f', 'deploy/vps/docker-compose.prod.yml', 'config', '--format', 'json'], {
    cwd: root, env: { ...environment(), ...extra }, encoding: 'utf8', timeout: 30_000,
  });
  assert.equal(result.status, 0, 'Compose configuration must parse');
  return JSON.parse(result.stdout).services;
}

test('production API and worker keep optional automation disabled by default', () => {
  const services = compose();
  assert.equal(services.api.environment.APP_MODE, 'api');
  assert.equal(services.worker.environment.APP_MODE, 'worker');
  for (const key of ['YOUTUBE_COMMENT_REPLIES_ENABLED', 'YOUTUBE_LIVE_CHAT_ENABLED', 'CAMPAIGN_RECURRENCE_ENABLED', 'META_NATIVE_GIF_ENABLED']) {
    assert.equal(services.api.environment[key], 'false', key);
    assert.equal(services.worker.environment[key], 'false', key);
  }
  assert.equal(services.worker.ports, undefined);
  assert.equal(services.api.image, services.worker.image);
  const media = name => services[name].volumes.find(volume => volume.target === '/tmp/nexaflow-media');
  assert.equal(media('api').type, 'volume');
  assert.equal(media('worker').type, 'volume');
  assert.equal(media('api').source, media('worker').source);
  assert.notEqual(media('worker').read_only, true);
});

test('reviewed automation and OAuth values reach both API consent and worker execution', () => {
  const configured = {
    YOUTUBE_COMMENT_REPLIES_ENABLED: 'true', YOUTUBE_LIVE_CHAT_ENABLED: 'true',
    CAMPAIGN_RECURRENCE_ENABLED: 'true', META_NATIVE_GIF_ENABLED: 'true',
    YOUTUBE_OAUTH_CLIENT_ID: 'fixture-youtube-client', YOUTUBE_OAUTH_CLIENT_SECRET: 'fixture-youtube-secret',
    LINKEDIN_OAUTH_CLIENT_ID: 'fixture-linkedin-client', LINKEDIN_OAUTH_CLIENT_SECRET: 'fixture-linkedin-secret',
  };
  const services = compose(configured);
  for (const [key, value] of Object.entries(configured)) {
    assert.equal(services.api.environment[key], value, key);
    assert.equal(services.worker.environment[key], value, key);
    assert.equal(services.web.environment[key], undefined, `${key} must remain server-only`);
  }
});

for (const script of ['vps-preflight.mjs', 'vps-schema-gap-check.mjs', 'vps-smoke-check.mjs']) {
  test(`${script} refuses an unspecified historical target before remote work`, () => {
    const result = spawnSync(process.execPath, [`scripts/${script}`], { cwd: root, env: environment(), encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set NEXAFLOW_/);
    assert.doesNotMatch(result.stdout + result.stderr, /148\.230\.120\.36/);
  });
}
for (const script of ['vps-deploy-build.sh', 'vps-redeploy-no-build.sh']) {
  test(`${script} is retired even when a target is configured`, () => {
    const result = spawnSync('bash', [`scripts/${script}`], { cwd: root, env: { ...environment(), NEXAFLOW_VPS_HOST: 'root@must-not-connect.example.test', NEXAFLOW_BASE_URL: 'https://must-not-connect.example.test' }, encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Retired legacy PM2/);
    assert.equal(result.stdout, '');
  });
}

for (const [config, message] of [
  ['YOUTUBE_LIVE_CHAT_ENABLED=TRUE', /must be exactly true or false/],
  ['YOUTUBE_LIVE_CHAT_ENABLED=true', /Enabled YouTube replies require/],
  ['LINKEDIN_OAUTH_CLIENT_ID=synthetic-client', /OAuth requires both client settings/],
]) test(`supported release check rejects incomplete policy before container operations: ${config.split('=')[0]}`, () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'nexa-release-config-'));
  try {
    const file = resolve(dir, 'synthetic.env');
    writeFileSync(file, 'DOMAIN_WEB=workspace.example.test\nDOMAIN_API=api.example.test\nCADDY_SPLIT_SITES=no-www.caddy\nPOSTGRES_PASSWORD=fixture\nJWT_SECRET=fixture\nTENANT_TOKEN_ENCRYPTION_KEY=fixture\n' + config + '\n', { mode: 0o600 });
    const result = spawnSync('bash', ['deploy/vps/deploy-release.sh', 'check', file], { cwd: root, env: { PATH: process.env.PATH, HOME: process.env.HOME }, encoding: 'utf8', timeout: 10_000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
