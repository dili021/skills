// Receipts and the gate: what each verifier accepts and what makes it fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo } from './helpers.mjs';

// A repo on branch `work` with one product file, one test and a passing check command.
function workRepo() {
  const r = makeRepo({ config: { stacks: ['ts'] } });
  r.write('src/app.ts', 'export const a = 1;\n');
  r.write('src/app.test.ts', 'expect(a).toBe(1);\n');
  r.write('docs/notes.md', 'notes\n');
  r.commit('base');
  r.git('checkout', '-q', '-b', 'work');
  r.check = (code = 0) => r.node('receipt.mjs', ['run', 'check', 'check', '--', process.execPath, '-e', `process.exit(${code})`]);
  r.gate = (name, ...args) => r.node('gate.mjs', [name, '--base', 'main', ...args]);
  r.verdict = (overall, criteria = [{ criterion: 'status survives reload', result: 'PASS', evidence: ['after-reload.png'], observed: 'the status shows Active after reload' }]) => {
    mkdirSync(join(r.dir, '.verify'), { recursive: true });
    writeFileSync(join(r.dir, '.verify/after-reload.png'), 'png');
    writeFileSync(join(r.dir, '.verify/report.json'), JSON.stringify({ overall, criteria, outside: [] }));
    return r.node('receipt.mjs', ['verdict', join(r.dir, '.verify/report.json')]);
  };
  return r;
}

test('tree id follows content, takes in untracked files and leaves out .verify and .afk', () => {
  const r = workRepo();
  const t1 = r.node('receipt.mjs', ['tree']).stdout.trim();
  r.write('.verify/x.json', '{}');
  r.write('.afk/work/HANDOFF.md', 'note');
  assert.equal(r.node('receipt.mjs', ['tree']).stdout.trim(), t1);
  r.write('src/new.ts', 'export {};\n');
  assert.notEqual(r.node('receipt.mjs', ['tree']).stdout.trim(), t1);
});

test('run passes the exit code through and records it', () => {
  const r = workRepo();
  assert.equal(r.check(3).status, 3);
  const receipt = JSON.parse(readFileSync(join(r.dir, '.verify/receipts/work/check--check.json'), 'utf8'));
  assert.equal(receipt.exit, 3);
  assert.match(receipt.tree, /^[0-9a-f]{40}$/);
});

test('check-green holds until a non-Markdown file changes', () => {
  const r = workRepo();
  assert.equal(r.gate('check-green').status, 1, 'no receipt yet');
  r.check(0);
  assert.equal(r.gate('check-green').status, 0);
  r.write('docs/notes.md', 'more notes\n');
  assert.equal(r.gate('check-green').status, 0, 'Markdown alone keeps it');
  r.write('src/app.test.ts', 'expect(a).toBe(2);\n');
  const out = r.gate('check-green');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /src\/app\.test\.ts/);
});

test('a red check fails check-green', () => {
  const r = workRepo();
  r.check(1);
  assert.match(r.gate('check-green').stdout, /exited 1/);
});

test('verdict-fresh holds through test and doc changes, not product changes', () => {
  const r = workRepo();
  assert.equal(r.verdict('PASS').status, 0);
  assert.equal(r.gate('verdict-fresh').status, 0);
  r.write('src/app.test.ts', 'expect(a).toBe(1); expect(true).toBe(true);\n');
  assert.equal(r.gate('verdict-fresh').status, 0);
  r.write('src/app.ts', 'export const a = 2;\n');
  const out = r.gate('verdict-fresh');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /src\/app\.ts/);
});

test('verdict-fresh holds through the bar\'s own tooling and the scripts of package.json, not its dependencies', () => {
  const r = workRepo();
  r.write('package.json', JSON.stringify({ name: 'app', scripts: { check: 'node check.mjs' }, dependencies: { a: '1.0.0' } }, null, 2));
  r.commit('package');
  r.verdict('PASS');
  r.write('scripts/review.mjs', '// newer review\n');
  r.write('scripts/review.html', '<!-- newer page -->\n');
  r.write('package.json', JSON.stringify({ name: 'app', scripts: { check: 'node receipt.mjs run check check -- node check.mjs' }, dependencies: { a: '1.0.0' } }, null, 2));
  assert.equal(r.gate('verdict-fresh').status, 0, r.gate('verdict-fresh').stdout);
  r.write('package.json', JSON.stringify({ name: 'app', scripts: { check: 'node check.mjs' }, dependencies: { a: '2.0.0' } }, null, 2));
  const out = r.gate('verdict-fresh');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /package\.json/);
});

