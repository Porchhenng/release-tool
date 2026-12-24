import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import * as rule from './rule.mjs';
import { settings } from './settings.mjs';

// Runs the deploy command of a target. A target without one is finished when it is published.
export async function deploy({ target, tag, version, build, file, onlyNewest = false }) {
  const command = settings.deploy?.[target];
  if (!command) return;
  const again = `${tag} is published, but it is not running on ${target}. To try again, run: rel deploy ${tag}`;
  let lock;
  try {
    lock = await rule.closeServerLock(target);
  } catch (error) {
    throw new Error(`${again}\n${error.message}`);
  }
  try {
    // A slow delivery must not replace a newer version that was faster.
    const newest = rule.versionsOf(target, rule.allTags()).at(-1)?.name;
    if (onlyNewest && newest !== tag) {
      console.log(`${tag} does not go to ${target}, because ${newest} is newer.`);
      return;
    }
    const env = { ...process.env, VERSION: version, BUILD: String(build), TARGET: target, TAG: tag, FILE: resolve(file) };
    try {
      execSync(command, { env, stdio: 'inherit' });
    } catch {
      throw new Error(`The deploy command failed. ${again}`);
    }
    console.log(`Running on ${target}: ${tag}`);
  } finally {
    rule.openLock(lock);
  }
}

const gh = (...words) => execFileSync('gh', words, { encoding: 'utf8', timeout: 10 * 60 * 1000 });

export async function deployAgain(tag) {
  if (!tag) throw new Error('Name the version, such as: rel deploy qa/v1.4.0-6');
  const [, first, version, number] = tag.match(/^(?:([a-z][a-z0-9-]*)\/)?v(\d+\.\d+\.\d+)(?:-(\d+))?$/) ?? [];
  if (!version || Boolean(first) !== Boolean(number)) throw new Error(`${tag} is not the name of a version.`);
  const target = first ?? 'production';
  if (!settings.deploy?.[target]) throw new Error(`delivery.json has no deploy command for ${target}.`);

  const known = rule.versionsOf(target, rule.allTags()).map(it => it.name);
  if (!known.includes(tag)) {
    const newest = known.slice(-5).reverse().join(', ') || 'none';
    throw new Error(`There is no version ${tag}. The newest ones for ${target} are: ${newest}`);
  }

  const release = JSON.parse(gh('release', 'view', tag, '--json', 'name,assets'));
  const files = release.assets.map(it => it.name);
  // The name of the file can be different in an old version.
  const file = files.includes(basename(settings.file)) ? basename(settings.file) : files.length === 1 ? files[0] : undefined;
  if (!file) throw new Error(`${tag} has no file ${basename(settings.file)} on GitHub.`);

  const folder = mkdtempSync(join(tmpdir(), 'rel-'));
  try {
    gh('release', 'download', tag, '--pattern', file, '--dir', folder);
    const build = number ?? release.name.match(/, build (\d+)$/)?.[1] ?? '';
    await deploy({ target, tag, version, build, file: join(folder, file) });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
