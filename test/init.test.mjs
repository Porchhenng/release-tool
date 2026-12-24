import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { project } from './helper.mjs';

const make = files => project({ settings: null, files: { '.gitignore': null, ...files } });
const settingsOf = it => JSON.parse(it.read('delivery.json'));

test('an npm website', () => {
  const it = make({
    'package.json': JSON.stringify({ version: '1.2.0', scripts: { test: 'node -e 0', build: 'node build.js' } }),
    'build.js': `fs = require('fs'); fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/index.html', process.env.VERSION)`,
    '.gitignore': 'dist',
  });
  const text = it.good(['init']);
  assert.match(text, /Found: npm project/);
  assert.match(text, /Create the branch for new work: git switch -c develop/);
  assert.deepEqual(settingsOf(it), {
    targets: ['dev', 'qa', 'uat'], branches: { develop: 'dev', master: 'production' }, versionFile: 'package.json',
    test: 'npm test', build: 'npm run build && rm -f app.zip && zip -qr app.zip dist', file: 'app.zip',
  });
  assert.equal(it.read('.gitignore'), 'dist\napp.zip\nnode_modules/\n');
  assert.match(it.good(['qa', '--dry-run']), /would be qa\/v1\.2\.0-1/);

  const before = ['delivery.json', '.gitignore', '.github/workflows/title.yml', '.github/workflows/checks.yml'].map(it.read);
  const again = it.good(['init']);
  assert.doesNotMatch(again, /Wrote|Added/);
  assert.match(again, /Left alone: delivery\.json exists already/);
  assert.deepEqual(['delivery.json', '.gitignore', '.github/workflows/title.yml', '.github/workflows/checks.yml'].map(it.read), before);
});

test('npm projects with other tools', () => {
  const vite = make({ 'pnpm-lock.yaml': '', 'package.json': JSON.stringify({ scripts: { build: 'vite build' }, devDependencies: { vite: '7' } }) });
  const text = vite.good(['init']);
  assert.equal(settingsOf(vite).build, 'VITE_VERSION=$VERSION VITE_BUILD=$BUILD pnpm run build && rm -f app.zip && zip -qr app.zip dist');
  assert.equal(settingsOf(vite).firstVersion, '1.0.0');
  assert.match(text, /replace each "FILL IN"/);
  assert.equal(vite.read('.github/workflows/checks.yml'), undefined);
  vite.bad(['qa', '--dry-run'], /Fill in "test" first/);

  const nest = make({
    'package-lock.json': '{}',
    'package.json': JSON.stringify({ version: '0.0.1', scripts: { test: 'vitest run', build: 'nest build' }, dependencies: { '@nestjs/core': '12' }, devDependencies: { vite: '8', vitest: '5' } }),
  });
  assert.match(nest.good(['init']), /The server must install the packages/);
  assert.equal(settingsOf(nest).build, 'npm run build && rm -f app.zip && zip -qr app.zip dist package.json package-lock.json');
  assert.equal(nest.read('.gitignore'), 'app.zip\nnode_modules/\ndist/\n');

  const backend = make({ 'package.json': JSON.stringify({ version: '1.0.0', scripts: { test: 'node -e 0' } }) });
  backend.good(['init']);
  assert.match(backend.good(['qa', '--dry-run']), /would be qa\/v1\.0\.0-1/);
});

test('Flutter projects', () => {
  const pubspec = 'name: app\nversion: 1.1.0+3\ndependencies:\n  flutter:\n    sdk: flutter\n';
  const android = make({ 'pubspec.yaml': pubspec, '.fvmrc': '{}', 'android/x': '', 'ios/x': '', 'package.json': '{}' });
  assert.match(android.good(['init']), /The build makes an Android app/);
  const it = settingsOf(android);
  assert.equal(it.test, 'fvm flutter test');
  assert.match(it.build, /^fvm flutter build apk --build-name=\$VERSION --build-number=\$BUILD /);
  assert.equal(it.versionFile, 'pubspec.yaml');
  assert.match(android.read('.github/workflows/checks.yml'), /flutter-version-file: \.fvmrc/);

  const iphone = make({ 'pubspec.yaml': pubspec, 'ios/x': '' });
  iphone.good(['init']);
  assert.match(settingsOf(iphone).build, /^flutter build ios --simulator/);
});

