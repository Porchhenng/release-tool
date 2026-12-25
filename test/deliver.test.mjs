import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { appSettings, project } from './helper.mjs';

test('the branch gives the target', () => {
  const { git, good, bad } = project();
  const name = (branch, expected) => {
    git('switch', '-q', '-C', branch);
    assert.match(good(['--dry-run']), new RegExp(`would be ${expected}\\.`));
  };
  name('qa/december', 'qa/v1.0.0-1');
  name('develop', 'dev/v1.0.0-1');
  name('master', 'v1.0.0');
  for (const branch of ['feature/login', 'constructor']) {
    git('switch', '-q', '-C', branch);
    bad(['--dry-run'], /does not belong to a target/);
  }
  assert.match(good(['uat', 'v2.0.0', '--dry-run']), /would be uat\/v2\.0\.0-1/);
  bad(['sit', '--dry-run'], /must be one of these: dev, qa, uat/);
  bad(['qa', '1.0', '--dry-run'], /must look like 1\.4\.0/);
});

test('the branches can have any name', () => {
  const { git, good } = project({ settings: { ...appSettings, branches: { 'team/next': 'dev', live: 'production' } } });
  git('switch', '-q', '-c', 'team/next');
  assert.match(good(['--dry-run']), /would be dev\/v1\.0\.0-1/);
  git('switch', '-q', '-c', 'live');
  assert.match(good(['--dry-run']), /would be v1\.0\.0\./);
});

test('it works from a folder inside the project', () => {
  const { git, good, work } = project();
  git('switch', '-q', '-c', 'qa/december');
  mkdirSync(join(work, 'src/deep'), { recursive: true });
  assert.match(good(['--dry-run'], {}, join(work, 'src/deep')), /would be qa\/v1\.0\.0-1/);
});

test('a delivery is refused before it can do harm', () => {
  const { git, commit, push, bad, good, write, locks, tags } = project();
  git('switch', '-q', '-c', 'qa/december');
  commit('feat: dark mode');
  bad([], /Pull or push first/);
  push();
  write('new.txt', 'x');
  bad([], /Commit your changes first/);
  execFileSync('rm', [join(git('rev-parse', '--show-toplevel'), 'new.txt')]);
  bad(['production'], /only from the production branch/);
  bad([], /Nothing was published/, { FAIL: '1' });
  assert.equal(locks(), '', 'a failure opens the lock');
  assert.doesNotMatch(tags(), /qa\/v/);
  assert.match(good([]), /Published qa\/v1\.0\.0-2/);
  bad([], /published already as qa\/v1\.0\.0-2/);
  assert.equal(locks(), '');
});

test('files from an earlier step do not stop a delivery on GitHub', () => {
  const { git, push, good, bad, write } = project();
  git('switch', '-q', '-c', 'qa/december');
  push();
  write('package-lock.json', '{}');
  bad([], /Commit your changes first\.\n\?\? package-lock\.json/);
  assert.match(good([], { CI: 'true' }), /changed these files:\n\?\? package-lock\.json(.|\n)*Published qa\/v1\.0\.0-1/);
});

test('many deliveries of the same commit publish once', async () => {
  const { git, commit, push, copy, start, env, tags, locks } = project();
  git('switch', '-q', '-c', 'qa/december');
  commit('feat: dark mode');
  push();
  const all = ['a', 'b', 'c'].map(copy);
  for (const cwd of all) execFileSync('git', ['switch', '-q', 'qa/december'], { cwd, env, stdio: 'pipe' });
  const results = await Promise.allSettled(all.map(cwd => start([], { UPLOAD: '1' }, cwd)));
  const winners = results.filter(it => it.status === 'fulfilled');
  assert.equal(winners.length, 1);
  assert.equal(tags().match(/refs\/tags\/qa\//g).length, 1);
  assert.equal(readFileSync(join(all[results.indexOf(winners[0])], 'app.txt'), 'utf8'), '1.0.0 1');
  assert.equal(locks(), '');
});

test('deliveries to different targets at the same moment get different build numbers', async () => {
  const { copy, start, tags } = project();
  const targets = ['dev', 'qa', 'uat'];
  await Promise.all(targets.map(target => start([target], {}, copy(target))));
  const builds = targets.map(target => Number(tags().match(new RegExp(`refs/tags/${target}/v1\\.0\\.0-(\\d+)`))[1]));
  assert.deepEqual(builds.sort(), [1, 2, 3]);
});

test('a pull delivers only when a person turned it on', () => {
  const { git, commit, push, good, tags } = project();
  git('switch', '-q', '-c', 'qa/december');
  commit('feat: dark mode');
  push();
  assert.equal(good(['after-pull']), '');
  git('config', 'delivery.afterPull', 'true');
  commit('fix: only on this computer');
  assert.equal(good(['after-pull']), '');
  push();
  good(['after-pull'], { GIT_DIR: join(git('rev-parse', '--show-toplevel'), '.git') });
  assert.match(tags(), /qa\/v1\.0\.0-1/);
});
