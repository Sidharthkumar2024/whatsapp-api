const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const Module = require('node:module');
const esbuild = require('esbuild');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const root = path.resolve(__dirname, '../../..');
const filename = path.join(root, 'apps/web/app/loading.tsx');
const fixedSource = fs.readFileSync(filename, 'utf8');
const beforeSource = fixedSource.replace('<div aria-busy=', '<main aria-busy=').replace(/<\/div>(\s*\);\s*\})\s*$/, '</main>$1\n');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
assert.equal(sha(beforeSource), '925b643031fc27061491672f7bc55617a7f7c6d8598f890ef079e1622fbdf53b');

function render(source) {
  const code = esbuild.transformSync(source, { loader: 'tsx', format: 'cjs', jsx: 'automatic' }).code;
  const component = new Module(filename, module);
  component.paths = Module._nodeModulePaths(path.dirname(filename));
  component._compile(code, filename);
  return renderToStaticMarkup(React.createElement(component.exports.default));
}

const harnessPath = path.join(__dirname, 'compiled-web-proof.cjs');
const harness = fs.readFileSync(harnessPath, 'utf8');
const syntax = ts.createSourceFile(harnessPath, harness, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const declaration = syntax.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'homepageProof');
assert.ok(declaration, 'Use the actual retained homepage proof');
const homepageProof = vm.runInNewContext(declaration.getText(syntax) + '; homepageProof', { assert });

const actualPage = '<div hidden><main><h1>WhatsApp campaigns</h1><p>WhatsApp and website chat</p></main></div>';
assert.throws(() => homepageProof(render(beforeSource) + actualPage), /WhatsApp/);
assert.equal(homepageProof(render(fixedSource) + actualPage).homepageWhatsAppFirst, true);
assert.throws(() => homepageProof(render(fixedSource)), /main content missing/);
assert.throws(() => homepageProof(render(fixedSource) + '<main>Campaigns only</main>'), /WhatsApp/);
assert.throws(() => homepageProof(render(fixedSource) + '<main>WhatsApp campaigns Instagram</main>'));

const result = {
  status: 'loading_landmark_regression_passed',
  cases: 5,
  actualReactSsr: true,
  actualRetainedHomepageProof: true,
  beforeSha256: sha(beforeSource),
  afterSha256: sha(fixedSource),
  beforeFailureReproduced: true,
  resolvedPageContentStillRequired: true,
  noProviderOrProductionAccess: true,
};
fs.writeFileSync(path.join(__dirname, 'loading-landmark-test-results.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
