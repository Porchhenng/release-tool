// Writes the settings of a project. It never changes a file that exists, except that it adds a line to .gitignore.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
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
  // Vitest brings Vite too, so only the build command shows that this is a Vite website.
  const names = /\bvite\b/.test(scripts.build) ? 'VITE_VERSION=$VERSION VITE_BUILD=$BUILD ' : '';
  // A server installs the packages of a backend itself, so it needs their list next to the code.
  const backend = ['@nestjs/core', 'express', 'fastify', 'koa', 'hono'].some(name => project.dependencies?.[name]) && !all.next && !names;
  const lock = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].filter(existsSync);
  const content = [folder, ...(backend ? ['package.json', ...lock] : [])].join(' ');
  return {
    kind: `${tool} project`,
    ignore: scripts.build ? ['node_modules', folder] : ['node_modules'],
    version: 'package.json',
    test: hasTest ? `${tool} test` : 'FILL IN: the command that tests the project',
    build: scripts.build ? `${names}${tool} run build && rm -f app.zip && zip -qr app.zip ${content}` : archive,
    file: 'app.zip',
    look: scripts.build
      ? `Make sure that the build writes to the folder "${folder}".${backend ? ' The server must install the packages after it unzips the file.' : ''}`
      : undefined,
    setup: [
      ...(tool === 'npm' ? [] : ['corepack enable']),
      tool === 'npm' ? (existsSync('package-lock.json') ? 'npm ci' : 'npm install --no-package-lock') : `${tool} install --frozen-lockfile`,
    ],
    check: hasTest ? `${tool} test` : undefined,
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
    setup: ['flutter pub get'],
    check: 'flutter test',
  };
}

function python() {
  const text = read('pyproject.toml') + read('requirements.txt') + read('requirements-dev.txt');
  const test = /pytest/.test(text) ? 'python3 -m pytest' : 'python3 -m unittest';
  const needs = ['requirements.txt', 'requirements-dev.txt'].filter(existsSync).map(file => `python3 -m pip install -r ${file}`);
  if (!needs.length && existsSync('pyproject.toml')) needs.push('python3 -m pip install .');
  if (test.endsWith('pytest')) needs.push('python3 -m pip install pytest');
  return { kind: 'Python project', version: 'pyproject.toml', test, build: archive, file: 'app.zip', setup: needs, check: test };
}

