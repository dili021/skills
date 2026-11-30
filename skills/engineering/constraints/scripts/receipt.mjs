#!/usr/bin/env node
// Receipts: the record that a check, a proof or a verdict ran, on exactly which content.
//
//   node scripts/receipt.mjs run <kind> <name> [--evidence <path>]... -- <command> [args...]
//   node scripts/receipt.mjs verdict <report.json>
//   node scripts/receipt.mjs override "<criterion>" --as <contract-unclear|trade-off|noise> --why "<reason>"
//   node scripts/receipt.mjs tree
//
// A receipt is JSON in .verify/receipts/<branch>/<kind>--<name>.json under the primary checkout,
// also when the script runs in a linked worktree, so receipts outlive the worktree. `tree` is the
// git tree id of the whole work tree, uncommitted and untracked files included: the same content
// gives the same id on any commit. `run` exits with the command's own exit code.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...opts }).trim();

// The main working tree, so every linked worktree writes to one place. `git worktree list` names it
// first, also for submodules and clones with a separate git dir.
export function primaryRoot() {
  const first = git(['worktree', 'list', '--porcelain']).split('\n')[0];
  return first.replace(/^worktree /, '');
}

export function worktreeTop() {
  return git(['rev-parse', '--show-toplevel']);
}

// The current branch, or detached-<sha> on a detached HEAD.
export function branchKey() {
  try { return git(['symbolic-ref', '--short', '-q', 'HEAD']); }
  catch { return 'detached-' + git(['rev-parse', '--short', 'HEAD']); }
}

// Tree id of the work tree as it is now. A copy of the index keeps git's stat cache, so only
// changed files are hashed. .verify/ and .afk/ hold records about the work, not the work, and
// .claude/settings.local.json changes whenever a person approves a permission.
export function treeId() {
  const top = worktreeTop();
  const tmp = mkdtempSync(join(tmpdir(), 'receipt-index-'));
  const index = join(tmp, 'index');
  try {
    const real = git(['rev-parse', '--path-format=absolute', '--git-path', 'index'], { cwd: top });
    if (existsSync(real)) {
      copyFileSync(real, index);
      // Git rehashes "racily clean" entries, those modified no earlier than the index file itself.
      // The copy keeps the original's mtime so that check still sees a same-size edit made in the
      // same second as the last index write.
      const st = statSync(real);
      utimesSync(index, st.atime, st.mtime);
    }
    const env = { ...process.env, GIT_INDEX_FILE: index };
    // Drop the records after `add`: git refuses an `add` whose pathspec names an ignored path.
    git(['add', '-A'], { cwd: top, env });
    git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.verify', '.afk', '.claude/settings.local.json'], { cwd: top, env });
    return git(['write-tree'], { cwd: top, env });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function receiptsDir(branch = branchKey()) {
  return join(primaryRoot(), '.verify', 'receipts', branch);
}

export function readReceipt(kind, name, branch = branchKey()) {
  const p = join(receiptsDir(branch), `${kind}--${name}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

export function listReceipts(branch = branchKey()) {
  const dir = receiptsDir(branch);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

export function writeReceipt(receipt, branch = branchKey()) {
  const dir = receiptsDir(branch);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${receipt.kind}--${receipt.name}.json`), JSON.stringify(receipt, null, 2) + '\n');
}

// Files that differ between two trees. A rename lists both names, so moving product code into a
// test file still counts as a product change. Null when a tree is gone (git prunes unreachable trees
// after a while), which callers treat as a stale receipt.
export function changedFiles(fromTree, toTree) {
  if (fromTree === toTree) return [];
  try {
    return git(['-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', fromTree, toTree])
      .split('\n').filter(Boolean);
  } catch { return null; }
}

const usage = () => {
  console.error('usage: receipt.mjs run <kind> <name> [--evidence <path>]... -- <command> [args...]\n'
    + '       receipt.mjs verdict <report.json>\n'
    + '       receipt.mjs override "<criterion>" --as <contract-unclear|trade-off|noise> --why "<reason>"\n'
    + '       receipt.mjs tree');
  process.exit(2);
};

const OVERALL = ['PASS', 'PASS+NOTES', 'FAIL'];
const OVERRIDE_AS = ['contract-unclear', 'trade-off', 'noise'];
const now = () => new Date().toISOString();
const asList = (e) => (Array.isArray(e) ? e : e ? [e] : []);

// Two full checks at once overload the machine and time tests out, so every `run check` in any
// worktree of the repo waits for the one in progress. The lock is a directory in the shared git dir;
// one whose process is gone is taken over. It goes when this process exits, however it exits.
function takeCheckLock() {
  const lock = join(git(['rev-parse', '--path-format=absolute', '--git-common-dir']), 'check.lock');
  const ownerFile = join(lock, 'owner.json');
  const alive = (pid) => {
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
  };
  const readOwner = () => {
    try { return JSON.parse(readFileSync(ownerFile, 'utf8')); } catch { return null; }
  };
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let announced = false;
  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, cwd: process.cwd(), since: now() }));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    // The owner file is written right after the directory, so a missing one is a run just starting.
    const owner = readOwner();
    if (owner && !alive(owner.pid)) {
      console.log(`receipt: taking over a stale lock from pid ${owner.pid} (${owner.cwd})`);
      rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (owner && !announced) {
      console.log(`receipt: waiting for the check in ${owner.cwd} (pid ${owner.pid}, since ${owner.since})`);
      announced = true;
    }
    Atomics.wait(pause, 0, 0, 500);
  }
  process.on('exit', () => rmSync(lock, { recursive: true, force: true }));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130));
}

