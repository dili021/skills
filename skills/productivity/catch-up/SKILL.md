---
name: catch-up
description: "Get back into an old thread: check whether its work is still needed, then close it out or say what comes next. Trigger only when the user says \"catch up\" or \"catch me up\"."
metadata:
  credits:
    skill: catch-up
    author: Theo Browne
    url: "https://github.com/t3dotgg/tstack/blob/main/skills/catch-up/SKILL.md"
---

# Catch up

Put the user back into an old thread with as little reading as possible, or clear the thread away when its work is no longer needed.

**What the request authorizes.** The user saying "catch up" is their own order to abandon this thread's pull requests, close its tickets, comment on both, clean up what the thread started, and settle it. Where `docs/agents/handoff.md` reserves abandoning a pull request for the person, this request is the person doing it. Every other rule in that file holds: no merging, approving or force-pushing. When another agent or skill loaded this one, report the verdict and close nothing.

**The thread's own** pull requests and tickets are the ones it opened or worked on, including those of lanes and child threads it started. Anyone else's stay as they are.

## 1. Gather the live state

- List the thread's pull requests and tickets. In T3 Code: `list_thread_pull_requests` and `list_thread_issues`; then the branch name and the thread itself, since links can be missing.
- Read the run's records first (`.afk/<branch>/`, a handoff note, a decision log), and the transcript only for what they leave open.
- Fetch the base branch, and read each pull request and ticket from its host: state, checks, conflicts, comments since the thread last moved. What the thread says about them is out of date.

Done when every pull request and ticket has a state read in this turn.

## 2. Decide whether the work is still needed

Ask for each one:

- Is it already merged or closed?
- Does the problem still exist on the base branch? Read the code there.
- Is someone further along: a teammate, another thread or another lane, on the same ticket?
- Has the ground moved: the ticket, a decision, or an outside contract the repo pins? `AGENTS.md` names the check for a pinned contract.

Then pick:

- **Drop** when a link proves it: the merged pull request, the commit that removed the problem, the decision against it.
- **Finished** when it is merged and nothing is left.
- **Continue** for everything else. Work that is only postponed is Continue. So is work that looks too small to matter: recommend dropping it and let the user say so.

In a thread with several pull requests, close out the dropped ones and continue with the rest. Settle the thread only when nothing in it continues and no question to the user is open.

## 3A. Drop

Write every comment by the rules in `docs/agents/handoff.md`: one line with the reason and the link that proves it.

1. **Pull request:** comment, then abandon it. Keep its branch, so it can be reopened.
2. **Ticket:** comment, then close it with the state and labels from `docs/agents/triage-labels.md`: done when the base branch already does what it asks, `wontfix` when nobody will build it. Take off the `ready-for-*` labels. Leave it open when another open pull request will close it, when part of it is still to be built, when it is not assigned to the user, or when `docs/agents/issue-tracker.md` says agents do not edit it.
3. **Teammate's pull request:** when ours closed in favour of their open one, comment there with a link to ours, and ask them to tell the user if theirs will not merge.
4. **Clean up** the dev servers, watchers, tunnels, temporary databases and other processes this thread started, each by its recorded handle: a task ID, or a PID whose command line you checked. A port, a process name or a pattern can match something else that is running. Leave uncommitted files, unpushed commits and shared data alone, and name them in the receipt.
5. **Settle:** in T3 Code, `unwatch_pull_request` for each watched one, then `t3_thread_organize` with `settle` as the last tool call. End with a receipt of a few lines: what closed, why, what was left. If any step failed, say which and leave the thread unsettled.

For **Finished**, do what `docs/agents/issue-tracker.md` asks after a merge, then steps 4 and 5.

## 3B. Continue

1. **Update the branch** only when it conflicts with the base, or the base changed something it relies on. Merge the base into it, unless `docs/agents/handoff.md` says otherwise. Use a separate worktree when the current one has uncommitted changes. Run the check, and push only as that file allows. When the goal still holds but the implementation no longer fits the base, stop before pushing and put the smallest rewrite that would work under Next step.
2. **Summarize** in the user's language and in plain words, short enough to scan in 15 seconds. Leave out the commit log and the diff.
   - **What this is:** the problem and why it still matters, in one sentence.
   - **Where it stands:** links to the pull request and ticket, what is built, checks and review.
   - **What is left:** one to three points.
   - **Next step:** one action or one decision, with your recommendation first.