test('a product file named like the bar\'s tooling is still product', () => {
  const r = workRepo();
  r.verdict('PASS');
  r.write('src/app/review.html', '<p>a page of the app</p>\n');
  assert.match(r.gate('verdict-fresh').stdout, /src\/app\/review\.html/);
});

test('a FAIL verdict fails verdict-fresh, and a bad report is refused', () => {
  const r = workRepo();
  r.verdict('FAIL');
  assert.equal(r.gate('verdict-fresh').status, 1);
  assert.equal(r.verdict('MAYBE').status, 2);
});

test('an override must be named in the Attention section of the handoff note', () => {
  const r = workRepo();
  r.verdict('PASS');
  assert.equal(r.node('receipt.mjs', ['override', 'Status survives reload', '--as', 'noise', '--why', 'verifier used a stale build']).status, 0);
  assert.equal(r.node('receipt.mjs', ['override', 'x', '--as', 'whatever', '--why', 'y']).status, 2);
  mkdirSync(join(r.dir, '.afk/work'), { recursive: true });
  writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), '# Summary\n\nDone.\n\n## Attention\n\n- nothing\n\n## Tried\n\nstatus survives reload\n');
  const out = r.gate('handoff-complete');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /noise override/);
  writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), '# Summary\n\n## Attention\n\n### For you\n\n- Status survives  reload: sorted as noise, verifier used a stale build.\n\n### Info\n\nnone\n');
  assert.equal(r.gate('handoff-complete').status, 0);
});

const EMPTY_ATTENTION = '## Attention\n\n### For you\n\nnone\n\n### Info\n\nnone\n';

test('handoff-complete needs both parts of Attention, as headings or bold labels', () => {
  const r = workRepo();
  mkdirSync(join(r.dir, '.afk/work'), { recursive: true });
  const note = (text) => writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), text);
  note('## Attention\n\nnone\n\n## Summary\n\n### Info\n\nx\n');
  let out = r.gate('handoff-complete');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /no "For you" part; add `### For you`/);
  assert.match(out.stdout, /no "Info" part; add `### Info`/, 'an Info heading outside Attention does not count');
  note('## Attention\n\n### For you\n\nnone\n');
  out = r.gate('handoff-complete');
  assert.doesNotMatch(out.stdout, /"For you" part/);
  assert.match(out.stdout, /no "Info" part/);
  note('## Attention\n\n- **For you**: none\n- **Info**: none\n');
  assert.equal(r.gate('handoff-complete').status, 0, r.gate('handoff-complete').stdout);
  note(EMPTY_ATTENTION);
  assert.equal(r.gate('handoff-complete').status, 0);
});

test('handoff-complete: every INCONCLUSIVE criterion of the verdict report is in "For you", by text or id', () => {
  const r = workRepo();
  r.verdict('FAIL', [
    { criterion: 'status survives reload', result: 'PASS', evidence: ['after-reload.png'], observed: 'Active after reload' },
    { id: 'AC3', criterion: 'the badge reads well to a screen reader', result: 'INCONCLUSIVE' },
    { criterion: 'export keeps the column order', result: 'INCONCLUSIVE' },
  ]);
  mkdirSync(join(r.dir, '.afk/work'), { recursive: true });
  const note = (forYou, info = 'none') => writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), `## Attention\n\n### For you\n\n${forYou}\n\n### Info\n\n${info}\n`);
  note('none', '- AC3 and export keeps the column order are only in Info');
  let out = r.gate('handoff-complete');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /"For you" does not name the INCONCLUSIVE criterion "the badge reads well to a screen reader"; add it/);
  assert.match(out.stdout, /"For you" does not name the INCONCLUSIVE criterion "export keeps the column order"/);
  assert.doesNotMatch(out.stdout, /status survives reload/, 'a PASS criterion needs no mention');
  note('1. AC3: nobody heard the badge. Recommendation: check it with NVDA.\n2. Export keeps the  column order: no export fixture.');
  assert.equal(r.gate('handoff-complete').status, 0, r.gate('handoff-complete').stdout);
  note('1. AC31 is a different criterion.\n2. export keeps the column order');
  assert.match(r.gate('handoff-complete').stdout, /screen reader/, 'an id matches only as a whole word');
});

