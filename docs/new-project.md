# Set up rel in a new project

`rel` names, tests, builds and publishes a version of your project. For each command, this guide shows what it does and what it prints. The outputs come from test runs with a small npm project. We changed the names to `my-app` and `OWNER`, and `...` marks lines that we left out.

> **Before you start.** This is preparation, and not a part of `rel`. Skip it if you did it already.
>
> You need Git, Node 22 or newer, the GitHub command `gh`, and access to the private repo of `rel`. Your project must be on GitHub, with at least one commit.
>
> | Command | What it does |
> |---|---|
> | `gh auth login` | Signs you in to GitHub |
> | `gh repo clone Porchhenng/release-tool` | Downloads `rel` |
> | `cd release-tool`, then `npm link` | Makes the command `rel` available in every folder |
> | `gh repo create my-app --private --source . --push` | In your project: puts it on GitHub, if it is not there yet |

## The steps

| Step | What you have at the end | Main command |
|---|---|---|
| 1. Set up the project | The settings of your project in one file | `rel init` |
| 2. Choose who delivers | A decision: GitHub, you, or your computer after a pull | |
| 3. Try it without publishing | Proof that the tests and the build work | `rel dev --dry-run` |
| 4. Make the first dev version | `dev/v1.0.0-1` on GitHub | `rel` |
| 5. Release a change | A new dev version, made from a pull request | `gh pr merge` |
| 6. Add a deploy command | The version runs on your server | `rel deploy` |
| 7. Release to production | `v1.0.0` on GitHub | `rel` |

Steps 1 to 4 are for the first time only. Step 5 is your daily work.

## Step 1: Set up the project

*At the end, all settings of your project are in one file, `delivery.json`.*

```sh
rel init
```

It looks at your project, asks three questions, and writes the settings. It never changes a file that exists, except that it adds lines to `.gitignore`.

Output:

```output
Found: npm project
Which branch collects new work, for the dev versions? [develop]
Which branch is for production? [main]
Must GitHub deliver after each merge? This works only for a private repo. [y/N] n
Wrote: delivery.json
Wrote: .github/workflows/title.yml
Wrote: .github/workflows/checks.yml
Added to .gitignore: app.zip, node_modules/

Next steps:
...
```

Press Enter to accept the name in the brackets, or type your own. The branches can have any name, such as `staging` or `next`. This guide uses `develop` and `main`. Step 2 helps you with the third question.

| File | What it is for |
|---|---|
| `delivery.json` | Your settings: the branches, and the commands that test and build. Read it, and correct what is wrong. Replace each "FILL IN" |
| `title.yml` | GitHub refuses a pull request title that gives no version |
| `checks.yml` | GitHub runs your tests on each pull request |

## Step 2: Choose who delivers

*Decide who runs `rel` after a merge. Choose one way, and follow only its line in the next steps.*

| Way | Choose it if | Set it up |
|---|---|---|
| A. GitHub | The repo is private and has the same owner as `rel`, and the server is on the internet or there is no server | Answer `y` in step 1, or run `rel init --github` later |
| B. You | The repo is public, or the app runs on your own computer | Nothing more |
| C. Your computer, after each pull | The same as B, but you do not want to type `rel` | See below |

Only for way C, add this to `lefthook.yml`:

```yaml
post-merge:
  jobs:
    - name: delivery
      run: rel after-pull
```

```sh
lefthook install
git config delivery.afterPull true
```

The first command lets Git run the file after each pull. The second turns the delivery on, only for your copy of the project.

Output:

```output
sync hooks: post-merge
```

## Step 3: Try it without publishing

*Find mistakes now, while nobody can see them.*

```sh
git switch -c develop
```

It creates the branch for new work, and moves you to it.

Output:

```output
Switched to a new branch 'develop'
```

```sh
rel dev --dry-run
```

It tests and builds the project, and shows the name that the version would get. It sends nothing to GitHub.

Output:

