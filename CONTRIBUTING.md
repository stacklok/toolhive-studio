# Contributing to ToolHive <!-- omit from toc -->

First off, thank you for taking the time to contribute to ToolHive! :+1:
:tada: ToolHive is released under the Apache 2.0 license. If you would
like to contribute something or want to hack on the code, this document should
help you get started. You can find some hints for starting development in
ToolHive's [developer guide](./docs/README.md).

## Table of contents <!-- omit from toc -->

- [Code of conduct](#code-of-conduct)
- [Reporting security vulnerabilities](#reporting-security-vulnerabilities)
- [Developer Certificate of Origin (DCO)](#developer-certificate-of-origin-dco)
- [How to contribute](#how-to-contribute)
  - [Using GitHub Issues](#using-github-issues)
  - [Not sure how to start contributing?](#not-sure-how-to-start-contributing)
  - [Pull request process](#pull-request-process)
    - [Pull request size guidelines](#pull-request-size-guidelines)
  - [Contributing to docs](#contributing-to-docs)
  - [Commit message guidelines](#commit-message-guidelines)

## Code of conduct

This project adheres to the [Contributor Covenant](./CODE_OF_CONDUCT.md) code of
conduct. By participating, you are expected to uphold this code. Please report
unacceptable behavior to
[code-of-conduct@stacklok.dev](mailto:code-of-conduct@stacklok.dev).

## Reporting security vulnerabilities

If you think you have found a security vulnerability in ToolHive please
DO NOT disclose it publicly until we've had a chance to fix it. Please don't
report security vulnerabilities using GitHub issues; instead, please follow this
[process](./SECURITY.MD)

## Developer Certificate of Origin (DCO)

All commits must include a `Signed-off-by` trailer certifying that you agree to
the [Developer Certificate of Origin (DCO) 1.1](https://developercertificate.org/)
and have the right to submit the code under this project's open source license.

### Signing off commits

Add the `-s` (or `--signoff`) flag when committing:

```sh
git commit -s -m "feat: add example"
```

Git appends a trailer using your configured `user.name` and `user.email`:

```text
Signed-off-by: Jane Doe <jane@example.org>
```

GitHub private `users.noreply.github.com` addresses are accepted as long as the
name and email in `Signed-off-by` match the commit author or committer. Commits
made through the GitHub web UI are signed off automatically.

### Fixing commits that failed the DCO check

If you forgot `-s` on your most recent commit:

```sh
git commit --amend --no-edit --signoff
git push --force-with-lease
```

If multiple commits on your branch are missing a sign-off (replace `N` with the
number of commits on your branch):

```sh
git rebase --signoff HEAD~N
git push --force-with-lease
```

## How to contribute

### Using GitHub Issues

We use GitHub issues to track bugs and enhancements. If you have a general usage
question, please ask in
[ToolHive's discussion forum](https://discord.gg/stacklok).

If you are reporting a bug, please help to speed up problem diagnosis by
providing as much information as possible. Ideally, that would include a small
sample project that reproduces the problem.

### Not sure how to start contributing?

PRs to resolve existing issues are greatly appreciated, and issues labeled as
["good first issue"](https://github.com/stacklok/toolhive-studio/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22)
are a great place to start!

### Pull request process

- All commits must include a `Signed-off-by` trailer at the end of each commit
  message to indicate that the contributor agrees to the
  [Developer Certificate of Origin (DCO)](#developer-certificate-of-origin-dco).
- Create an issue outlining the fix or feature.
- Fork the ToolHive repository to your own GitHub account and clone it
  locally.
- Hack on your changes.
- Correctly format your commit messages, see
  [Commit message guidelines](#commit-message-guidelines) below.
- Open a PR with a title that follows the conventional commit format (e.g.,
  `feat: add new feature` or `fix: resolve issue`). The PR title will be
  validated to ensure it follows the conventional commit specification. Ensure
  the description reflects the content of the PR.
- Ensure that CI passes, if it fails, fix the failures.
- Every pull request requires a review from the core ToolHive team before
  merging.
- Once approved, all of your commits will be squashed into a single commit with
  your PR title.

#### Pull request size guidelines

To improve code review efficiency, PRs are automatically labeled based on their
size (total lines changed = additions + deletions):

| Label   | Lines Changed |
| ------- | ------------- |
| size/XS | < 100         |
| size/S  | 100-299       |
| size/M  | 300-599       |
| size/L  | 600-999       |
| size/XL | ≥ 1000        |

**Best practices:**

- Keep PRs small and focused when possible (size/XS or size/S are ideal)
- Break large features into smaller, reviewable chunks
- If you need to create a large PR (size/XL), consider splitting it into
  multiple PRs or add a comment explaining why it needs to be large

### Contributing to docs

The ToolHive user documentation website is maintained in the
[docs-website](https://github.com/stacklok/docs-website) repository. If you want
to contribute to the documentation, please open a PR in that repo.

Please review the README and
[STYLE-GUIDE](https://github.com/stacklok/docs-website/blob/main/STYLE-GUIDE.md)
in the docs-website repository for more information on how to contribute to the
documentation.

### Commit message guidelines

We follow the [Conventional Commits](https://www.conventionalcommits.org/)
specification for commit messages:

```text
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

**Types:**

- `feat`: A new feature
- `fix`: A bug fix
- `docs`: Documentation only changes
- `style`: Changes that do not affect the meaning of the code (white-space,
  formatting, etc.)
- `refactor`: A code change that neither fixes a bug nor adds a feature
- `perf`: A code change that improves performance
- `test`: Adding missing tests or correcting existing tests
- `chore`: Changes to the build process or auxiliary tools and libraries

**Examples:**

- `feat: add new MCP server registry endpoint`
- `fix(ui): resolve button alignment issue in dark mode`
- `docs: update installation instructions`
- `test: add unit tests for secret validation`
