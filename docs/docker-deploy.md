# Run each version in Docker

This process publishes a version with `rel` and runs it in Docker on your own computer. We tried it with a NestJS app on a Mac on 24 December 2026.

## Before you start

You need Docker, and `rel` on this computer. The README explains how to install `rel`. The project must be on GitHub.

## Set it up once

1. In the project, create the branch `develop` and run `rel init`. Do not use `--github`, because GitHub cannot reach Docker on your computer.
2. Copy `examples/docker/Dockerfile` and `examples/docker/deploy.sh` from this repo into the project.
3. In `deploy.sh`, change `app`, `inside` and the ports. Each target needs its own free port.
4. In `delivery.json`, add the script for each target that you want to run:

   ```json
   "deploy": {
     "dev": "./deploy.sh",
     "qa": "./deploy.sh"
   }
   ```

5. Run `rel dev --dry-run`. It tests and builds, but it does not start Docker.
6. Commit the files, and merge them into `develop` with a pull request.

For another language, change the `Dockerfile`. The script can stay almost the same, because all commands of the language are in the `Dockerfile`. We tried only NestJS.

## Release a change

1. Merge a pull request with a title such as `feat: dark mode` into `develop`.
2. Run:

   ```sh
   git switch develop
   git pull
   rel
   ```

3. Open the address in the last lines of the output.

For qa, do the same on a branch such as `qa/december`.

## If something goes wrong

| What you see | What to do |
|---|---|
| "The new version does not answer, so the old version keeps running" | Read the lines above it, repair the app, merge, and run `rel` again |
| The new version runs, but it has a mistake | Go back with an older name, such as `rel deploy dev/v0.0.1-3` |
| Docker was not running | Start Docker, and run `rel deploy` with the name of the version |

## How the script works

1. It unzips the published file and builds a Docker image from it.
2. It starts the new version next to the old one, on a free port.
3. If the new version does not answer in about 10 seconds, it removes the new one, and the old one keeps running.
4. If it answers, the script stops the old version and starts the new one on the port of the target. The page is away for a moment.

The script gives the app the variable `TAG`, so the app can show which version runs.

## Limits

- Only this computer can open the pages.
- The app stops when the computer or Docker stops. It starts again with Docker.
- Old images stay on the disk. To remove the ones that nothing uses, run `docker image prune -a`. This also removes unused images of other projects.
- A database is not part of this process.
- For a rented server, the script must also send the file or the image to that server. We did not try this yet.