```output
Preparing dev/v1.0.0-1 from develop
... your tests and your build
Dry run: nothing was published. The name would be dev/v1.0.0-1.
```

If a test or the build fails, you see its error here. Repair it before you continue.

## Step 4: Make the first dev version

*At the end, `dev/v1.0.0-1` is on GitHub, and testers can download it.*

```sh
git add .
git commit -m "ci: deliver with rel"
```

It saves the new files in Git, on your computer.

Output:

```output
[develop 1a2b3c4] ci: deliver with rel
 4 files changed, ...
```

```sh
git push -u origin develop
```

It sends the branch to GitHub. In way A, this starts the first delivery.

Output:

```output
 * [new branch]      develop -> develop
```

In ways B and C, deliver this first version yourself:

```sh
rel
```

It reads the target from the branch. Then it tests, builds, and publishes the built file on GitHub.

Output:

```output
Preparing dev/v1.0.0-1 from develop
... your tests and your build
https://github.com/OWNER/my-app/releases/tag/dev/v1.0.0-1
Published dev/v1.0.0-1
```

Then change one setting on GitHub, only once:

```sh
gh api -X PATCH "repos/{owner}/{repo}" \
  -f squash_merge_commit_title=PR_TITLE \
  -f squash_merge_commit_message=COMMIT_MESSAGES \
  -q .squash_merge_commit_title
```

It tells GitHub to keep the title of a pull request when you squash. `rel` counts the version from these titles.

Output:

```output
PR_TITLE
```

Also make the checks "Tests" and "Title" required on GitHub, in Settings, Rules, Rulesets. In a private repo, this needs a paid plan. Without it, look at the checks yourself before you merge.

## Step 5: Release a change

*This is your daily work: a change becomes a new dev version.*

```sh
git switch -c feature/dark-mode
```

It creates a branch for your change. Now change the code and commit it.

Output:

```output
Switched to a new branch 'feature/dark-mode'
```

```sh
git push -u origin feature/dark-mode
```

It sends your branch to GitHub.

Output:

```output
 * [new branch]      feature/dark-mode -> feature/dark-mode
```

```sh
gh pr create --base develop --title "feat: dark mode" --body ""
```

It opens a pull request into `develop`. The start of the title is important, because it gives the version.

Output:

```output
Creating pull request for feature/dark-mode into develop in OWNER/my-app
https://github.com/OWNER/my-app/pull/1
```

The start of the title gives the version:

| Title | Version after 1.4.0 |
|---|---|
| `fix: login button` | 1.4.1 |
| `feat: dark mode` | 1.5.0 |
| `feat!: new accounts` | 2.0.0 |

Before the first production version, the version stays the same, and only the build number goes up.

```sh
gh pr checks --watch
```

It waits until the checks on GitHub are finished. If it says that there are no checks, wait a few seconds and run it again.

Output:

```output
All checks were successful
0 cancelled, 0 failing, 2 successful, 0 skipped, and 0 pending checks

   NAME                         ELAPSED
✓  Checks/Tests (pull_request)  6s
✓  Title/Title (pull_request)   5s
```

```sh
gh pr merge --squash --delete-branch
```

It merges the pull request as one commit, deletes the feature branch, and moves you to `develop` with the newest code.

Output:

```output
✓ Squashed and merged pull request OWNER/my-app#1 (feat: dark mode)
...
✓ Deleted local branch feature/dark-mode and switched to branch develop
✓ Deleted remote branch feature/dark-mode
```

Now the change must be delivered:

| Way | What you do | Output |
|---|---|---|
| A. GitHub | Nothing. To follow it, run `gh run list` | A line with `Delivery`, and `✓` when it is finished |
| B. You | `git switch develop`, `git pull`, `rel` | `Published dev/v1.0.0-2` |
| C. After a pull | `git switch develop`, `git pull`. The merge command above can already do this pull | `Published dev/v1.0.0-2`. If you do not see it, run `rel` |

```sh
gh release list
```

It shows all versions, with the newest first.

Output:

