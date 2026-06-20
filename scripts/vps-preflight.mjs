#!/usr/bin/env node

import { spawnSync } from 'node:child_process';

const sshHost = process.env.NEXAFLOW_VPS_HOST || 'root@148.230.120.36';
const appDir = process.env.NEXAFLOW_VPS_APP_DIR || '/opt/medscub';
const baseUrl = normalizeBaseUrl(process.env.NEXAFLOW_BASE_URL || 'http://148.230.120.36');

const checks = [];

console.log(`NexaFlow VPS preflight`);
console.log(`Host: ${sshHost}`);
console.log(`App directory: ${appDir}`);
console.log(`Base URL: ${baseUrl}`);
console.log('');

runCheck('SSH connectivity', () => {
  const result = ssh('printf "ssh-ok"');
  return { ok: result.stdout.trim() === 'ssh-ok', detail: result.stderr || result.stdout };
});

runCheck('Docker installed', () => {
  const result = ssh('docker --version && docker compose version');
  return { ok: result.status === 0, detail: result.stdout || result.stderr };
});

runCheck('Application directory exists', () => {
  const result = ssh(`[ -d ${shellQuote(appDir)} ] && printf "exists" || printf "missing"`);
  return {
    ok: result.stdout.trim() === 'exists',
    detail: result.stderr || result.stdout,
  };
});

runCheck('Live compose files exist', () => {
  const result = ssh(
    [
      `cd ${shellQuote(appDir)}`,
      '[ -f docker-compose.live.yml ]',
      '[ -f docker-compose.ip-only.yml ]',
      'printf "compose-ok"',
    ].join(' && '),
  );
  return { ok: result.stdout.trim() === 'compose-ok', detail: result.stderr || result.stdout };
});

runCheck('Docker containers visible', () => {
  const result = ssh('docker ps --format "{{.Names}} {{.Status}}" | sed -n "1,20p"');
  return {
    ok: result.status === 0,
    detail: result.stdout || result.stderr || '(no running containers)',
  };
});

await runHttpCheck('/');
await runHttpCheck('/login');

console.log('');
for (const check of checks) {
  const marker = check.ok ? 'OK ' : 'BAD';
  console.log(`${marker} ${check.name}`);
  if (check.detail.trim()) {
    console.log(indent(check.detail.trim()));
  }
}

const failed = checks.filter((check) => !check.ok);
if (failed.length > 0) {
  console.error(`\nPreflight failed: ${failed.length} check(s) failed.`);
  process.exit(1);
}

console.log('\nPreflight passed.');

function runCheck(name, fn) {
  try {
    const result = fn();
    checks.push({
      name,
      ok: Boolean(result.ok),
      detail: String(result.detail ?? ''),
    });
  } catch (error) {
    checks.push({
      name,
      ok: false,
      detail: formatError(error),
    });
  }
}

async function runHttpCheck(route) {
  await runCheckAsync(`HTTP ${route}`, async () => {
    const response = await fetch(`${baseUrl}${route}`);
    return {
      ok: response.status >= 200 && response.status < 400,
      detail: `${response.status} ${response.statusText}`,
    };
  });
}

async function runCheckAsync(name, fn) {
  try {
    const result = await fn();
    checks.push({
      name,
      ok: Boolean(result.ok),
      detail: String(result.detail ?? ''),
    });
  } catch (error) {
    checks.push({
      name,
      ok: false,
      detail: formatError(error),
    });
  }
}

function ssh(command) {
  return spawnSync(
    'ssh',
    [
      '-o',
      'ConnectTimeout=12',
      '-o',
      'StrictHostKeyChecking=no',
      sshHost,
      command,
    ],
    { encoding: 'utf8' },
  );
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function normalizeBaseUrl(value) {
  return value.replace(/\/+$/, '');
}

function indent(value) {
  return value
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}
