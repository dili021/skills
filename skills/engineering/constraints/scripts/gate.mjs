#!/usr/bin/env node
// Local verifiers: each one reads records (receipts, git, the handoff note) and says whether a
// claim about the work holds. No git host is involved.
//
//   node scripts/gate.mjs <verifier> [--base <branch>]
//
// Verifiers: check-green, receipts-fresh, prove-all, verdict-fresh, branch-on-base-tip,
// not-stacked, handoff-complete, and merge-ready, which runs all of them. Exit 0 when every
// verifier run passes, 1 when one fails, 2 when one could not run. Without --base, the base branch
// comes from the "Base branch" line of docs/agents/handoff.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPatterns } from './floor-patterns.mjs';
import { branchKey, changedFiles, listReceipts, primaryRoot, readReceipt, treeId, worktreeTop } from './receipt.mjs';

const ok = (name, note) => ({ name, status: 'ok', reasons: note ? [note] : [] });
const fail = (name, ...reasons) => ({ name, status: 'fail', reasons });
const error = (name, reason) => ({ name, status: 'error', reasons: [reason] });

// Why a receipt no longer covers the current content, or null when it does. `matters` picks the
// changed files that count: for a proof or a verdict that is product code, so changes to tests,
// docs or checker config alone keep it; for check it is everything but Markdown.
export const isProse = (f) => /\.md$/i.test(f);
export function staleness(receipt, tree, matters) {
  const files = changedFiles(receipt.tree, tree);
  if (files === null) return 'its tree is gone from git, run it again';
  const relevant = files.filter(matters);
  if (relevant.length === 0) return null;
  const shown = relevant.slice(0, 5).join(', ') + (relevant.length > 5 ? `, and ${relevant.length - 5} more` : '');
  return `changed since it ran: ${shown}`;
}

