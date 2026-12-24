// Writes the settings of a project. It never changes a file that exists, except that it adds a line to .gitignore.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { goToProject } from './project.mjs';
import { versionIn } from './version-file.mjs';

const git = (...words) => spawnSync('git', words, { encoding: 'utf8' });
const read = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const archive = 'git archive --format=zip -o app.zip HEAD';

function npm() {
  const project = JSON.parse(read('package.json'));
  const scripts = project.scripts ?? {};
  const all = { ...project.dependencies, ...project.devDependencies };
  const tool = existsSync('pnpm-lock.yaml') ? 'pnpm' : existsSync('yarn.lock') ? 'yarn' : 'npm';
  const hasTest = scripts.test && !scripts.test.includes('no test specified');
  const folder = all['react-scripts'] ? 'build' : all.next ? '.next' : 'dist';
  const names = all.vite ? 'VITE_VERSION=$VERSION VITE_BUILD=$BUILD ' : '';
  return {
    kind: `${tool} project`,
    version: 'package.json',
    test: hasTest ? `${tool} test` : 'FILL IN: the command that tests the project',
    build: scripts.build ? `${names}${tool} run build && zip -qr app.zip ${folder}` : archive,
    file: 'app.zip',
    look: scripts.build ? `Make sure that the build writes to the folder "${folder}".` : undefined,
    checks: [
      ...(tool === 'npm' ? [] : ['corepack enable']),
      tool === 'npm' ? (existsSync('package-lock.json') ? 'npm ci' : 'npm install') : `${tool} install --frozen-lockfile`,
      hasTest ? `${tool} test` : undefined,
    ],
  };
}

function flutter() {
  const run = existsSync('.fvmrc') ? 'fvm flutter' : 'flutter';
  const numbers = '--build-name=$VERSION --build-number=$BUILD';
  const kinds = [
    ['android', `apk ${numbers} && cp build/app/outputs/flutter-apk/app-release.apk build/app.apk`, 'build/app.apk', 'an Android app'],
    ['ios', `ios --simulator --debug ${numbers} && ditto -c -k --keepParent build/ios/iphonesimulator/Runner.app build/app.zip`, 'build/app.zip', 'an app for the iPhone simulator'],
    ['web', `web ${numbers} && cd build && zip -qr app.zip web`, 'build/app.zip', 'a website'],
  ];
  const [, build, file, name] = kinds.find(([folder]) => existsSync(folder)) ?? kinds[0];
  return {
    kind: 'Flutter project',
    version: 'pubspec.yaml',
    test: `${run} test`,
    build: `${run} build ${build}`,
    file,
    look: `The build makes ${name}. Change "build" and "file" if you want another one.`,
    flutter: true,
    checks: ['flutter pub get', 'flutter test'],
  };
}

function python() {
  const text = read('pyproject.toml') + read('requirements.txt') + read('requirements-dev.txt');
  const test = /pytest/.test(text) ? 'python3 -m pytest' : 'python3 -m unittest';
  const needs = ['requirements.txt', 'requirements-dev.txt'].filter(existsSync).map(file => `python3 -m pip install -r ${file}`);
  if (!needs.length && existsSync('pyproject.toml')) needs.push('python3 -m pip install .');
  if (test.endsWith('pytest')) needs.push('python3 -m pip install pytest');
  return { kind: 'Python project', version: 'pyproject.toml', test, build: archive, file: 'app.zip', checks: [...needs, test] };
}

const unknown = () => ({
  kind: 'project of another kind',
  test: 'FILL IN: the command that tests the project',
  build: 'FILL IN: the command that makes the file below',
  file: 'app.zip',
});

function detect() {
  // A Flutter or Python project can also have a package.json for its tools, so npm comes last.
  if (/^\s+sdk:\s*flutter/m.test(read('pubspec.yaml'))) return flutter();
  if (existsSync('pyproject.toml') || existsSync('requirements.txt')) return python();
  if (existsSync('package.json')) return npm();
  return unknown();
}