test('handoff-complete: every assumed decision and assumed walkthrough note is in "For you"', () => {
  const r = workRepo();
  mkdirSync(join(r.dir, '.afk/work'), { recursive: true });
  writeFileSync(join(r.dir, '.afk/work/decisions.tsv'), [
    'ts\tphase\tdecision\twhy\tevidence\tresult',
    '2026-11-10T12:00:00Z\tbuild\tsplit the form into two steps\tshorter\tsrc/form.ts\tdone',
    '2026-11-10T12:01:00Z\tassumed\tEscape closes only the top overlay\tcontract says so\tsrc/overlay.ts\tdecided',
    '2026-11-10T12:02:00Z\tassumed\tthe empty state keeps the old look\ttoo heavy otherwise\tsrc/empty.scss\tdecided',
    '',
  ].join('\n'));
  writeFileSync(join(r.dir, '.afk/work/walkthrough.json'), JSON.stringify({
    notes: [{ id: 'N1', kind: 'trade-off', text: 'slower first paint' }],
    flows: [{ id: '01', title: 'f', steps: [{ do: 'open', expect: ['x'], notes: [{ id: 'N2', kind: 'assumed', text: 'two tabs stand in for two people' }] }] }],
  }));
  const note = (forYou) => writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), `## Attention\n\n### For you\n\n${forYou}\n\n### Info\n\nnone\n`);
  note('none');
  const out = r.gate('handoff-complete');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /the assumed decision D2 "Escape closes only the top overlay"/);
  assert.match(out.stdout, /the assumed decision D3 "the empty state keeps the old look"/);
  assert.match(out.stdout, /the assumed walkthrough note N2 "two tabs stand in for two people"/);
  assert.doesNotMatch(out.stdout, /split the form|slower first paint/, 'only assumed items count');
  note('1. Escape closes only the top overlay. Keep.\n2. Empty state (decisions #3): keep.\n3. N2: keep the two-tab check.');
  assert.equal(r.gate('handoff-complete').status, 0, r.gate('handoff-complete').stdout);
  note('1. D2 and D3: keep.\n2. Two tabs stand in for two people.');
  assert.equal(r.gate('handoff-complete').status, 0, r.gate('handoff-complete').stdout);
});

test('overrides survive a verdict run again', () => {
  const r = workRepo();
  r.verdict('FAIL');
  r.node('receipt.mjs', ['override', 'status survives reload', '--as', 'contract-unclear', '--why', 'criterion named the wrong screen']);
  r.verdict('PASS');
  const receipt = JSON.parse(readFileSync(join(r.dir, '.verify/receipts/work/verdict--verdict.json'), 'utf8'));
  assert.equal(receipt.overrides.length, 1);
});

test('handoff-complete fails on missing evidence', () => {
  const r = workRepo();
  r.node('receipt.mjs', ['run', 'prove', 'reload', '--evidence', join(r.dir, 'shot.png'), '--', process.execPath, '-e', '0']);
  mkdirSync(join(r.dir, '.afk/work'), { recursive: true });
  writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), EMPTY_ATTENTION);
  assert.match(r.gate('handoff-complete').stdout, /evidence of prove reload is missing/);
  writeFileSync(join(r.dir, 'shot.png'), 'png');
  assert.equal(r.gate('handoff-complete').status, 0);
});

test('branch-on-base-tip fails when the base moved on', () => {
  const r = workRepo();
  assert.equal(r.gate('branch-on-base-tip').status, 0);
  r.git('checkout', '-q', 'main');
  r.write('src/other.ts', 'export {};\n');
  r.commit('base moves');
  r.git('checkout', '-q', 'work');
  assert.equal(r.gate('branch-on-base-tip').status, 1);
  assert.equal(r.node('gate.mjs', ['branch-on-base-tip']).status, 2, 'no base anywhere');
});

test('the base comes from docs/agents/handoff.md', () => {
  const r = workRepo();
  r.write('docs/agents/handoff.md', '**Mode:** local branch\n\n**Base branch:** main\n');
  assert.equal(r.node('gate.mjs', ['branch-on-base-tip']).status, 0);
});

test('prove-all is skipped without a verify CLI and required with one', () => {
  const r = workRepo();
  assert.match(r.gate('prove-all').stdout, /no verify CLI/);
  r.write('verify/cli', '#!/bin/sh\nexit 0\n');
  assert.equal(r.gate('prove-all').status, 1);
  r.node('receipt.mjs', ['run', 'prove', 'all', '--', process.execPath, '-e', '0']);
  assert.equal(r.gate('prove-all').status, 0);
});

test('a stale proof run says to run the proofs again with the command that ran last', () => {
  const r = workRepo();
  r.write('verify/cli', '#!/bin/sh\nexit 0\n');
  r.write('src/app.ts', 'export const a = 1;\n');
  r.commit('cli and app');
  r.node('receipt.mjs', ['run', 'prove', 'all', '--', process.execPath, '-e', '0']);
  r.write('src/app.ts', 'export const a = 2;\n');
  const out = r.gate('prove-all');
  assert.equal(out.status, 1);
  assert.match(out.stdout + out.stderr, /run the proofs again: `node scripts\/receipt\.mjs run prove all -- .*-e 0`/);
});