const unknown = () => ({
  kind: 'project of another kind',
  test: 'FILL IN: the command that tests the project',
  build: 'FILL IN: the command that makes the file below',
  file: 'app.zip',
  setup: [],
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

const lines = commands => commands.filter(Boolean).map(line => `          ${line}\n`).join('');

const flutterStep = it => (it.flutter ? `
      - name: Install Flutter
        uses: subosito/flutter-action@65e5822761c45b7f5db6a348c78e39e77e3ff2dc # v2.24.0
        with:
          channel: stable
${existsSync('.fvmrc') ? '          flutter-version-file: .fvmrc\n' : ''}` : '');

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
${checkout}${flutterStep(it)}
      - name: Test
        run: |
${lines([...it.setup, it.check])}`;

// GitHub runs rel from its own private repo. Only private repos of the same owner can read it there.
const tool = 'Porchhenng/release-tool@main';

const deliverFile = (it, settings) => `name: Delivery

# Each merge delivers. The branch gives the target, and delivery.json gives the commands.
on:
  push:
    branches:
${[...Object.keys(settings.branches), ...settings.targets.map(target => `${target}/**`)].map(name => `      - '${name}'\n`).join('')}
permissions:
  contents: read

jobs:
  delivery:
    name: Delivery
    runs-on: ${/\b(build ios|build ipa|xcodebuild)\b/.test(settings.build) ? 'macos-26' : 'ubuntu-latest'}
    timeout-minutes: 45
    # The version, the build number and the locks are written to the repo.
    permissions:
      contents: write
    steps:
      - name: Get the code with the whole history
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
${flutterStep(it)}${it.flutter && existsSync('.fvmrc') ? `
      # delivery.json uses fvm, which GitHub does not have. This small program runs the Flutter from .fvmrc.
      - name: Let fvm mean the installed Flutter
        run: |
          mkdir "$RUNNER_TEMP/bin"
          printf '#!/bin/sh\\nexec "$@"\\n' > "$RUNNER_TEMP/bin/fvm"
          chmod +x "$RUNNER_TEMP/bin/fvm"
          echo "$RUNNER_TEMP/bin" >> "$GITHUB_PATH"
` : ''}${it.setup.length ? `
      - name: Install what the project needs
        run: |
${lines(it.setup)}` : `
      # If the project needs other programs or packages, install them in a step here.
`}
      - name: Test, build, publish and deploy
        uses: ${tool}
        env:
          GH_TOKEN: \${{ github.token }}
          # If a command needs a password, add it here from the secrets of the repo:
          # NAME: \${{ secrets.NAME }}
`;

// A person can answer only in a terminal. Everywhere else, init uses what it found.
async function ask(text) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise((resolve, reject) => {
      terminal.once('close', () => reject(new Error('\nStopped. Nothing was written.')));
      terminal.question(text).then(answer => resolve(answer.trim()), reject);
    });
  } finally {
    terminal.close();
  }
}

async function askBranch(text, found, other) {
  for (;;) {
    const name = (await ask(`${text} [${found}] `)) || found;
    if (git('check-ref-format', '--branch', name).status !== 0) console.log(`Git does not allow a branch called "${name}".`);
    else if (name === other) console.log('The two branches must be different.');
    else return name;
  }
}

async function askBranches(found) {
  const [dev, production] = Object.keys(found);
  const chosen = await askBranch('Which branch collects new work, for the dev versions?', dev);
  return { [chosen]: 'dev', [await askBranch('Which branch is for production?', production, chosen)]: 'production' };
}

const askGitHub = async () =>
  /^y(es)?$/i.test(await ask('Must GitHub deliver after each merge? This works only for a private repo. [y/N] '));

export async function init({ github = false } = {}) {
  goToProject();
  const it = detect();
  console.log(`Found: ${it.kind}`);

  const write = (file, text) => {
    if (existsSync(file)) {
      console.log(`Left alone: ${file} exists already`);
      return false;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    console.log(`Wrote: ${file}`);
    return true;
  };
  const hadSettings = existsSync('delivery.json');
  // All questions come before the first file, so a person can still stop.
  const person = process.stdin.isTTY;
  const names = person && !hadSettings ? await askBranches(branches()) : branches();
  const wantsGitHub = github || (person && !existsSync('.github/workflows/deliver.yml') && (await askGitHub()));
  const version = it.version && versionIn(it.version) ? { versionFile: it.version } : { firstVersion: '1.0.0' };
  const fresh = { targets: ['dev', 'qa', 'uat'], branches: names, ...version, test: it.test, build: it.build, file: it.file };
  write('delivery.json', `${JSON.stringify(fresh, null, 2)}\n`);
  const settings = hadSettings ? (await import('./settings.mjs')).settings : fresh;
  write('.github/workflows/title.yml', titleFile);
  if (it.check) write('.github/workflows/checks.yml', checksFile(it));
  const onGitHub = wantsGitHub && write('.github/workflows/deliver.yml', deliverFile(it, settings));

  // The folder does not have to exist yet, so the slash tells Git that it is a folder.
  const ignore = [it.file, ...(it.ignore ?? []).map(folder => `${folder}/`)].filter(name => git('check-ignore', '-q', '--no-index', name).status !== 0);
  if (!hadSettings && ignore.length) {
    const old = read('.gitignore');
    appendFileSync('.gitignore', `${old && !old.endsWith('\n') ? '\n' : ''}${ignore.join('\n')}\n`);
    console.log(`Added to .gitignore: ${ignore.join(', ')}`);
  }

  const dev = Object.keys(settings.branches).find(name => settings.branches[name] === 'dev');
  const steps = [
    settings.test.startsWith('FILL IN') || settings.build.startsWith('FILL IN')
      ? 'Open delivery.json and replace each "FILL IN".'
      : 'Read delivery.json, and correct the commands if they are wrong.',
    it.look,
    'For a website or backend, add the deploy commands. The README of rel shows how.',
    it.check ? undefined : 'Add a GitHub workflow with a job called "Tests" that tests your project.',
    `Try it: rel ${settings.targets[0]} --dry-run`,
    onGitHub ? undefined : 'Commit the new files.',
    dev && ['', 'origin/'].every(where => git('rev-parse', '-q', '--verify', where + dev).status)
      ? `Create the branch for new work: git switch -c ${dev}, then git push -u origin ${dev}`
      : undefined,
    onGitHub ? 'Commit the new files on that branch for new work.' : undefined,
    'On GitHub, use the title of the pull request for squash merges: Settings, General, Pull Requests.',
    'On GitHub, make the checks "Tests" and "Title" required: Settings, Rules, Rulesets.',
  ].filter(Boolean);
  if (onGitHub) {
    const main = Object.keys(settings.branches).find(name => settings.branches[name] === 'production');
    console.log('\nGitHub now delivers after each push to the branch of a target.');
    if (main) console.log(`Each push to ${main} publishes a production version, so do not commit these files directly to ${main}.`);
  }
  if (!hadSettings) console.log(`\nNext steps:\n${steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`);
}
