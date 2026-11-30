#!/usr/bin/env node
// Creates one lane: a worktree ../<repo>-lane-<N> on a new branch lane/<N>-<slug>, cut from the
// start point that the mode in docs/agents/handoff.md names.
//
//   node new-lane.mjs <N> <slug> [--from <work branch>]
//
// Pull-request mode: fetches origin and cuts from origin/<base>. Local-branch mode, or no
// handoff.md: cuts from the work branch, which is --from or else the branch checked out here.
// Refuses when the branch or the directory already exists, and in local-branch mode when the
// work branch is the base branch. Records the start point as git config
// branch.lane/<N>-<slug>.laneStart, which `gate.mjs not-stacked` reads.
// Exit 0 on success, 1 on a refusal, 2 on bad arguments.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...opts }).trim();

// Mode and base branch from docs/agents/handoff.md in the primary checkout. Null fields when the
// file or the line is missing.
export function readHandoff(root) {
  const p = join(root, 'docs', 'agents', 'handoff.md');
  if (!existsSync(p)) return { file: false, mode: null, base: null };
  const text = readFileSync(p, 'utf8');
  const mode = text.match(/\*\*Mode:\*\*\s*`?(pull request|local branch)/i)?.[1].toLowerCase() ?? null;
  const base = text.match(/\*\*Base branch:\*\*\s*`?([^\s`<]+)`?/)?.[1] ?? null;
  return { file: true, mode, base };
}

class Refusal extends Error {}

export function newLane(n, slug, { from, cwd = process.cwd() } = {}) {
  const at = { cwd };
  const has = (ref) => { try { git(['rev-parse', '--verify', '--quiet', ref], at); return true; } catch { return false; } };
  const root = git(['worktree', 'list', '--porcelain'], at).split('\n')[0].replace(/^worktree /, '');
  const branch = `lane/${n}-${slug}`;
  const dir = join(dirname(root), `${basename(root)}-lane-${n}`);
  if (has(`refs/heads/${branch}`)) throw new Refusal(`branch ${branch} already exists; pick another lane number or slug, or remove the old lane first`);
  if (existsSync(dir)) throw new Refusal(`${dir} already exists; remove it with \`git worktree remove\` or pick another lane number`);
  const handoff = readHandoff(root);
  const notes = [];
  if (!handoff.file) notes.push('no docs/agents/handoff.md: running as local branch');
  else if (!handoff.mode) throw new Refusal('docs/agents/handoff.md has no "Mode:" line; fill it with "pull request" or "local branch"');
  const mode = handoff.mode ?? 'local branch';

  let start;
  if (mode === 'pull request') {
    if (!handoff.base) throw new Refusal('docs/agents/handoff.md has no "Base branch:" line; fill it, then run this again');
    git(['fetch', 'origin'], at);
    start = `origin/${handoff.base}`;
  } else {
    start = from ?? (() => {
      try { return git(['symbolic-ref', '--short', '-q', 'HEAD'], at); }
      catch { throw new Refusal('HEAD is detached; check out the work branch or pass --from <work branch>'); }
    })();
    if (handoff.base && start === handoff.base) {
      throw new Refusal(`the work branch would be the base branch ${start}; create the work branch (lanes/<slug>) from ${start}, check it out, then run this again`);
    }
  }
  if (!has(`${start}^{commit}`)) throw new Refusal(`start point ${start} does not exist`);

  git(['worktree', 'add', dir, '-b', branch, start], at);
  git(['config', `branch.${branch}.laneStart`, start], at);
  const sha = git(['rev-parse', '--short', 'HEAD'], { cwd: dir });
  return { branch, dir, start, sha, mode, notes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--from');
  const from = i > -1 ? args[i + 1] : undefined;
  const [n, slug] = i > -1 ? args.filter((_, k) => k !== i && k !== i + 1) : args;
  if (!/^[1-9]\d*$/.test(n ?? '') || !/^[a-z0-9][a-z0-9-]*$/.test(slug ?? '') || (i > -1 && !from)) {
    console.error('usage: new-lane.mjs <N> <slug> [--from <work branch>]   (N a positive number, slug in lower-case letters, digits and -)');
    process.exit(2);
  }
  try {
    const lane = newLane(n, slug, { from });
    for (const note of lane.notes) console.log(`note: ${note}`);
    console.log(`${lane.branch} in ${lane.dir}, cut from ${lane.start} at ${lane.sha} (${lane.mode} mode)`);
  } catch (e) {
    if (e instanceof Refusal) { console.error(`new-lane: ${e.message}`); process.exit(1); }
    console.error(`new-lane: ${e.stderr?.toString().trim() || e.message}`);
    process.exit(1);
  }
}
