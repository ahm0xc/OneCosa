---
name: release-version
description: Cut a new OneCosa release. Bumps the version (patch by default, minor or major only when the user explicitly asks), writes user-facing release notes from the commits since the last release, tags and pushes so the GitHub Actions workflow builds the macOS and Windows apps, then publishes the GitHub Release with the notes. Use when the user asks to release, ship, publish a version, or cut a release.
---

# Release a new version of OneCosa

OneCosa is a Tauri v2 app for macOS and Windows. Pushing a `v*` tag triggers
`.github/workflows/release.yml`, which builds the app and creates a **draft**
GitHub Release with the macOS `.dmg`, the Windows `-setup.exe`, the signed updater bundles and `latest.json` attached. The
build is signed with the `TAURI_SIGNING_PRIVATE_KEY` repo secret so installed apps can verify updates. This skill does everything
around that: choose the version, update the files, write the notes, tag, push,
and publish.

## Rules

- **Default to a patch bump** (`0.1.4` → `0.1.5`). Only do a minor (`0.1.4` → `0.2.0`) or
  major (`0.1.4` → `1.0.0`) bump when the user explicitly says so in this request. Never
  decide on your own that a change "deserves" a minor or major bump.
- The previous version comes from the latest **git tag**, not from the files.
- Never rewrite or delete existing tags or releases. Never force-push.
- If anything in the preflight fails, stop and tell the user. Do not work around it.

## 1. Preflight

Run these and stop if any check fails:

```sh
git status --porcelain            # must be empty (clean working tree)
git branch --show-current         # must be main
git fetch origin --tags
git status -sb                    # main must not be behind origin/main
gh auth status                    # must be logged in
```

If local `main` is ahead of `origin/main`, that is fine: the push in step 5 will
include those commits. If it is behind or diverged, stop.

## 2. Work out the version

Find the latest release tag:

```sh
git tag --list 'v*' --sort=-v:refname | head -1
```

- **A tag exists** (e.g. `v0.1.4`): strip the `v`, then bump the **patch**
  component by one. Apply a minor or major bump only if the user explicitly asked
  (minor: `X.Y+1.0`, major: `X+1.0.0`).
- **No tag exists yet**: this is the first release. Use the version currently in
  `src-tauri/tauri.conf.json` as-is (no bump) and treat the full history as the
  changes.

Call the result `NEW_VERSION` (no `v`) and the tag `vNEW_VERSION`. Confirm the
tag does not already exist locally or on the remote.

## 3. Collect the changes

```sh
git log <previous-tag>..HEAD --pretty='%h %s%n%b' --no-merges
git diff <previous-tag>..HEAD --stat
```

For the first release use `git log --pretty='%h %s%n%b' --no-merges` instead.

If there are **no commits** since the previous tag, stop and tell the user there
is nothing to release.

Read the diff of anything you cannot understand from the commit message alone.
The notes must describe what actually changed, not just echo commit subjects.

## 4. Write the release notes

Write for **people who use the app**, not developers. Plain, short, specific
sentences in present tense. Write them to a scratch file outside the repo
(e.g. in the scratchpad directory), not into the working tree.

Structure (omit any section that has no entries; never leave an empty heading):

```markdown
## What's new
- <A new thing the user can do or see.>

## Improvements
- <Something that already existed and now works or looks better.>

## Fixes
- <A bug that is now fixed, described by the symptom the user saw.>

**Full changelog**: https://github.com/ahm0xc/OneCosa/compare/<previous-tag>...vNEW_VERSION
```

Guidelines:

- Group related commits into one bullet. Several commits on the same feature are one line.
- Describe the effect, not the implementation. "The selected due date now shows in the
  task composer", not "Update composer component props".
- **Leave out** things users never see: file renames, refactors, dependency bumps, CI
  and workflow changes, formatting, internal tooling. If a release contains only such
  changes, use a single `## Improvements` bullet such as "Under-the-hood cleanup and
  stability improvements."
- Do not include commit hashes, author names, or issue numbers unless a commit message
  explicitly references an issue worth linking.
- No marketing language, no emoji, no exclamation marks.
- For the first release there is no compare link; use
  `https://github.com/ahm0xc/OneCosa/commits/vNEW_VERSION` instead, or omit the line.

## 5. Bump the version and release

Update the version in **all four** places so they agree:

| File | What to change |
| --- | --- |
| `package.json` | `"version"` |
| `src-tauri/tauri.conf.json` | `"version"` |
| `src-tauri/Cargo.toml` | `version` under `[package]` |
| `src-tauri/Cargo.lock` | the `version` of the `name = "onecosa"` package |

For `Cargo.lock`, prefer `cargo update -p onecosa --offline --manifest-path src-tauri/Cargo.toml`.
Verify with `git diff` that **only** the `onecosa` version line changed in the lock
file; if the command touched anything else, revert it and edit that one line by hand.

Then commit, tag, and push (skip the commit if the first release needs no file changes):

```sh
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "Release vNEW_VERSION"
git tag -a vNEW_VERSION -m "OneCosa vNEW_VERSION"
git push origin main
git push origin vNEW_VERSION
```

Follow the repository's commit-message conventions and any attribution lines
required by the session.

## 6. Wait for the build, then publish

Pushing the tag starts the "Release" workflow. Watch it:

```sh
gh run list --workflow=release.yml --limit 1 --json databaseId,status,headBranch
gh run watch <databaseId> --exit-status
```

If the run fails, show the user the failing step (`gh run view <id> --log-failed`)
and stop. Do **not** delete the tag or retry automatically; let the user decide.

When it succeeds, verify the draft release has the assets:

```sh
gh release view vNEW_VERSION --json isDraft,assets --jq '{isDraft, assets: [.assets[].name]}'
```

It must contain a `.dmg`, an `.app.tar.gz` with its `.sig`, a Windows `-setup.exe` with its `.sig`, and `latest.json` (which must list both `darwin-*` and `windows-x86_64` platforms). The installed
app reads `latest.json` to find updates, and it only becomes reachable once the release is
published, so a draft release reaches no one. Then set the notes and publish:

```sh
gh release edit vNEW_VERSION --notes-file <path-to-notes-file> --draft=false --latest
```

If the user asked for a draft only, omit `--draft=false --latest` and leave it as a draft.

## 7. Report

Tell the user, briefly:

- the previous version and the new version, and the kind of bump (patch unless they asked otherwise)
- the release URL (`gh release view vNEW_VERSION --json url --jq .url`)
- the release notes you wrote
- a reminder if the build is unsigned (no `APPLE_*` secrets configured), since macOS
  will show a Gatekeeper warning on download
