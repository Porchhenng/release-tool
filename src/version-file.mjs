import { existsSync, readFileSync } from 'node:fs';

// This finds the version in package.json, pubspec.yaml, pyproject.toml, Cargo.toml and similar files.
export function versionIn(file) {
  if (!existsSync(file)) return undefined;
  return readFileSync(file, 'utf8').match(/(?:^|[{,])\s*"?version"?\s*[:=]\s*"?(\d+\.\d+\.\d+)/m)?.[1];
}