function branches() {
  const found = git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin').stdout
    .split('\n').map(ref => ref.replace(/^refs\/(heads|remotes\/origin)\//, ''));
  const main = git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').stdout.trim().replace('origin/', '');
  const now = git('branch', '--show-current').stdout.trim();
  const dev = ['develop', 'dev'].find(name => found.includes(name)) ?? 'develop';
  const names = ['main', 'master'].filter(name => found.includes(name));
  const production = names.includes(main) ? main : (names[0] ?? [main, now].find(name => name && name !== dev) ?? 'main');
  return { [dev]: 'dev', [production]: 'production' };
}

const checkout = `      - name: Get the code
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
`;

// This check does not need rel, so it works before rel is on npm.
const titleFile = `name: Title

# The title of a pull request gives the next version, so a wrong title must not be merged.
on:
  pull_request:
    types: [opened, edited, reopened, synchronize]

permissions:
  contents: read

jobs:
  title:
    name: Title
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
${checkout}
      - name: Read the title
        env:
          TITLE: \${{ github.event.pull_request.title }}
          BRANCH: \${{ github.head_ref }}
        run: |
          node <<'END'
          const { targets, branches } = JSON.parse(require('fs').readFileSync('delivery.json', 'utf8'));
          const { TITLE, BRANCH } = process.env;
          // A pull request between two targets has a free title.
          const between = Object.hasOwn(branches, BRANCH) || targets.some(target => BRANCH.startsWith(target + '/'));
          const good = /^(feat|fix|perf|refactor|docs|test|build|ci|chore|style|revert)(\\([^()]+\\))?!?: \\S/.test(TITLE);
          if (!between && !good) {
            console.error('Start the title with a type, such as "feat: dark mode" or "fix: login button".');
            process.exit(1);
          }
          END
`;

const checksFile = it => `name: Checks

on:
  pull_request:

permissions:
  contents: read

jobs:
  tests:
    name: Tests
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
${checkout}${it.flutter ? `
      - name: Install Flutter
        uses: subosito/flutter-action@65e5822761c45b7f5db6a348c78e39e77e3ff2dc # v2.24.0
        with:
          channel: stable
${existsSync('.fvmrc') ? '          flutter-version-file: .fvmrc\n' : ''}` : ''}
      - name: Test
        run: |
${it.checks.filter(Boolean).map(line => `          ${line}\n`).join('')}`;

export function init() {
  goToProject();
  const it = detect();
  console.log(`Found: ${it.kind}`);

  const write = (file, text) => {
    if (existsSync(file)) return console.log(`Left alone: ${file} exists already`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    console.log(`Wrote: ${file}`);
  };
  const hadSettings = existsSync('delivery.json');
  const version = it.version && versionIn(it.version) ? { versionFile: it.version } : { firstVersion: '1.0.0' };
  const settings = { targets: ['dev', 'qa', 'uat'], branches: branches(), ...version, test: it.test, build: it.build, file: it.file };
  write('delivery.json', `${JSON.stringify(settings, null, 2)}\n`);
  write('.github/workflows/title.yml', titleFile);
  const canTest = it.checks?.filter(Boolean).at(-1)?.includes('test');
  if (canTest) write('.github/workflows/checks.yml', checksFile(it));

  if (!hadSettings && git('check-ignore', '-q', it.file).status !== 0) {
    const old = read('.gitignore');
    appendFileSync('.gitignore', `${old && !old.endsWith('\n') ? '\n' : ''}${it.file}\n`);
    console.log(`Added ${it.file} to .gitignore`);
  }

  const steps = [
    settings.test.startsWith('FILL IN') || settings.build.startsWith('FILL IN')
      ? 'Open delivery.json and replace each "FILL IN".'
      : 'Read delivery.json, and correct the commands if they are wrong.',
    it.look,
    'For a website or backend, add the deploy commands. The README of rel shows how.',
    canTest ? undefined : 'Add a GitHub workflow with a job called "Tests" that tests your project.',
    `Try it: rel ${settings.targets[0]} --dry-run`,
    'Commit the new files.',
    git('rev-parse', '-q', '--verify', 'develop').status && git('rev-parse', '-q', '--verify', 'origin/develop').status && settings.branches.develop
      ? 'Create the branch for new work: git switch -c develop, then git push -u origin develop'
      : undefined,
    'On GitHub, use the title of the pull request for squash merges: Settings, General, Pull Requests.',
    'On GitHub, make the checks "Tests" and "Title" required: Settings, Rules, Rulesets.',
  ].filter(Boolean);
  if (!hadSettings) console.log(`\nNext steps:\n${steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`);
}
