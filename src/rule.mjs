// The naming rule and the locks. Everything that needs a name, a version or a number calls this file.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { settings } from './settings.mjs';
import { versionIn } from './version-file.mjs';

const types = 'feat|fix|perf|refactor|docs|test|build|ci|chore|style|revert';
const goodTitle = new RegExp(String.raw`^(${types})(\([^()]+\))?(!)?: \S`);
const productionTag = /^v\d+\.\d+\.\d+$/;
const anyBuild = /^(?:build\/|[^/]+\/v\d+\.\d+\.\d+-)(\d+)$/;

// ---------- Git ----------

export const git = (...words) =>
  execFileSync('git', words, { encoding: 'utf8', maxBuffer: 1e8 }).trim();

// Git waits forever for a connection that died, so each network step has a time limit.
const seconds = Number(process.env.REL_TIMEOUT ?? 30);
const send = (...words) =>
  spawnSync('git', words, {
    encoding: 'utf8',
    timeout: seconds * 1000,
    killSignal: 'SIGKILL',
    maxBuffer: 1e8,
  });

export function online(...words) {
  let last;
  for (let i = 0; i < 3; i++) {
    last = send(...words);
    if (last.status === 0) return last.stdout.trim();
  }
  throw new Error(`The Git server did not answer well. ${last.stderr.trim()}`);
}

// Every tag on the server, with the commit that it marks.
export function allTags() {
  const found = new Map();
  for (const line of online('ls-remote', '--tags', 'origin').split('\n').filter(Boolean)) {
    const [commit, ref] = line.split('\t');
    // An annotated tag has a second line that ends in ^{}, and only that line has the commit.
    found.set(ref.replace('refs/tags/', '').replace('^{}', ''), commit);
  }
  return [...found].map(([name, commit]) => ({ name, commit }));
}

// ---------- Target ----------

export function targetOf(branch) {
  if (Object.hasOwn(settings.branches, branch)) return settings.branches[branch];
  const slash = branch.indexOf('/');
  const first = branch.slice(0, slash);
  return slash > 0 && settings.targets.includes(first) ? first : undefined;
}

export function showTarget(branch = git('branch', '--show-current')) {
  const target = targetOf(branch);
  if (target) return target;
  throw new Error(branch ? `The branch ${branch} does not belong to a target.` : 'You are not on a branch. Name one, such as: rel target develop');
}

// ---------- Version ----------

const parts = name => name.replace(/^v/, '').split('.').map(Number);
const byVersion = (a, b) => parts(a.name).reduce((sum, part, i) => sum || part - parts(b.name)[i], 0);
const buildOf = tag => Number(tag.name.match(anyBuild)?.[1] ?? 0);

// All versions of one target, from the oldest to the newest.
export function versionsOf(target, tags) {
  if (target === 'production') return tags.filter(tag => productionTag.test(tag.name)).sort(byVersion);
  return tags
    .filter(tag => tag.name.startsWith(`${target}/v`) && anyBuild.test(tag.name))
    .sort((a, b) => buildOf(a) - buildOf(b));
}

export function nextVersion() {
  const last = versionsOf('production', allTags()).at(-1);
  if (!last) {
    const first = settings.versionFile ? versionIn(settings.versionFile) : settings.firstVersion;
    if (first) return first;
    throw new Error(
      settings.versionFile
        ? `There is no version such as 1.0.0 in ${settings.versionFile}.`
        : 'Add the first version to delivery.json, such as: "firstVersion": "1.0.0"',
    );
  }
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    throw new Error('This copy has only a part of the Git history.');
  }
  online('fetch', '-q', '--no-tags', 'origin', `refs/tags/${last.name}`);

  let step = 'fix';
  const log = git('log', '-z', '--format=%P%n%B', `${last.commit}..HEAD`);
  for (const entry of log.split('\0').filter(Boolean)) {
    const [parents, subject, ...body] = entry.split('\n');
    // GitHub writes the title of the pull request into the body of a merge commit.
    const title = parents.includes(' ') ? (body.find(line => line.trim()) ?? '') : subject;
    const [, type, , mark] = title.match(goodTitle) ?? [];
    if (mark || body.some(line => line.startsWith('BREAKING CHANGE: '))) step = 'breaking';
    else if (type === 'feat' && step === 'fix') step = 'feat';
  }
  const [major, minor, patch] = parts(last.name);
  if (step === 'breaking') return `${major + 1}.0.0`;
  if (step === 'feat') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