```output
TITLE                      TYPE         TAG NAME      PUBLISHED
dev/v1.0.0-2 from develop  Pre-release  dev/v1.0.0-2  less than a minute ago
dev/v1.0.0-1 from develop  Pre-release  dev/v1.0.0-1  about 10 minutes ago
```

For testers in qa or uat, do the same on a branch such as `qa/december`. The version is then called `qa/v1.0.0-3`, for example.

## Step 6: Add a deploy command, if you need one

*At the end, a published version also runs on your server.*

A mobile app or a tool that people download does not need this step. A website or a backend does, because publishing only puts the file on GitHub.

Write a script in the project, such as `deploy.sh`. Then add it to `delivery.json` for each target that has a server:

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
| Work again, and with an older version | `rel deploy` uses the same command |
| Do not ask questions | On GitHub, nobody can answer |
| Read passwords from the environment | Files in Git are visible to everybody with access |

The command also gets `TAG`, `TARGET`, `VERSION` and `BUILD`. The file `docs/docker-deploy.md` has an example with Docker that follows all these rules.

Commit the files and deliver again. `rel` now prints one more line:

```output
Published dev/v1.0.0-3
Running on dev: dev/v1.0.0-3
```

If a version has a mistake, go back to an older one:

```sh
rel deploy dev/v1.0.0-1
```

It downloads the old file from GitHub and runs your deploy command with it. It does not build anything.

Output:

```output
Running on dev: dev/v1.0.0-1
```

## Step 7: Release to production

*At the end, `v1.0.0` is on GitHub, and it is ready for your users.*

```sh
gh pr create --base main --head develop \
  --title "feat: first release" --body ""
```

It opens a pull request from `develop` into `main`.

Output:

```output
https://github.com/OWNER/my-app/pull/2
```

```sh
gh pr checks --watch
```

It waits for the checks.

Output:

```output
All checks were successful
```

```sh
gh pr merge --merge
```

It merges the pull request. Do not squash here, because `rel` needs the single titles.

Output:

```output
✓ Merged pull request OWNER/my-app#2 (feat: first release)
```

| Way | What you do after the merge |
|---|---|
| A. GitHub | Nothing |
| B. You | `git switch main`, `git pull`, `rel` |
| C. After a pull | `git switch main`, `git pull` |

In way B, `rel` then prints this. In way C, `git pull` prints it:

```output
Preparing v1.0.0 from main
... your tests and your build
https://github.com/OWNER/my-app/releases/tag/v1.0.0
Published v1.0.0
Running on production: v1.0.0
```

The last line appears only if production has a deploy command. In way A, each push to `main` makes a production version, so do not push to it directly.

## What is different in other languages

| Project | What `rel init` finds | What to look at |
|---|---|---|
| npm | The test and build scripts in `package.json` | The build must write to the folder in the build command. For a backend, the zip also contains the package list |
| Flutter | The version in `pubspec.yaml`, and `fvm` if you use it | It builds an Android app if there is an `android` folder. For iPhone, change `build` and `file`. On GitHub, an iPhone build can wait a long time for a free Mac |
| Python | `pyproject.toml` or `requirements.txt` | The zip contains only committed files. There must be at least one test |
| Another language | Nothing | Write the test command, the build command and the built file in `delivery.json`. If GitHub delivers or tests, add the install steps to the workflow |

We published real versions with npm and NestJS projects. We tried Flutter and Python only with a dry run.

## If something goes wrong

Each of these messages means that nothing was published.

| Message | What to do |
|---|---|
| `Commit your changes first` | Commit the files in the list, or add them to `.gitignore` |
| `Pull or push first` | Your branch and GitHub are different. Run `git pull` or `git push` |
| `The branch ... does not belong to a target` | Switch to the right branch, or name the target, such as `rel qa` |
| `This code is published already as ...` | There is nothing new. To start it on the server again, use `rel deploy` |
| `Another delivery of this code ... is running` | Wait. If it stopped without an end, run the command in the message |