// How to start a command. Elsewhere it starts as given. On Windows a name like `npx` is a .cmd
// file that only cmd.exe can start, and cmd.exe splits an unquoted path such as
// C:\Program Files\nodejs\node.exe at its space. So the command is looked up on PATH first: an
// .exe starts directly, a .cmd or .bat goes through cmd.exe with each argument quoted, and
// nothing found returns null.
export function startable(command, { platform = process.platform, env = process.env } = {}) {
  const [name, ...args] = command;
  if (platform !== 'win32') return { file: name, args, shell: false };
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(Boolean);
  const dirs = /[\\/]/.test(name) ? [''] : ['', ...(env.PATH || env.Path || '').split(';').filter(Boolean)];
  const hasExt = exts.some((e) => name.toLowerCase().endsWith(e));
  for (const dir of dirs) {
    const base = dir ? join(dir, name) : name;
    for (const file of hasExt ? [base] : exts.map((e) => base + e)) {
      if (!existsSync(file) || !statSync(file).isFile()) continue;
      if (!/\.(cmd|bat)$/i.test(file)) return { file, args, shell: false };
      const quote = (a) => (/^[\w.:\\/=-]+$/.test(a) ? a : `"${a.replace(/"/g, '""')}"`);
      return { file: quote(file), args: args.map(quote), shell: true };
    }
  }
  return null;
}

function run(args) {
  const sep = args.indexOf('--');
  if (sep < 2 || sep === args.length - 1) usage();
  const [kind, name] = args;
  const evidence = [];
  for (let i = 2; i < sep; i++) {
    if (args[i] === '--evidence' && i + 1 < sep) evidence.push(resolve(args[++i]));
    else usage();
  }
  const command = args.slice(sep + 1);
  if (kind === 'check') takeCheckLock();
  const tree = treeId();
  const start = startable(command);
  const r = start
    ? spawnSync(start.file, start.args, { stdio: 'inherit', shell: start.shell, windowsHide: true })
    : { error: new Error('not found') };
  // A command that could not start is the harness failing, not the app: exit 2.
  if (r.error) console.error(`receipt: could not run ${command[0]}: ${r.error.message}`);
  const exit = r.error ? 2 : (r.status ?? 1);
  writeReceipt({ kind, name, tree, head: git(['rev-parse', 'HEAD']), command: command.join(' '), exit, evidence, at: now() });
  process.exit(exit);
}

