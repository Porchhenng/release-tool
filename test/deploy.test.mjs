import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { appSettings, project } from './helper.mjs';

// The server is a folder. Each target has one file, with the version that runs there.
const command = `node -e "
  if (process.env.BROKEN) process.exit(1);
  const e = process.env, lock = e.SERVER + '/busy-' + e.TARGET;
  fs.mkdirSync(lock);
  setTimeout(() => {
    fs.writeFileSync(e.SERVER + '/' + e.TARGET, [e.TAG, e.VERSION, e.BUILD, fs.readFileSync(e.FILE, 'utf8')].join('|'));
    fs.rmdirSync(lock);
  }, Number(e.SLOW ?? 0));
"`.replaceAll('\n', ' ');
const settings = { ...appSettings, deploy: { qa: command, production: command } };

function round() {
  const it = project({ settings });
  it.git('switch', '-q', '-c', 'qa/december');
  it.commit('feat: dark mode');
  it.push();
  return it;
}

test('a version runs on its server after it is published', () => {
  const { good, server, locks } = round();
  assert.match(good(['--dry-run']), /The deploy command would be: node/);
  assert.equal(server('qa'), undefined);
  assert.match(good([]), /Published qa\/v1\.0\.0-1\n(.*\n)*Running on qa: qa\/v1\.0\.0-1/);
  assert.equal(server('qa'), 'qa/v1.0.0-1|1.0.0|1|1.0.0 1');
  assert.equal(locks(), '');
  assert.doesNotMatch(good(['uat']), /Running/);
});

test('a failed deploy keeps the version, and can run again', () => {
  const { bad, good, server, locks, tags } = round();
  const message = bad([], /The deploy command failed\. qa\/v1\.0\.0-1 is published, but it is not running on qa/, { BROKEN: '1' });
  assert.doesNotMatch(message, /Nothing was published/);
  assert.match(tags(), /qa\/v1\.0\.0-1/);
  assert.equal(locks(), '');
  bad([], /To put it on its server again, run: rel deploy qa\/v1\.0\.0-1/);
  good(['deploy', 'qa/v1.0.0-1']);
  assert.equal(server('qa'), 'qa/v1.0.0-1|1.0.0|1|1.0.0 1');
});

test('an older version can come back, with exactly its old file', () => {
  const { good, bad, commit, push, git, server, locks } = round();
  good([]);
  commit('fix: one');
  push();
  good([]);
  assert.match(server('qa'), /^qa\/v1\.0\.0-2/);
  good(['deploy', 'qa/v1.0.0-1']);
  assert.equal(server('qa'), 'qa/v1.0.0-1|1.0.0|1|1.0.0 1');

  git('switch', '-q', 'master');
  git('merge', '-q', '--no-ff', 'qa/december', '-m', 'Merge', '-m', 'Release December');
  push();
  good([]);
  good(['deploy', 'v1.0.0']);
  assert.equal(server('production'), 'v1.0.0|1.0.0|3|1.0.0 3');

  bad(['deploy', 'qa/v9.9.9-1'], /There is no version qa\/v9\.9\.9-1\. The newest ones for qa are: qa\/v1\.0\.0-2, qa\/v1\.0\.0-1/);
  bad(['deploy', 'uat/v1.0.0-1'], /no deploy command for uat/);
  for (const name of ['v1.0.0-1', 'qa/v1.0.0', 'production', 'qa/v1.0.0-1;ls']) bad(['deploy', name], /is not the name of a version/);
  bad(['deploy'], /Name the version/);
  assert.equal(locks(), '');
});

test('two deploys to one target run one after the other, and the newest version stays', async () => {
  const { copy, start, env, commit, push, server, locks } = round();
  const first = copy('first');
  execFileSync('git', ['switch', '-q', 'qa/december'], { cwd: first, env, stdio: 'pipe' });
  const slow = start([], { SLOW: '4000', CI: '1' }, first);
  await new Promise(done => setTimeout(done, 1500));
  commit('fix: one');
  push();
  const quick = start([]);
  // The server folder refuses two deploys at once, so both must succeed one by one.
  const results = await Promise.all([slow, quick]);
  assert.ok(results.some(it => /Waiting for another deploy/.test(it.stdout)), results.map(it => it.stdout).join('---'));
  assert.match(server('qa'), /^qa\/v1\.0\.0-2/);
  assert.equal(locks(), '');
});

test('a slow delivery does not replace a newer version', async () => {
  const { copy, start, env, commit, push, server } = round();
  const first = copy('first');
  execFileSync('git', ['switch', '-q', 'qa/december'], { cwd: first, env, stdio: 'pipe' });
  const slow = start([], { UPLOAD: '6', CI: '1' }, first);
  await new Promise(done => setTimeout(done, 2000));
  commit('fix: one');
  push();
  await start([]);
  assert.match((await slow).stdout, /does not go to qa, because qa\/v1\.0\.0-2 is newer/);
  assert.match(server('qa'), /^qa\/v1\.0\.0-2/);
});

test('a lock that stays closed stops the wait, and the message says how to open it', () => {
  const { bad, git, tags } = round();
  git('push', '-q', 'origin', 'HEAD:refs/deploys/qa');
  bad([], /is published, but it is not running on qa(.|\n)*git push --no-verify origin :refs\/deploys\/qa/, { REL_WAIT: '1' });
  assert.match(tags(), /qa\/v1\.0\.0-1/);
});
