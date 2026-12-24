# rel

`rel` names, tests, builds and publishes a version of your project with one command. For a website or backend, it also puts that version on your server.

`rel` and `release-tool` are working names. The tool is not on npm yet.

## Install it on this computer

You need Node 22 or newer, Git, and the GitHub command `gh`. In this folder, run:

```sh
npm link
```

To remove it again, run `npm uninstall -g release-tool`.

## Set up a project

1. In the project, run `rel init`. It writes `delivery.json` and the GitHub checks, and it does not overwrite your files.
2. Read `delivery.json`, and correct what is wrong.
3. Run `rel qa --dry-run`. It tests and builds, but publishes nothing.
4. Follow the other steps that `rel init` showed.

## Release a version

1. Start the title of each pull request with a type, such as `feat: dark mode` or `fix: login button`. The titles give the version.
2. Merge it into the branch of a target, such as `develop` or `qa/december`.
3. Run:

   ```sh
   git switch qa/december
   git pull
   rel
   ```

The last line shows the name, such as `Published qa/v1.4.0-6`.

## Put a version on a server

Add a command for each target to `delivery.json`:

```json
"deploy": {
  "qa": "./deploy.sh qa",
  "production": "./deploy.sh production"
}
```

The command runs after the version is published. It gets these variables:

| Variable | Example |
|---|---|
| `FILE` | The full path of the built file |
| `TAG` | `qa/v1.4.0-6` |
| `TARGET` | `qa` |
| `VERSION` | `1.4.0` |
| `BUILD` | `6` |

If the build command zips a folder such as `dist`, the zip contains that folder. The website is then in `dist` after you unzip it.

Never write a password in `delivery.json`, because that file is in Git. Let the command read it from the environment.

To repeat a failed deploy, or to go back to an older version, name the version:

```sh
rel deploy qa/v1.3.2-4
```

This uses the old file from GitHub, but the deploy command of your current code.

## Settings in `delivery.json`

| Setting | Meaning |
|---|---|
| `targets` | Who gets test versions. The first word of a branch, such as `qa/december`, gives the target |
| `branches` | The single branches, for `dev` and `production` |
| `versionFile` | The file with the first version, such as `package.json` |
| `firstVersion` | The first version, for a project without such a file |
| `test`, `build` | Your commands. They get `VERSION` and `BUILD` |
| `file` | The one file that the build makes |
| `deploy` | Optional. One command for each target that has a server |

After the first production version, the Git tag counts, and `versionFile` and `firstVersion` are not used.

## Deliver after each pull

Let your hook tool run `rel after-pull` after a merge. It does nothing until you turn it on for your own copy: `git config delivery.afterPull true`.

## Limits

- It publishes only to GitHub releases.
- It gives one version to the whole repo, not one to each app in it.
- It does not upload to TestFlight, the App Store or Google Play.
- GitHub cannot start a delivery yet, because the tool is not on npm.
- Windows is not tested.

## Tests

```sh
npm test
```
