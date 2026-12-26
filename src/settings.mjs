// Finds the project and reads its delivery.json. Every command except init needs this file.
import { existsSync, readFileSync } from 'node:fs';
import { goToProject } from './project.mjs';

const text = value => typeof value === 'string' && value.trim() !== '';
const usedNames = ['production', 'build', 'feature', 'hotfix', 'init', 'deploy', 'version', 'build-number', 'target', 'title', 'after-pull', 'help'];

function problemWith(it) {
  if (!Array.isArray(it.targets) || !it.targets.length) return '"targets" must be a list, such as ["dev", "qa"].';
  const wrong = it.targets.find(name => !/^[a-z][a-z0-9-]*$/.test(name) || usedNames.includes(name));
  if (wrong !== undefined) return `"${wrong}" cannot be the name of a target.`;
  const known = [...it.targets, 'production'];
  if (typeof it.branches !== 'object' || !it.branches) return '"branches" must name the branch of each single target.';
  const lost = Object.values(it.branches).find(target => !known.includes(target));
  if (lost !== undefined) return `"branches" uses the target "${lost}", which is not in "targets".`;
  for (const key of ['test', 'build', 'file']) if (!text(it[key])) return `"${key}" is missing.`;
  const open = ['test', 'build', 'file'].find(key => it[key].startsWith('FILL IN'));
  if (open) return `Fill in "${open}" first.`;
  if (it.firstVersion !== undefined && !/^\d+\.\d+\.\d+$/.test(it.firstVersion)) return '"firstVersion" must look like 1.0.0.';
  for (const [target, command] of Object.entries(it.deploy ?? {})) {
    if (!known.includes(target)) return `"deploy" uses the target "${target}", which is not in "targets".`;
    if (!text(command)) return `The deploy command of "${target}" is empty.`;
  }
}

function read() {
  goToProject();
  if (!existsSync('delivery.json')) throw new Error('This project has no delivery.json. To make one, run: rel init');
  let settings;
  try {
    settings = JSON.parse(readFileSync('delivery.json', 'utf8'));
  } catch (error) {
    throw new Error(`delivery.json is not correct JSON. ${error.message}`);
  }
  const problem = problemWith(settings);
  if (problem) throw new Error(`delivery.json: ${problem}`);
  return settings;
}

export const settings = read();