// ---------- Build number and lock ----------

// Git makes a ref only if it does not exist yet, so of two computers only one can make it.
function makeRef(ref) {
  // The claim points to a commit that the server has already, so no code is sent.
  online('fetch', '-q', '--no-tags', 'origin', 'HEAD');
  const text = [
    `object ${git('rev-parse', 'FETCH_HEAD')}`,
    'type commit',
    `tag ${ref.split('/').slice(2).join('/')}`,
    `tagger delivery <delivery@example.invalid> ${Math.floor(Date.now() / 1000)} +0000`,
    '',
    // Without random text, Git reports success to a second computer that sends an equal tag.
    randomBytes(16).toString('hex'),
    '',
  ].join('\n');
  const object = execFileSync('git', ['mktag'], { input: text, encoding: 'utf8' }).trim();
  let push;
  for (let i = 0; i < 3; i++) {
    // A claim sends no code, so it does not need the checks of the push hook.
    push = send('push', '-q', '--no-verify', 'origin', `${object}:${ref}`);
    if (push.status === 0) return object;
    // The answer can be lost after the server made the ref, so look at whose it is.
    const [owner] = online('ls-remote', 'origin', ref).split('\t');
    if (owner) return owner === object ? object : undefined;
  }
  throw new Error(`${ref} could not be made. ${push.stderr.trim()}`);
}

export const nextBuild = () => Math.max(0, ...allTags().map(buildOf)) + 1;

export function claimBuild() {
  const first = nextBuild();
  for (let build = first; build < first + 50; build++) {
    if (makeRef(`refs/tags/build/${build}`)) return build;
  }
  throw new Error('There was no free build number after 50 tries.');
}

// Lets only one delivery of this commit for this target run.
export function closeLock(target) {
  const ref = `refs/deliveries/${target}/${git('rev-parse', 'HEAD')}`;
  const object = makeRef(ref);
  if (object) return { ref, object };
  throw new Error(
    `Another delivery of this code for ${target} is running. ` +
      `If it stopped without an end, run: git push --no-verify origin :${ref}`,
  );
}

// Lets only one version at a time go to the server of a target. The next one waits.
export async function closeServerLock(target) {
  const ref = `refs/deploys/${target}`;
  const end = Date.now() + Number(process.env.REL_WAIT ?? 600) * 1000;
  for (let told = false; ; told = true) {
    const object = makeRef(ref);
    if (object) return { ref, object };
    const help = `If it stopped without an end, run: git push --no-verify origin :${ref}`;
    if (Date.now() >= end) throw new Error(`Another deploy to ${target} is still running. ${help}`);
    if (!told) console.log(`Waiting for another deploy to ${target}. ${help}`);
    await new Promise(done => setTimeout(done, 3000));
  }
}

export function openLock({ ref, object }) {
  for (let i = 0; i < 3; i++) {
    // The lease makes sure that this opens only our own lock.
    send('push', '-q', '--no-verify', `--force-with-lease=${ref}:${object}`, 'origin', `:${ref}`);
    const [owner] = online('ls-remote', 'origin', ref).split('\t');
    if (owner !== object) return;
  }
  throw new Error(`The lock is still closed. To open it, run: git push --no-verify origin :${ref}`);
}

// ---------- Names ----------

export function nameOf(target, version, build) {
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error(`The version must look like 1.4.0, but it is '${version}'.`);
  if (target === 'production') return `v${version}`;
  if (!settings.targets.includes(target)) {
    throw new Error(
      `The target must be one of these: ${settings.targets.join(', ')}. It is '${target}'.`,
    );
  }
  return `${target}/v${version}-${build}`;
}

// The name that this commit has already for this target.
// A typed version can give it a second name.
export function publishedName(target, typed) {
  const head = git('rev-parse', 'HEAD');
  return versionsOf(target, allTags())
    .filter(tag => tag.commit === head)
    .filter(tag => !typed || target === 'production' || tag.name.startsWith(`${target}/v${typed}-`))
    .at(-1)?.name;
}

// The version before this one, for the release notes.
export function previousName(target) {
  const tags = allTags();
  return (versionsOf(target, tags).at(-1) ?? versionsOf('production', tags).at(-1))?.name;
}

export function checkTitle(title = '', branch = '') {
  if (targetOf(branch) || goodTitle.test(title)) return 'The title is good.';
  throw new Error(
    `Start the title with a type, such as "feat: dark mode". The types are ${types.replaceAll('|', ', ')}.`,
  );
}
