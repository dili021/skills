---
name: implement
description: "Build one ticket, or one chain of tickets, in this session: test-first, reviewed, then proven. Use when the work is a single ticket or tickets that each block the next."
---

Implement the work described by the user in the spec or tickets.

Use /tdd where possible, at pre-agreed seams.

Run typechecking regularly and single test files regularly. Once, at the end, run the project's `check` command from `CONSTRAINTS.md` (or the full test suite when the repo has none), and fix until it is green.

Once done, use /code-review to review the work, then /verdict to prove it against the acceptance criteria.

Commit your work to the current branch.

## The handoff

When `/afk` or `/lanes` called you, return to it: it writes the handoff.

When the user called you directly, hand off by the section **The handoff** of [`../afk/SKILL.md`](../afk/SKILL.md), with two differences: push and open a pull request only when the user asked for one, otherwise "push and open the PR" is the first For you item; and the walkthrough link is offered, not started.
