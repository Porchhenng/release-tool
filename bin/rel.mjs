#!/usr/bin/env node
const help = `rel names, tests, builds, publishes and deploys one version.

  rel init              set up this project, once
  rel init --github     also let GitHub deliver after each merge
  rel                   deliver this branch
  rel --dry-run         test and build, but publish nothing
  rel qa                deliver for a target that you name
  rel qa 2.0.0          with a version that you choose, as an exception
  rel deploy TAG        put an existing version on its server again

For scripts:

  rel version           show the next version
  rel build-number      show the next build number, but do not use it up
  rel target BRANCH     show the target of a branch. Without a name, it uses the current branch
  rel title TEXT BRANCH refuse a pull request title that gives no version
  rel after-pull        deliver after a pull, if delivery.afterPull is on`;

const words = process.argv.slice(2);
const options = words.filter(word => word.startsWith('-'));
const [command, ...rest] = words.filter(word => !word.startsWith('-'));
const dryRun = options.includes('--dry-run');

// Control-C stops the test, the build or the deploy, and then this program can still open its locks.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {});

try {
  if (command === 'help' || options.includes('--help') || options.includes('-h')) {
    console.log(help);
  } else {
    const unknown = options.find(option => option !== '--dry-run' && !(option === '--github' && command === 'init'));
    if (unknown) throw new Error(`There is no option ${unknown}. To see all of them, run: rel --help`);
    const commands = {
      init: async () => (await import('../src/init.mjs')).init({ github: options.includes('--github') }),
      deploy: async tag => (await import('../src/deploy.mjs')).deployAgain(tag),
      version: async () => console.log((await import('../src/rule.mjs')).nextVersion()),
      'build-number': async () => console.log((await import('../src/rule.mjs')).nextBuild()),
      target: async branch => console.log((await import('../src/rule.mjs')).showTarget(branch)),
      title: async (text, branch) => console.log((await import('../src/rule.mjs')).checkTitle(text, branch)),
      'after-pull': async () => (await import('../src/after-pull.mjs')).afterPull(import.meta.filename),
    };
    const own = Object.hasOwn(commands, command ?? '');
    if (own && dryRun) throw new Error(`"rel ${command}" has no dry run.`);
    if (own) await commands[command](...rest);
    else await (await import('../src/deliver.mjs')).deliver(command, rest[0]?.replace(/^v/, ''), dryRun);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
