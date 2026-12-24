// Makes small Git projects in a temporary folder, with a stand-in for GitHub. No test uses the internet.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after } from 'node:test';
import { promisify } from 'node:util';

export const rel = join(import.meta.dirname, '../bin/rel.mjs');
const root = mkdtempSync(join(tmpdir(), 'rel-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

// A hook sets GIT_ variables, and with them these tests would change the real project.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'CI'));
Object.assign(env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' });
for (const who of ['AUTHOR', 'COMMITTER']) Object.assign(env, { [`GIT_${who}_NAME`]: 'Test', [`GIT_${who}_EMAIL`]: 'test@example.invalid' });

// This gh keeps the releases in a folder, and makes the tag at the end, as GitHub does.
const gh = home => `#!${process.execPath}
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const [, command, tag, ...words] = process.argv.slice(2);
const folder = path.join(${JSON.stringify(home)}, 'releases', encodeURIComponent(tag));
const option = name => words[words.indexOf(name) + 1];
if (command === 'create') {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(folder + '.json', JSON.stringify({ name: option('--title'), assets: [{ name: path.basename(words[0]) }] }));
  fs.copyFileSync(words[0], path.join(folder, path.basename(words[0])));
  execFileSync('sleep', [process.env.UPLOAD ?? '0']);
  execFileSync('git', ['push', '-q', '--no-verify', 'origin', option('--target') + ':refs/tags/' + tag]);
}
if (command === 'view') console.log(fs.readFileSync(folder + '.json', 'utf8'));
if (command === 'download') fs.copyFileSync(path.join(folder, option('--pattern')), path.join(option('--dir'), option('--pattern')));
`;

export const appSettings = {
  targets: ['dev', 'qa', 'uat'],
  branches: { develop: 'dev', master: 'production' },
  versionFile: 'package.json',
  test: 'node -e "process.exit(Number(process.env.FAIL ?? 0))"',
  build: `node -e "fs.writeFileSync('app.txt', process.env.VERSION + ' ' + process.env.BUILD)"`,
  file: 'app.txt',
};

let count = 0;
export function project({ settings = appSettings, files = {} } = {}) {
  const home = join(root, String(++count));
  const work = join(home, 'work');
  mkdirSync(join(home, 'bin'), { recursive: true });
  mkdirSync(join(home, 'server'));
  writeFileSync(join(home, 'bin/gh'), gh(home));
  chmodSync(join(home, 'bin/gh'), 0o755);
  const at = (folder, ...words) => execFileSync('git', words, { cwd: folder, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  at(home, 'init', '-q', '--bare', '-b', 'master', 'origin.git');
  at(home, 'clone', '-q', 'origin.git', 'work');
  const all = { 'package.json': '{\n  "name": "test",\n  "version": "1.0.0"\n}\n', '.gitignore': 'app.txt\n', ...files };
  if (settings) all['delivery.json'] = JSON.stringify(settings);
  const write = (name, text) => {
    mkdirSync(join(work, name, '..'), { recursive: true });
    writeFileSync(join(work, name), text);
  };
  for (const [name, text] of Object.entries(all)) if (text !== null) write(name, text);
  const git = (...words) => at(work, ...words);
  git('checkout', '-q', '-B', 'master');
  git('add', '.');
  git('commit', '-q', '-m', 'First');
  git('push', '-q', '-u', 'origin', 'master');

  const commit = (...text) => git('commit', '-q', '--allow-empty', ...text.flatMap(part => ['-m', part]));
  const push = () => git('push', '-q', '-u', 'origin', 'HEAD');
  const tag = name => {
    git('tag', name);
    git('push', '-q', 'origin', `refs/tags/${name}`);
  };
  const more = { ...env, PATH: join(home, 'bin') + delimiter + env.PATH, SERVER: join(home, 'server') };
  const run = (words, extra = {}, cwd = work) => spawnSync(process.execPath, [rel, ...words], { cwd, encoding: 'utf8', env: { ...more, ...extra } });
  const start = (words, extra = {}, cwd = work) => promisify(execFile)(process.execPath, [rel, ...words], { cwd, env: { ...more, ...extra } });
  const good = (words, extra, cwd) => {
    const it = run(words, extra, cwd);
    assert.equal(it.status, 0, it.stderr);
    return it.stdout.trim();
  };
  const bad = (words, message, extra, cwd) => {
    const it = run(words, extra, cwd);
    assert.equal(it.status, 1, it.stdout);
    assert.match(it.stderr, message);
    return it.stderr;
  };
  const copy = name => {
    at(home, 'clone', '-q', 'origin.git', name);
    return join(home, name);
  };
  const read = name => (existsSync(join(work, name)) ? readFileSync(join(work, name), 'utf8') : undefined);
  const server = target => {
    const file = join(home, 'server', target);
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  };
  const locks = () => git('ls-remote', 'origin', 'refs/deliveries/*', 'refs/deploys/*');
  const tags = () => git('ls-remote', '--tags', 'origin');
  return { home, work, env: more, git, commit, push, tag, run, start, good, bad, copy, read, write, server, locks, tags };
}