// The product files changed between two trees. package.json holds a checker's config (its
// "scripts") beside product facts (dependencies, engines): a change to "scripts" alone is config.
function productChange(patterns, fromTree, toTree) {
  const outsideScripts = (tree, file) => {
    const json = JSON.parse(execFileSync('git', ['show', `${tree}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }));
    delete json.scripts;
    return JSON.stringify(json);
  };
  const scriptsOnly = (file) => {
    try { return outsideScripts(fromTree, file) === outsideScripts(toTree, file); } catch { return false; }
  };
  return (f) => patterns.isProduct(f) && !(/(^|\/)package\.json$/.test(f) && scriptsOnly(f));
}

export function baseFromHandoff() {
  const p = join(primaryRoot(), 'docs', 'agents', 'handoff.md');
  if (!existsSync(p)) return null;
  const m = readFileSync(p, 'utf8').match(/\*\*Base branch:\*\*\s*`?([^\s`<]+)`?/);
  return m ? m[1] : null;
}

const VERIFIERS = {
  'check-green': ({ tree, patterns }) => {
    const r = readReceipt('check', 'check');
    if (!r) return fail('check-green', 'no check receipt on this branch; run `check`');
    if (r.exit !== 0) return fail('check-green', `the last check exited ${r.exit}; fix what it reported and run \`check\` again`);
    const why = staleness(r, tree, (f) => !isProse(f));
    return why ? fail('check-green', `the last green check is stale: ${why}; run \`check\` again`) : ok('check-green');
  },

  'receipts-fresh': ({ tree, patterns }) => {
    // A receipt for a case that no longer exists in verify/prove/ was renamed or deleted: skip it.
    const prove = join(worktreeTop(), 'verify', 'prove');
    // A case is a file named <case> or <case>.<any extensions> (status-reload.spec.ts), or a directory.
    const entries = existsSync(prove) ? readdirSync(prove) : null;
    const exists = (name) => entries.some((e) => e === name || e.startsWith(name + '.'));
    const proofs = listReceipts().filter((r) => r.kind === 'prove' && (r.name === 'all' || !entries || exists(r.name)));
    if (proofs.length === 0) return ok('receipts-fresh', 'no proof receipts on this branch');
    const reasons = [];
    for (const r of proofs) {
      if (r.exit !== 0) reasons.push(`prove ${r.name} exited ${r.exit}; fix it and run \`verify/cli prove ${r.name}\` again`);
      const why = staleness(r, tree, productChange(patterns, r.tree, tree));
      if (why) reasons.push(`prove ${r.name}: ${why}; run \`verify/cli prove ${r.name}\` again`);
    }
    return reasons.length ? fail('receipts-fresh', ...reasons) : ok('receipts-fresh');
  },

  'prove-all': ({ tree, patterns }) => {
    if (!existsSync(join(worktreeTop(), 'verify', 'cli'))) return ok('prove-all', 'no verify CLI in this repo');
    const r = readReceipt('prove', 'all');
    // The last full run names the command that works on this machine. On Windows a CLI without
    // an extension runs through its interpreter, as in `node verify/cli prove`, so reuse it.
    const rerun = `\`node scripts/receipt.mjs run prove all -- ${r?.command ?? 'verify/cli prove'}\``;
    if (!r) return fail('prove-all', `no receipt for the full proof run; run ${rerun}`);
    if (r.exit !== 0) return fail('prove-all', `the full proof run exited ${r.exit}; fix the failing cases and run ${rerun} again`);
    const why = staleness(r, tree, productChange(patterns, r.tree, tree));
    return why ? fail('prove-all', `${why}; run the proofs again: ${rerun}`) : ok('prove-all');
  },

  'verdict-fresh': ({ tree, patterns }) => {
    const r = readReceipt('verdict', 'verdict');
    if (!r) return fail('verdict-fresh', 'no verdict receipt on this branch; run /verdict');
    if (r.overall === 'FAIL') return fail('verdict-fresh', 'the last verdict is FAIL; fix the failing criteria and run /verdict again');
    const why = staleness(r, tree, productChange(patterns, r.tree, tree));
    return why ? fail('verdict-fresh', `${why}; run /verdict again`) : ok('verdict-fresh', r.overall);
  },

  'branch-on-base-tip': ({ base }) => {
    if (!base) return error('branch-on-base-tip', 'no base branch: pass --base or fill "Base branch" in docs/agents/handoff.md');
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', base, 'HEAD'], { stdio: 'ignore', windowsHide: true });
      return ok('branch-on-base-tip');
    } catch (e) {
      return e.status === 1
        ? fail('branch-on-base-tip', `${base} has commits this branch does not; merge ${base} in and run check again`)
        : error('branch-on-base-tip', `git could not compare with ${base}`);
    }
  },

  'not-stacked': ({ base }) => {
    const branch = branchKey();
    if (!branch.startsWith('lane/')) return ok('not-stacked', 'not a lane branch');
    const start = laneStart(branch, base);
    if (!start) return error('not-stacked', `no start point for ${branch}; create lanes with the lanes skill's new-lane.mjs, or run \`git config branch.${branch}.laneStart <start point>\``);
    const reasons = stackedCommits(branch, start).map(({ other, commits }) =>
      `${branch} carries ${commits.length} commit(s) of ${other} that are not on ${start} (${commits.slice(0, 3).map((c) => c.slice(0, 7)).join(', ')}); cut the lane again from ${start} and move only its own commits over, or wait until ${other} lands on ${start} and merge ${start} in`);
    return reasons.length ? fail('not-stacked', ...reasons) : ok('not-stacked', `cut from ${start}`);
  },

  'handoff-complete': () => {
    const branch = branchKey();
    const run = join(primaryRoot(), '.afk', branch);
    const note = join(run, 'HANDOFF.md');
    if (!existsSync(note)) return fail('handoff-complete', `no handoff note at .afk/${branch}/HANDOFF.md; write it as the afk skill's section The handoff says`);
    const attention = attentionSection(readFileSync(note, 'utf8'));
    if (attention === null) return fail('handoff-complete', 'the handoff note has no Attention section; add `## Attention` with its two parts, `### For you` and `### Info`, each with its items or "none"');
    const reasons = [];
    const { forYou, info } = attentionParts(attention);
    if (forYou === null) reasons.push('Attention has no "For you" part; add `### For you` with every item that waits on the person, or "none"');
    if (info === null) reasons.push('Attention has no "Info" part; add `### Info` with what needs no action, or "none"');
    const verdict = readReceipt('verdict', 'verdict');
    for (const o of verdict?.overrides ?? []) {
      if (!flat(attention).includes(flat(o.criterion))) {
        reasons.push(`Attention does not name the ${o.as} override of "${o.criterion}"`);
      }
    }
    const waiting = [];
    if (verdict?.report) {
      if (!existsSync(verdict.report)) reasons.push(`the verdict report is missing: ${verdict.report}; run /verdict again`);
      else {
        const report = JSON.parse(readFileSync(verdict.report, 'utf8'));
        for (const c of report.criteria ?? []) {
          if (c.result === 'INCONCLUSIVE') waiting.push({ what: `the INCONCLUSIVE criterion "${c.criterion}"`, text: c.criterion, ids: [c.id] });
        }
      }
    }
    for (const d of assumedDecisions(join(run, 'decisions.tsv'))) {
      waiting.push({ what: `the assumed decision D${d.row} "${d.decision}"`, text: d.decision, ids: [`D${d.row}`, `decisions #${d.row}`] });
    }
    for (const n of assumedNotes(join(run, 'walkthrough.json'))) {
      waiting.push({ what: `the assumed walkthrough note ${n.id} "${n.text}"`, text: n.text, ids: [n.id] });
    }
    if (forYou !== null) {
      for (const w of waiting) {
        if (!mentions(forYou, w.text, w.ids)) reasons.push(`"For you" does not name ${w.what}; add it, by its text or id, with your recommendation`);
      }
    }
    for (const r of listReceipts()) {
      for (const p of r.evidence ?? []) if (!existsSync(p)) reasons.push(`evidence of ${r.kind} ${r.name} is missing: ${p}`);
    }
    return reasons.length ? fail('handoff-complete', ...reasons) : ok('handoff-complete');
  },
};

const gitLines = (args) => {
  const out = execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  return out ? out.split('\n') : [];
};

// A lane's start point: what new-lane.mjs recorded, else origin/<base> in pull-request mode.
function laneStart(branch, base) {
  try { return gitLines(['config', '--get', `branch.${branch}.laneStart`])[0]; } catch { /* not recorded */ }
  const p = join(primaryRoot(), 'docs', 'agents', 'handoff.md');
  const pr = existsSync(p) && /\*\*Mode:\*\*\s*`?pull request/i.test(readFileSync(p, 'utf8'));
  return pr && base ? `origin/${base}` : null;
}

// Commits of other lane/* branches that `branch` carries and `start` does not. A commit shared
// with another lane counts against `branch` when `branch` was cut from inside that lane (its
// oldest reflog entry is one of the lane's commits), or when the commit is off `branch`'s
// first-parent line, so it came in through a merge. The lane it came from is not flagged.
export function stackedCommits(branch, start) {
  const mine = new Set(gitLines(['rev-list', branch, '--not', start]));
  const firstParent = new Set(gitLines(['rev-list', '--first-parent', branch, '--not', start]));
  let created = null;
  try { created = gitLines(['reflog', 'show', '--format=%H', `refs/heads/${branch}`]).at(-1) ?? null; } catch { /* no reflog */ }
  const found = [];
  for (const other of gitLines(['for-each-ref', '--format=%(refname:short)', 'refs/heads/lane/'])) {
    if (other === branch) continue;
    const theirs = new Set(gitLines(['rev-list', other, '--not', start]));
    const shared = [...mine].filter((c) => theirs.has(c));
    if (shared.length === 0) continue;
    const cutFromIt = created !== null && theirs.has(created);
    const commits = cutFromIt ? shared : shared.filter((c) => !firstParent.has(c));
    if (commits.length) found.push({ other, commits });
  }
  return found;
}

const flat = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Whether `part` names an item: its whole text, or one of its ids as a separate word.
export function mentions(part, text, ids = []) {
  if (flat(text) && flat(part).includes(flat(text))) return true;
  return ids.filter((id) => id !== undefined && id !== null && String(id).trim())
    .some((id) => new RegExp(`(^|[^\\w#])${escape(flat(id))}(?![\\w])`).test(flat(part)));
}

// Rows of the decision log under phase `assumed`, numbered from 1 after the header, the way a
// walkthrough note's ref writes them ("decisions #9").
export function assumedDecisions(file) {
  if (!existsSync(file)) return [];
  const [header, ...rows] = readFileSync(file, 'utf8').split(/\r?\n/);
  const cols = header.split('\t');
  const phase = cols.indexOf('phase'), decision = cols.indexOf('decision');
  if (phase === -1 || decision === -1) return [];
  return rows.map((line, i) => ({ row: i + 1, cells: line.split('\t') }))
    .filter(({ cells }) => cells[phase]?.trim() === 'assumed')
    .map(({ row, cells }) => ({ row, decision: (cells[decision] ?? '').trim() }));
}

// Notes of kind `assumed` anywhere in walkthrough.json: run-wide, on a flow, or on a step.
export function assumedNotes(file) {
  if (!existsSync(file)) return [];
  const w = JSON.parse(readFileSync(file, 'utf8'));
  const notes = [...(w.notes ?? [])];
  for (const flow of w.flows ?? []) {
    notes.push(...(flow.notes ?? []));
    for (const step of flow.steps ?? []) if (step && typeof step === 'object') notes.push(...(step.notes ?? []));
  }
  return notes.filter((n) => n?.kind === 'assumed');
}

// The two parts of an Attention section, each from its marker to the other part's marker or the
// end. A marker is a heading (`### For you`) or a bold label (`**For you**:`, also in a list item).
// A part is null when its marker is missing.
export function attentionParts(attention) {
  const lines = attention.split('\n');
  const marker = (name) => new RegExp(`^\\s*(#{1,6}\\s+|([-*+]\\s+)?(\\*\\*|__))\\s*${name}\\b`, 'i');
  const at = { forYou: lines.findIndex((l) => marker('for you').test(l)), info: lines.findIndex((l) => marker('info').test(l)) };
  const part = (start, other) => (start === -1 ? null : lines.slice(start, other > start ? other : undefined).join('\n'));
  return { forYou: part(at.forYou, at.info), info: part(at.info, at.forYou) };
}

// The text under the first heading that names Attention, up to the next heading of the same or a
// higher level. Null when there is no such heading.
export function attentionSection(markdown) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s+.*attention/i.test(l));
  if (start === -1) return null;
  const level = lines[start].match(/^#+/)[0].length;
  const end = lines.findIndex((l, i) => i > start && /^#{1,6}\s/.test(l) && l.match(/^#+/)[0].length <= level);
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n');
}

const ORDER = ['check-green', 'receipts-fresh', 'prove-all', 'verdict-fresh', 'branch-on-base-tip', 'not-stacked', 'handoff-complete'];

// Runs the named verifier, or all of them for merge-ready, and returns one result per verifier.
export function runGates(name, base = baseFromHandoff()) {
  const names = name === 'merge-ready' ? ORDER : [name];
  let ctx;
  try { ctx = { tree: treeId(), patterns: loadPatterns(), base }; }
  catch (e) { return names.map((n) => error(n, e.stderr?.toString().trim() || e.message)); }
  return names.map((n) => {
    try { return VERIFIERS[n](ctx); }
    catch (e) { return error(n, e.stderr?.toString().trim() || e.message); }
  });
}

export function exitCode(results) {
  if (results.some((r) => r.status === 'fail')) return 1;
  if (results.some((r) => r.status === 'error')) return 2;
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const name = args[0];
  if (!name || (name !== 'merge-ready' && !VERIFIERS[name])) {
    console.error(`usage: gate.mjs <${[...ORDER, 'merge-ready'].join('|')}> [--base <branch>]`);
    process.exit(2);
  }
  const i = args.indexOf('--base');
  const results = runGates(name, i > -1 ? args[i + 1] : baseFromHandoff());
  for (const r of results) {
    const label = { ok: 'ok   ', fail: 'FAIL ', error: 'ERROR' }[r.status];
    console.log(`${label} ${r.name}${r.reasons.length ? ': ' + r.reasons.join('; ') : ''}`);
  }
  process.exit(exitCode(results));
}