test('receipts from a linked worktree land in the primary checkout', () => {
  const r = workRepo();
  const wt = r.dir + '-lane';
  r.git('worktree', 'add', '-q', wt, '-b', 'lane/1');
  r.node('receipt.mjs', ['run', 'check', 'check', '--', process.execPath, '-e', '0'], { cwd: wt });
  assert.ok(existsSync(join(r.dir, '.verify/receipts/lane/1/check--check.json')));
  assert.equal(r.node('gate.mjs', ['check-green'], { cwd: wt }).status, 0);
});

test('merge-ready passes only when every verifier passes', () => {
  const r = workRepo();
  assert.equal(r.gate('merge-ready').status, 1);
  r.check(0);
  r.verdict('PASS');
  mkdirSync(join(r.dir, '.afk/work'), { recursive: true });
  writeFileSync(join(r.dir, '.afk/work/HANDOFF.md'), EMPTY_ATTENTION);
  const out = r.gate('merge-ready');
  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.stdout.trim().split('\n').length, 7);
});

test('receipts-fresh follows every proof case that still exists', () => {
  const r = workRepo();
  r.write('scripts/floor-guard.config.json', JSON.stringify({ stacks: ['ts'], extra: { test: ['^verify/prove/'] } }));
  r.write('verify/prove/status-after-reload.mjs', 'assert(1);\n');
  r.write('verify/prove/old-case.mjs', 'assert(1);\n');
  r.commit('cases');
  const prove = (name, code = 0) => r.node('receipt.mjs', ['run', 'prove', name, '--', process.execPath, '-e', `process.exit(${code})`]);
  prove('status-after-reload');
  prove('old-case');
  assert.equal(r.gate('receipts-fresh').status, 0);
  prove('status-after-reload', 1);
  assert.match(r.gate('receipts-fresh').stdout, /prove status-after-reload exited 1/);
  prove('status-after-reload');
  r.write('src/app.ts', 'export const a = 3;\n');
  assert.match(r.gate('receipts-fresh').stdout, /prove old-case: changed since it ran: src\/app\.ts/);
  prove('status-after-reload');
  r.git('rm', '-q', 'verify/prove/old-case.mjs');
  assert.equal(r.gate('receipts-fresh').status, 0, 'a deleted case no longer counts');
});

test('moving product code into a test file still makes the verdict stale', () => {
  const r = workRepo();
  r.verdict('PASS');
  r.git('mv', 'src/app.ts', 'src/moved.test.ts');
  const out = r.gate('verdict-fresh');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /src\/app\.ts/);
});

test('a command that cannot start records exit 2', () => {
  const r = workRepo();
  assert.equal(r.node('receipt.mjs', ['run', 'check', 'check', '--', 'no-such-command-xyz']).status, 2);
  assert.match(r.gate('check-green').stdout, /exited 2/);
});

test('a proof case with a two-part extension keeps its receipt', () => {
  const r = workRepo();
  r.write('verify/prove/status-reload.spec.ts', 'expect(1);\n');
  r.commit('case');
  r.node('receipt.mjs', ['run', 'prove', 'status-reload', '--', process.execPath, '-e', 'process.exit(1)']);
  assert.match(r.gate('receipts-fresh').stdout, /prove status-reload exited 1/);
});

test('tree id works when .verify and the local Claude settings exist and git ignores them', () => {
  const r = workRepo();
  r.write('.claude/settings.local.json', '{}');
  r.write('.verify/receipts/x.json', '{}');
  r.write('.git/info/exclude', '.verify/\n.afk/\n.claude/settings.local.json\n');
  const out = r.node('receipt.mjs', ['tree']);
  assert.equal(out.status, 0, out.stderr);
  r.write('.claude/settings.local.json', '{"changed":true}');
  assert.equal(r.node('receipt.mjs', ['tree']).stdout, out.stdout);
});

