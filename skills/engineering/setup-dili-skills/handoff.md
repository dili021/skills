# Handoff

How a finished run reaches the person who merges. `/afk` and `/lanes` read this file. No skill merges into the base branch.

**Mode:** <pull request | local branch>

**Base branch:** <name>

**Push the work branch:** <yes | no>, used in local-branch mode only

**Check enforced:** <before a merge into the base | at the end of each agent turn | in CI>

**Check command:** `<the repo's check command>`

## Pull request

The run ends on a pull request that is ready for review, opened with `<gh | glab | az>`. CI runs on it. The body follows the `pr` skill, with an Attention section first.

### Threads

Every item of the handoff note's Attention section becomes its own thread on the pull request, posted with `<the host's command or tool for a pull-request thread>`.

- **For you**: post it with status `<Active | unresolved>`. Its first line names the decision or action it waits for, marked `<**Decision:**>`, with the recommendation. The context follows. It stays open until the person resolves it.
- **Info**: post it with status `<Closed | resolved>`, so it informs without holding the merge.
- A thread about something a person sees or does in the app carries a marked screenshot of it, uploaded with `<how the host takes an image>`, or a recording when the point is a sequence of steps.

## Local branch

The run ends on a branch that is up to date with the base branch and green there. With "Push the work branch: no", nothing leaves the machine. With "yes", the run pushes the work branch and nothing else, so whatever the git host runs on a pushed branch runs on it. The handoff note, the decision log and the evidence sit in `.afk/<branch>/` in the primary checkout, which git ignores through `.git/info/exclude`.

To merge with the note as the commit message:

```bash
git merge --no-ff <branch> -F .afk/<branch>/HANDOFF.md
```
