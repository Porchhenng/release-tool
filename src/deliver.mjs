import { execFileSync, execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { deploy } from './deploy.mjs';
import * as rule from './rule.mjs';
import { settings } from './settings.mjs';

const { git, online } = rule;

export async function deliver(chosen, typed, dryRun) {
  let name;
  try {
    const branch = git('branch', '--show-current');
    const target = chosen ?? rule.targetOf(branch);
    if (!target) throw new Error(`The branch ${branch} does not belong to a target. Name one, such as: rel ${settings.targets[0]}`);
    if (target === 'production' && rule.targetOf(branch) !== 'production') {
      throw new Error('A production version comes only from the production branch.');
    }
    // This finds a wrong target or version before the delivery uses up a number.
    rule.nameOf(target, typed ?? '1.0.0', 1);
    if (dryRun) return tryOut(target, typed, branch);

    const changes = git('status', '--porcelain');
    // On the Git server nobody edits files. A step before this one made them, such as the install of packages.
    if (changes && !process.env.CI) throw new Error(`Commit your changes first.\n${changes}`);
    if (changes) console.log(`The steps before the delivery changed these files:\n${changes}`);
    // On the Git server, a newer merge has its own delivery. A person must have the newest commit.
    if (!process.env.CI) {
      const [newest] = online('ls-remote', 'origin', `refs/heads/${branch}`).split('\t');
      if (newest !== git('rev-parse', 'HEAD')) throw new Error(`Your ${branch} is not the same as on the server. Pull or push first.`);
    }

    const lock = rule.closeLock(target);
    try {
      const existing = rule.publishedName(target, typed);
      if (existing) {
        const again = settings.deploy?.[target] ? ` To put it on its server again, run: rel deploy ${existing}` : '';
        throw new Error(`This code is published already as ${existing}.${again}`);
      }
      const version = typed ?? rule.nextVersion();
      const build = rule.claimBuild();
      const tag = rule.nameOf(target, version, build);
      make(tag, branch, version, build);
      publish(tag, target, branch, build);
      name = tag;
      console.log(`Published ${tag}`);
      await deploy({ target, tag, version, build, file: settings.file, onlyNewest: true });
    } finally {
      rule.openLock(lock);
    }
  } catch (error) {
    if (name) throw error;
    throw new Error(`Nothing was published. ${error.message}`);
  }
}

function tryOut(target, typed, branch) {
  const version = typed ?? rule.nextVersion();
  const build = rule.nextBuild();
  const tag = rule.nameOf(target, version, build);
  make(tag, branch, version, build);
  console.log(`Dry run: nothing was published. The name would be ${tag}.`);
  const command = settings.deploy?.[target];
  if (command) console.log(`The deploy command would be: ${command}`);
}

function make(tag, branch, version, build) {
  console.log(`Preparing ${tag} from ${branch}`);
  // The test and build commands read VERSION and BUILD, and put them inside the product.
  const env = { ...process.env, VERSION: version, BUILD: String(build) };
  rmSync(settings.file, { force: true });
  execSync(settings.test, { env, stdio: 'inherit' });
  execSync(settings.build, { env, stdio: 'inherit' });
  if (!existsSync(settings.file)) throw new Error(`The build did not make ${settings.file}.`);
}

function publish(tag, target, branch, build) {
  const before = rule.previousName(target);
  const words = ['release', 'create', tag, settings.file, '--target', git('rev-parse', 'HEAD'), '--generate-notes'];
  // The title keeps the build number of a production version, because its name does not have it.
  words.push('--title', target === 'production' ? `${tag}, build ${build}` : `${tag} from ${branch}`);
  if (before) words.push('--notes-start-tag', before);
  if (target !== 'production') words.push('--prerelease');
  execFileSync('gh', words, { stdio: 'inherit', timeout: 10 * 60 * 1000 });
}
