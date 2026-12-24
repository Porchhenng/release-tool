import { execFileSync } from 'node:child_process';

export function goToProject() {
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    throw new Error('This folder is not in a Git project.');
  }
  process.chdir(root);
}
