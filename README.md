# rel

`rel` names, tests, builds and publishes a version of your project with one command. For a website or backend, it also puts that version on your server.

It works with npm, Flutter and Python projects. For another language, you write the commands yourself.

## How it works

![rel reads delivery.json, runs the commands of the project, and works with GitHub and your server](docs/diagrams/architecture.svg)

1. You merge a pull request with a title such as `feat: dark mode`.
2. `rel` reads the branch and the titles, and makes the name, such as `qa/v1.4.0-6`.
3. It tests and builds the project with the project's own commands.
4. It publishes the built file on GitHub Releases.
5. If the target has a deploy command, `rel` runs it, and your server gets the new version.

This is one delivery in detail:

![rel checks the code, makes the name, tests, builds, publishes and deploys](docs/diagrams/delivery.svg)

## Install it

`rel` is not on npm. You install it from this repo.

You need Node 22 or newer, Git, the GitHub command `gh`, and access to this repo. Run:

```sh
gh repo clone Porchhenng/release-tool
cd release-tool
npm link
```

To update it, run `git pull` in that folder.

To remove it again, run `npm uninstall -g release-tool`.

## Set up a project

For every step with its result, read [docs/new-project.md](docs/new-project.md). In short:

1. In the project, run `rel init`. It asks for the names of your branches, and it writes `delivery.json` and the GitHub checks, and it does not overwrite your files.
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

## Let GitHub deliver after each merge

1. Run `rel init --github`. You can do this later too, in a project that uses `rel` already.
2. Commit the new file `.github/workflows/deliver.yml` to your branch for new work, such as `develop`.
3. If a deploy command needs a password, save it as a secret of the repo, and add it to the last step of that file.

From then on, each push to the branch of a target delivers. A push to the production branch publishes a production version.

This works only in private repos of the owner of this repo. GitHub does not let a public repo use a tool from a private one. The workflow uses the newest code on the `main` branch of this repo, so test a change before you push it.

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

For a backend such as NestJS, the zip also contains `package.json` and the lock file. The server unzips the file, runs `npm ci --omit=dev`, and starts the app, for example with `node dist/main.js`.

Never write a password in `delivery.json`, because that file is in Git. Let the command read it from the environment.

To repeat a failed deploy, or to go back to an older version, name the version:

```sh
rel deploy qa/v1.3.2-4
```

This uses the old file from GitHub, but the deploy command of your current code.

For a complete example with Docker, read [docs/docker-deploy.md](docs/docker-deploy.md).

## Settings in `delivery.json`

| Setting | Meaning |
|---|---|
| `targets` | Who gets test versions. The first word of a branch, such as `qa/december`, gives the target |
| `branches` | The branches for `dev` and `production`. They can have any name |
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
- GitHub can start a delivery only in private repos.
- Windows is not tested.
- Python and Flutter are tested only with a dry run.

## Tests

```sh
npm test
```

## License

[MIT](LICENSE)
