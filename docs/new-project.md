# Set up rel in a new project

Date: 25 December 2026

This guide goes from an empty folder to the first production version. The example is a small npm project. The last part shows what is different for Flutter, Python and other languages.

If your project is on GitHub already, start at step 3.

## Step 1: Install rel

You need Git, Node 22 or newer, and the GitHub command `gh`. You also need access to the private repo of `rel`. Do this once on each computer:

```sh
gh auth login
gh repo clone Porchhenng/release-tool
cd release-tool
npm link
```

You should see a list of commands when you run `rel --help`.

## Step 2: Create the project and put it on GitHub

```sh
mkdir my-app
cd my-app
git init -b main
npm init -y
npm pkg set scripts.test="node -e 0"
npm pkg set scripts.build='mkdir -p dist && echo "Version $VERSION build $BUILD" > dist/index.html'
echo dist > .gitignore
git add .
git commit -m "chore: start"
gh repo create my-app --private --source . --push
```

You should see the new repo on GitHub, with one commit on `main`.

## Step 3: Run rel init

```sh
rel init
```

It asks three questions. Press Enter to accept the name in the brackets.

| Question | What to answer |
|---|---|
| Which branch collects new work, for the dev versions? | Any name, such as `develop`, `staging` or `next` |
| Which branch is for production? | Any other name, usually `main` |
| Must GitHub deliver after each merge? | Read step 4 first |

You should see `Wrote: delivery.json` and the names of the workflow files. `rel init` never changes a file that exists, except that it adds lines to `.gitignore`.

Open `delivery.json`, and correct the commands if they are wrong. If you see "FILL IN", write your own command there.

This guide uses `develop` from here on. If you chose another name, use that one.

## Step 4: Choose who delivers

| Way | Choose it if | Set it up |
|---|---|---|
| A. GitHub | The repo is private and has the same owner as `rel`, and the server is on the internet or there is no server | Answer `y` in step 3, or run `rel init --github` later |
| B. You | The repo is public, or the app runs on your own computer | Nothing more |
| C. Your computer, after each pull | The same as B, but you do not want to type `rel` | See below |

For way C, the project needs Lefthook. Add this to `lefthook.yml`:

```yaml
post-merge:
  jobs:
    - name: delivery
      run: rel after-pull
```

Then turn it on for your own copy of the project:

```sh
lefthook install
git config delivery.afterPull true
```

## Step 5: Try it without publishing

```sh
git switch -c develop
rel dev --dry-run
```

The last line should be `Dry run: nothing was published. The name would be dev/v1.0.0-1.` If a test or the build fails, repair it now.

## Step 6: Make the first dev version

```sh
git add .
git commit -m "ci: deliver with rel"
git push -u origin develop
```

What you do next depends on step 4:

| Way | What you do | What you see |
|---|---|---|
| A. GitHub | Wait about a minute | A run called "Delivery" in `gh run list` |
| B. You | Run `rel` | `Published dev/v1.0.0-1` |
| C. After a pull | Run `rel` this first time, because there is nothing to pull yet | `Published dev/v1.0.0-1` |

In all three ways, `gh release list` then shows `dev/v1.0.0-1`.

Now tell GitHub to use the title of the pull request when you squash. `rel` needs that title to count the version:

```sh
gh api -X PATCH "repos/{owner}/{repo}" -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=COMMIT_MESSAGES
```

Also make the checks "Tests" and "Title" required on GitHub, in Settings, Rules, Rulesets. In a private repo, this needs a paid GitHub plan. Without it, look at the checks yourself before you merge.

## Step 7: Release a change

This is the daily work. The first part is the same in all three ways:

```sh
git switch -c feature/dark-mode
```

Change the code and commit it. Then:

```sh
git push -u origin feature/dark-mode
gh pr create --base develop --title "feat: dark mode" --body ""
gh pr checks --watch
gh pr merge --squash --delete-branch
```

