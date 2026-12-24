// Delivers after a pull. It does nothing until a person turns it on for their own copy:
//   git config delivery.afterPull true
import { spawnSync } from 'node:child_process';

const git = (...words) => spawnSync('git', words, { encoding: 'utf8' }).stdout.trim();

export async function afterPull(program) {
  if (git('config', '--type=bool', 'delivery.afterPull') !== 'true') return;
  // A merge that you make on this computer is not on the server yet, so it is not a pull.
  if (git('rev-parse', 'HEAD') !== git('rev-parse', '@{upstream}')) return;
  const { targetOf } = await import('./rule.mjs');
  if (!targetOf(git('branch', '--show-current'))) return;
  // Git gives a hook its own GIT_ variables, and they confuse other tools.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  process.exitCode = spawnSync(process.execPath, [program], { env, stdio: 'inherit' }).status ?? 1;
}
