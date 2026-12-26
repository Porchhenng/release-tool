import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { appSettings, project } from './helper.mjs';

test('the titles give the version', () => {
  const { good, commit, tag } = project();
  const next = expected => assert.equal(good(['version']), expected);
  commit('feat: early feature');
  next('1.0.0');
  tag('v1.3.0');
  commit('chore: tidy up');
  next('1.3.1');
  commit('fix: login button');
  next('1.3.1');
  commit('feat(login): dark mode');
  commit('feat: second feature');
  next('1.4.0');
  commit('chore!: drop old phones');
  next('2.0.0');
});

test('the title of a merged pull request counts, and a move between targets does not', () => {
  const { good, git, commit, tag } = project();
  tag('v1.3.0');
  const merge = (branch, title, expected) => {
    git('switch', '-q', '-c', branch);
    commit('work');
    git('switch', '-q', 'master');
    git('merge', '-q', '--no-ff', branch, '-m', `Merge pull request from ${branch}`, '-m', title);
    assert.equal(good(['version']), expected);
  };
  merge('qa/december', 'Bring December to uat', '1.3.1');
  merge('feature/dark', 'feat: dark mode', '1.4.0');
});

test('an urgent fix in production counts, and 1.10.0 is higher than 1.9.0', () => {
  const { good, git, commit, tag } = project();
  tag('v1.9.0');
  git('switch', '-q', '-c', 'qa/december');
  commit('fix: one');
  git('switch', '-q', 'master');
  commit('fix: urgent');
  tag('v1.10.0');
  git('tag', '-d', 'v1.10.0');
  git('switch', '-q', 'qa/december');
  assert.equal(good(['version']), '1.10.1');
});

test('a copy with a part of the history is refused', () => {
  const { home, env, bad, tag, commit, push } = project();
  tag('v1.3.0');
  commit('feat: one');
  push();
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${home}/origin.git`, 'part'], { cwd: home, env, stdio: 'pipe' });
  bad(['version'], /only a part/, {}, join(home, 'part'));
});

test('the first version comes from a file, or from delivery.json', () => {
  const { good, bad, write, tag, commit } = project();
  for (const text of ['{"name": "x", "version": "2.3.4"}', '{"version":"2.3.4"}', 'name: x\nversion: 2.3.4+7\n', '[project]\nversion = "2.3.4"\n']) {
    write('package.json', text);
    assert.equal(good(['version']), '2.3.4', text);
  }
  const { versionFile, ...others } = appSettings;
  write('delivery.json', JSON.stringify(others));
  bad(['version'], /Add the first version to delivery\.json, such as: "firstVersion": "1\.0\.0"/);
  write('delivery.json', JSON.stringify({ ...others, firstVersion: '0.5.0' }));
  assert.equal(good(['version']), '0.5.0');
  tag('v1.3.0');
  commit('fix: one');
  assert.equal(good(['version']), '1.3.1');
});

test('titles are checked for features, but not between targets', () => {
  const { good, bad } = project();
  for (const title of ['feat: dark mode', 'fix(login): button', 'feat!: new accounts']) good(['title', title, 'feature/x']);
  for (const title of ['Dark mode', 'feat:dark', 'Feat: dark', '']) bad(['title', title, 'feature/x'], /Start the title/);
  good(['title', 'Bring December to uat', 'qa/december']);
});

test('scripts can ask for the target of a branch and for the next build number', () => {
  const { good, bad, git, tag, tags } = project();
  assert.equal(good(['target']), 'production');
  assert.equal(good(['target', 'develop']), 'dev');
  assert.equal(good(['target', 'qa/december']), 'qa');
  bad(['target', 'feature/x'], /feature\/x does not belong to a target/);
  git('switch', '-q', '--detach');
  bad(['target'], /not on a branch/);
  assert.equal(good(['build-number']), '1');
  tag('build/4');
  tag('qa/v1.0.0-6');
  const before = tags();
  assert.equal(good(['build-number']), '7');
  assert.equal(good(['build-number']), '7');
  assert.equal(tags(), before);
  bad(['build-number', '--dry-run'], /has no dry run/);
});

test('wrong settings are explained before any work', () => {
  const { bad, write, work } = project();
  const wrong = (change, message) => {
    write('delivery.json', JSON.stringify({ ...appSettings, ...change }));
    bad(['qa', '--dry-run'], message);
  };
  wrong({ targets: [] }, /"targets" must be a list/);
  wrong({ targets: ['qa', 'production'] }, /"production" cannot be the name/);
  wrong({ targets: ['qa', 'target'] }, /"target" cannot be the name/);
  wrong({ branches: { develop: 'sit' } }, /"sit", which is not in "targets"/);
  wrong({ build: 'FILL IN: the command' }, /Fill in "build" first/);
  wrong({ deploy: { sit: 'true' } }, /"deploy" uses the target "sit"/);
  write('delivery.json', '{');
  bad([], /not correct JSON/);
  bad(['--fast'], /no option --fast/);
  bad([], /not in a Git project/, {}, join(work, '../..'));
  execFileSync('rm', [join(work, 'delivery.json')]);
  bad([], /run: rel init/);
});

test('a dead connection does not block forever, and a lost answer is not a lost claim', { skip: process.platform === 'win32' }, () => {
  const { home, env, run, git, push } = project();
  git('switch', '-q', '-c', 'qa/december');
  push();
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  mkdirSync(join(home, 'slow'));
  // This git makes the first ref, and then its first push never answers.
  writeFileSync(join(home, 'slow/git'), `#!/bin/bash
if [ "$1" = push ] && [ ! -e "${home}/hung" ]; then touch "${home}/hung"; "${real}" "$@"; exec sleep 60; fi
exec "${real}" "$@"
`);
  chmodSync(join(home, 'slow/git'), 0o755);
  const it = run([], { PATH: join(home, 'slow') + delimiter + env.PATH, REL_TIMEOUT: '2' });
  assert.match(it.stdout, /Published qa\/v1\.0\.0-1/, it.stderr);
});