test('Python projects', () => {
  const it = make({ 'package.json': null, 'pyproject.toml': '[project]\nname = "api"\nversion = "0.3.0"\n', 'test_api.py': 'import unittest\nclass T(unittest.TestCase):\n  def test(self): pass\n' });
  it.good(['init']);
  assert.equal(settingsOf(it).test, 'python3 -m unittest');
  assert.match(it.good(['qa', '--dry-run']), /would be qa\/v0\.3\.0-1/);
  const pytest = make({ 'package.json': null, 'requirements.txt': 'pytest\n' });
  pytest.good(['init']);
  assert.equal(settingsOf(pytest).test, 'python3 -m pytest');
});

test('an unknown project, and other branch names', () => {
  const it = make({ 'package.json': null, 'go.mod': 'module x\n' });
  it.git('branch', '-m', 'master', 'main');
  it.git('branch', 'dev');
  mkdirSync(join(it.work, 'cmd'));
  assert.match(it.good(['init'], {}, join(it.work, 'cmd')), /project of another kind/);
  const settings = settingsOf(it);
  assert.deepEqual(settings.branches, { dev: 'dev', main: 'production' });
  assert.equal(settings.firstVersion, '1.0.0');
  assert.match(settings.build, /^FILL IN/);
});

test('the title check on GitHub follows the same rule', () => {
  const it = make({});
  it.good(['init']);
  const script = it.read('.github/workflows/title.yml').match(/node <<'END'\n(.*?)\n *END/s)[1];
  const check = (TITLE, BRANCH) => spawnSync(process.execPath, ['-'], { cwd: it.work, input: script, env: { ...it.env, TITLE, BRANCH } }).status;
  for (const [title, branch, expected] of [
    ['feat: dark mode', 'feature/x', 0], ['fix(login)!: button', 'x', 0], ['Dark mode', 'feature/x', 1], ['feat:dark', 'x', 1],
    ['$(touch hacked)', 'x', 1], ['Bring December to uat', 'qa/december', 0], ['Back again', 'master', 0],
  ]) assert.equal(check(title, branch), expected, title);
  assert.equal(it.read('hacked'), undefined);
});

test('GitHub delivers only when a person asks for it', () => {
  const file = '.github/workflows/deliver.yml';
  const it = make({ 'package.json': JSON.stringify({ version: '1.0.0', scripts: { test: 'node -e 0' } }) });
  it.good(['init']);
  assert.equal(it.read(file), undefined);
  it.write('delivery.json', it.read('delivery.json').replace('"uat"', '"sit"'));
  assert.match(it.good(['init', '--github']), /do not commit these files directly to master/);
  const text = it.read(file);
  assert.deepEqual(text.match(/^ {6}- '.*'$/gm).map(line => line.trim().slice(3, -1)), ['develop', 'master', 'dev/**', 'qa/**', 'sit/**']);
  assert.match(text, /runs-on: ubuntu-latest/);
  assert.match(text, /npm install --no-package-lock\n/);
  assert.match(text, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(it.good(['init', '--github']), /Left alone: \.github\/workflows\/deliver\.yml/);
  assert.equal(it.read(file), text);
  it.bad(['qa', '--github'], /no option --github/);

  const pubspec = 'version: 1.0.0\n  sdk: flutter\n';
  const iphone = make({ 'pubspec.yaml': pubspec, 'ios/x': '', '.fvmrc': '{}' });
  iphone.good(['init', '--github']);
  assert.match(iphone.read(file), /runs-on: macos-26/);
  assert.match(iphone.read(file), /printf '#!\/bin\/sh\\nexec "\$@"\\n'/);
  const other = make({ 'package.json': null, 'go.mod': 'module x\n' });
  other.good(['init', '--github']);
  assert.match(other.read(file), /install them in a step here/);
});