// Two full checks at once overload the machine and time tests out, so `run check` takes a lock in
// the shared git dir: every worktree of the repo waits for the one check in progress.
test('two checks never overlap, also from two worktrees', async () => {
  const r = workRepo();
  const wt = r.dir + '-lane';
  r.git('worktree', 'add', '-q', wt, '-b', 'lane/1');
  const log = r.dir + '-check.log';
  const slow = r.dir + '-slow.cjs';
  writeFileSync(slow, `const f = require('fs');\nf.appendFileSync(${JSON.stringify(log)}, 'start\\n');\n`
    + `setTimeout(() => f.appendFileSync(${JSON.stringify(log)}, 'end\\n'), 700);\n`);
  const start = (cwd) => new Promise((done) => {
    const p = spawn(process.execPath, [join(r.dir, 'scripts', 'receipt.mjs'), 'run', 'check', 'check', '--', 'node', slow], { cwd, windowsHide: true });
    p.on('close', done);
  });
  await Promise.all([start(r.dir), start(wt)]);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['start', 'end', 'start', 'end']);
  assert.ok(!existsSync(join(r.dir, '.git', 'check.lock')), 'the lock is gone after the run');
});

test('a lock left by a process that is gone is taken over', () => {
  const r = workRepo();
  mkdirSync(join(r.dir, '.git', 'check.lock'));
  writeFileSync(join(r.dir, '.git', 'check.lock', 'owner.json'), JSON.stringify({ pid: 2147483646, cwd: r.dir }));
  const out = r.node('receipt.mjs', ['run', 'check', 'check', '--', 'node', '-e', '0']);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /stale lock/);
});

test('other kinds run without the lock', () => {
  const r = workRepo();
  mkdirSync(join(r.dir, '.git', 'check.lock'));
  writeFileSync(join(r.dir, '.git', 'check.lock', 'owner.json'), JSON.stringify({ pid: process.pid, cwd: r.dir }));
  const out = r.node('receipt.mjs', ['run', 'prove', 'one', '--', 'node', '-e', '0']);
  assert.equal(out.status, 0, out.stderr);
});

test('on Windows a .cmd command runs through cmd.exe with its arguments quoted', { skip: process.platform !== 'win32' }, () => {
  const r = workRepo();
  r.write('tools/echo-exit.cmd', '@echo off\r\nif "%~1"=="two words" exit /b 4\r\nexit /b 9\r\n');
  const out = r.node('receipt.mjs', ['run', 'check', 'check', '--', join(r.dir, 'tools', 'echo-exit.cmd'), 'two words']);
  assert.equal(out.status, 4, out.stderr);
});

// The receipt is the record the gate trusts, so a report that cannot back its own result is refused.
test('a verdict report is refused when it cannot back its result', () => {
  const r = workRepo();
  const pass = { criterion: 'status survives reload', result: 'PASS', evidence: ['after-reload.png'], observed: 'Active after reload' };
  const refused = (overall, criteria, why) => {
    const out = r.verdict(overall, criteria);
    assert.equal(out.status, 2, why);
    return out.stderr;
  };
  assert.match(refused('PASS', [], 'no criteria'), /no criteria/);
  assert.match(refused('PASS', [{ ...pass, evidence: [] }], 'PASS without evidence'), /status survives reload.*no evidence/);
  assert.match(refused('PASS', [{ ...pass, evidence: ['missing.png'] }], 'evidence file missing'), /missing.png/);
  assert.match(refused('PASS', [{ ...pass, observed: '' }], 'nothing observed'), /observed/);
  assert.match(refused('PASS', [pass, { criterion: 'export finishes', result: 'INCONCLUSIVE' }], 'PASS over an open criterion'), /export finishes.*INCONCLUSIVE/);
  assert.match(refused('PASS', [{ ...pass, result: 'MAYBE' }], 'unknown result'), /MAYBE/);
  assert.equal(r.verdict('FAIL', [pass, { criterion: 'export finishes', result: 'INCONCLUSIVE', observed: 'no export path in the mock' }]).status, 0, 'FAIL may carry open criteria');
  assert.equal(r.verdict('PASS', [pass]).status, 0);
});

// A project skill that drives the app for proof (its recipes and helper scripts) is tooling: a
// change to it after the verdict leaves the verdict standing, when floor-guard.config.json says so.
test('verdict-fresh holds through files the config names as tooling', () => {
  const r = workRepo();
  r.write('scripts/floor-guard.config.json', JSON.stringify({ stacks: ['ts'], extra: { tooling: ['(^|/)\\.claude/skills/'] } }));
  r.commit('tooling config');
  r.verdict('PASS');
  r.write('.claude/skills/verify-app/helpers/drive.mjs', 'export {};\n');
  assert.equal(r.gate('verdict-fresh').status, 0, r.gate('verdict-fresh').stdout);
  r.write('src/app.ts', 'export const a = 3;\n');
  assert.equal(r.gate('verdict-fresh').status, 1);
});