If `gh pr checks` says that there are no checks, wait a few seconds and run it again. Then deliver the change:

| Way | What you do after the merge |
|---|---|
| A. GitHub | Nothing |
| B. You | `git switch develop`, then `git pull`, then `rel` |
| C. After a pull | `git switch develop`, then `git pull` |

The start of the title gives the version. `fix:` makes 1.4.0 into 1.4.1, `feat:` makes it into 1.5.0, and `feat!:` makes it into 2.0.0. Before the first production version, the version stays the same, and only the build number goes up.

In way C, `gh pr merge` can already pull `develop` for you, and that pull delivers. If nothing was published, run `rel` yourself.

For testers in qa or uat, use a branch such as `qa/december`. Deliver it in the same way. The version is then called `qa/v1.0.0-2`, for example.

## Step 8: Add a deploy command, if you need one

A mobile app or a tool that people download does not need this step. A website or a backend does, because publishing only puts the file on GitHub.

Write a script in the project, such as `deploy.sh`, and name it for each target that has a server:

```json
"deploy": {
  "dev": "./deploy.sh",
  "production": "./deploy.sh"
}
```

You know your server, so you write the steps. But `rel` needs six things from the command:

| Rule | Why |
|---|---|
| Use the file in `$FILE`, and do not build again | The server must run exactly the file that was tested and published |
| Fail when something goes wrong. In Bash, start with `set -e` | `rel` trusts the result. Otherwise it says that a version runs when it does not |
| Make sure that the app answers before the command ends | A copied file does not mean that the app works |
| Work again, and with an older version | `rel deploy TAG` uses the same command |
| Do not ask questions | On GitHub, nobody can answer |
| Read passwords from the environment | Files in Git are visible to everybody with access |

The command also gets `TAG`, `TARGET`, `VERSION` and `BUILD`.

For an example that follows all these rules, read `docs/docker-deploy.md`. It runs each version in Docker.

If a deploy fails, or a version has a mistake, run `rel deploy` with the name of the version that you want, such as `rel deploy dev/v1.0.0-1`.

## Step 9: Release to production

Merge `develop` into `main` with a merge commit, not with a squash:

```sh
gh pr create --base main --head develop --title "feat: first release" --body ""
gh pr checks --watch
gh pr merge --merge
```

| Way | What you do after the merge |
|---|---|
| A. GitHub | Nothing |
| B. You | `git switch main`, then `git pull`, then `rel` |
| C. After a pull | `git switch main`, then `git pull` |

`gh release list` should show `v1.0.0`. Each push to `main` makes a production version, so do not push to it directly.

## What is different in other languages

| Project | What `rel init` finds | What to look at |
|---|---|---|
| npm | The test and build scripts in `package.json` | The build must write to the folder in the build command. For a backend, the zip also contains the package list |
| Flutter | The version in `pubspec.yaml`, and `fvm` if you use it | It builds an Android app if there is an `android` folder. For iPhone, change `build` and `file`. On GitHub, an iPhone build can wait a long time for a free Mac |
| Python | `pyproject.toml` or `requirements.txt` | The zip contains only committed files. There must be at least one test |
| Another language | Nothing | Write the test command, the build command and the built file in `delivery.json`. If GitHub delivers or tests, add the install steps to the workflow |

We published real versions with npm and NestJS projects. We tried Flutter and Python only with a dry run.

## If something goes wrong

| Message | What to do |
|---|---|
| `Commit your changes first` | Commit the files in the list, or add them to `.gitignore` |
| `Pull or push first` | Your branch and GitHub are different. Run `git pull` or `git push` |
| `The branch ... does not belong to a target` | Switch to the right branch, or name the target, such as `rel qa` |
| `This code is published already as ...` | There is nothing new. To start it on the server again, use `rel deploy` |
| `Another delivery of this code ... is running` | Wait. If it stopped without an end, run the command in the message |