const RESULTS = ['PASS', 'FAIL', 'INCONCLUSIVE'];

// What a verifier's report must hold before its verdict counts: every criterion with a known
// result, a PASS only with saved evidence and a line on what was seen, and an overall PASS only
// when every criterion passed. A FAIL needs no evidence for its open criteria.
export function reportProblems(report, dir) {
  const criteria = Array.isArray(report.criteria) ? report.criteria : [];
  if (criteria.length === 0) return ['the report has no criteria; copy them from the ticket'];
  const problems = [];
  for (const c of criteria) {
    const name = `"${c.criterion ?? '(unnamed)'}"`;
    if (!RESULTS.includes(c.result)) {
      problems.push(`${name} has result ${c.result}; use one of ${RESULTS.join(', ')}`);
      continue;
    }
    if (c.result === 'PASS') {
      const evidence = asList(c.evidence);
      if (evidence.length === 0) problems.push(`${name} is PASS with no evidence; save the proof and list its path, or mark it INCONCLUSIVE`);
      for (const p of evidence) {
        if (!existsSync(resolve(dir, p))) problems.push(`${name} cites ${p}, which is not there; paths are relative to the report`);
      }
      if (!String(c.observed ?? '').trim()) problems.push(`${name} is PASS with nothing in "observed"; write what the evidence shows`);
    }
    if (report.overall !== 'FAIL' && c.result !== 'PASS') {
      problems.push(`${name} is ${c.result}, so the overall result is FAIL`);
    }
  }
  return problems;
}

function verdict(args) {
  if (args.length !== 1) usage();
  const reportPath = resolve(args[0]);
  let report;
  try { report = JSON.parse(readFileSync(reportPath, 'utf8')); }
  catch (e) { console.error(`receipt: cannot read ${reportPath}: ${e.message}`); process.exit(2); }
  if (!OVERALL.includes(report.overall)) {
    console.error(`receipt: "overall" must be one of ${OVERALL.join(', ')}`);
    process.exit(2);
  }
  const criteria = report.criteria ?? [];
  const problems = reportProblems(report, dirname(reportPath));
  if (problems.length) {
    console.error('receipt: the report cannot back its verdict; fix the report, then write the receipt again:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(2);
  }
  // A verdict run again after a fix keeps the overrides recorded against the earlier rounds.
  const previous = readReceipt('verdict', 'verdict');
  writeReceipt({
    kind: 'verdict', name: 'verdict', tree: treeId(), head: git(['rev-parse', 'HEAD']),
    command: 'verdict', exit: report.overall === 'FAIL' ? 1 : 0, overall: report.overall,
    report: reportPath,
    evidence: criteria.flatMap((c) => asList(c.evidence)).map((p) => resolve(dirname(reportPath), p)),
    overrides: previous?.overrides ?? [], at: now(),
  });
}

function override(args) {
  const criterion = args[0];
  const as = args[args.indexOf('--as') + 1];
  const why = args[args.indexOf('--why') + 1];
  if (!criterion || !args.includes('--as') || !args.includes('--why') || !why) usage();
  if (!OVERRIDE_AS.includes(as)) {
    console.error(`receipt: --as must be one of ${OVERRIDE_AS.join(', ')}`);
    process.exit(2);
  }
  const r = readReceipt('verdict', 'verdict');
  if (!r) { console.error('receipt: no verdict receipt on this branch; write it first with `receipt.mjs verdict`'); process.exit(2); }
  r.overrides.push({ criterion, as, why, at: now() });
  writeReceipt(r);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'run') run(args);
    else if (cmd === 'verdict') verdict(args);
    else if (cmd === 'override') override(args);
    else if (cmd === 'tree') console.log(treeId());
    else usage();
  } catch (e) {
    console.error('receipt: ' + (e.stderr?.toString().trim() || e.message));
    process.exit(2);
  }
}
