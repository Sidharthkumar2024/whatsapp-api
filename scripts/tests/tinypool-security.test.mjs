import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const self = fileURLToPath(import.meta.url);
const exec = promisify(execFile);
const apiRequire = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const vitestRequire = createRequire(apiRequire.resolve('vitest/package.json'));
const consumerPool = vitestRequire.resolve('tinypool');
if (process.argv[2] === '--case') {
  const [mode, runtime] = process.argv.slice(3);
  const directory = await mkdtemp(join(process.env.NEXA_SECURITY_TMP || tmpdir(), 'tinypool-case-'));
  let pool;
  try {
    const legitimate = join(directory, 'legitimate.mjs');
    const alternate = join(directory, 'alternate.mjs');
    const preload = join(directory, 'marker.cjs');
    await writeFile(legitimate, 'export default async n => ({handler:"legitimate",value:n*2,marker:globalThis.__TINYPPOOL_MARKER ?? null});');
    await writeFile(alternate, 'export default async n => ({handler:"alternate",value:n*2,marker:globalThis.__TINYPPOOL_MARKER ?? null});');
    await writeFile(preload, 'globalThis.__TINYPPOOL_MARKER = "benign-preload";');
    const { default: Tinypool } = await import(pathToFileURL(consumerPool).href);
    const options = { filename: legitimate, minThreads: 0, maxThreads: 1, runtime };
    let runOptions = { signal: new AbortController().signal };
    if (mode === 'inherited-execArgv') Object.defineProperty(Object.prototype, 'execArgv', { value: ['--require', preload], configurable: true, writable: true });
    if (mode === 'inherited-env') Object.defineProperty(Object.prototype, 'env', { value: { NODE_OPTIONS: '--require ' + preload }, configurable: true, writable: true });
    if (mode === 'inherited-run-filename') Object.defineProperty(Object.prototype, 'filename', { value: alternate, configurable: true, writable: true });
    if (mode === 'custom-prototype-run-filename') runOptions = Object.assign(Object.create({ filename: alternate }), runOptions);
    if (mode === 'explicit-run-filename') runOptions.filename = alternate;
    if (mode === 'explicit-execArgv') options.execArgv = ['--require', preload];
    if (mode === 'explicit-env') options.env = { NODE_OPTIONS: '--require ' + preload };
    pool = new Tinypool(options);
    const result = await pool.run(21, runOptions);
    console.log(JSON.stringify(result));
  } finally {
    delete Object.prototype.execArgv;
    delete Object.prototype.env;
    delete Object.prototype.filename;
    await pool?.destroy();
    await rm(directory, { recursive: true, force: true });
  }
} else {
  test('API workspace Vitest resolves the reviewed fixed pool', () => {
    const metadata = vitestRequire('tinypool/package.json');
    assert.equal(metadata.version, '2.1.2');
  });
  for (const runtime of ['worker_threads', 'child_process']) {
    for (const mode of ['normal', 'inherited-execArgv', 'inherited-env', 'inherited-run-filename', 'custom-prototype-run-filename', 'explicit-run-filename', 'explicit-execArgv', 'explicit-env']) {
      test(runtime + ': ' + mode, { timeout: 15000 }, async () => {
        const { stdout } = await exec(process.execPath, [self, '--case', mode, runtime], {
          timeout: 12000, env: process.env, maxBuffer: 1024 * 1024,
        });
        const result = JSON.parse(stdout.trim());
        assert.equal(result.value, 42, 'Legitimate worker task must retain its result.');
        assert.equal(result.handler, mode === 'explicit-run-filename' ? 'alternate' : 'legitimate',
          'Inherited run options must not select another worker; explicit own selection must work.');
        assert.equal(result.marker, mode.startsWith('explicit-') && mode !== 'explicit-run-filename' ? 'benign-preload' : null,
          'Inherited worker options must not be rematerialized as executable own options; explicit own options must work.');
      });
    }
  }
}
