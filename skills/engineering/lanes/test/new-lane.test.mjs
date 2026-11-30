// new-lane.mjs cuts each lane from the start point the handoff mode names, and refuses to reuse a
// branch or a directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NEW_LANE = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'new-lane.mjs');
const handoff = (mode) => `# Handoff\n\n**Mode:** ${mode}\n\n**Base branch:** main\n`;

// <tmp>/origin.git (bare) and its clone <tmp>/app on main, so lanes land as <tmp>/app-lane-<N>.
function setup({ mode } = {}) {
  const parent = mkdtempSync(join(tmpdir(), 'dili-lanes-'));
  const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
  const origin = join(parent, 'origin.git');
  sh(parent, 'init', '-q', '--bare', '-b', 'main', origin);
  const dir = join(parent, 'app');
  sh(parent, 'clone', '-q', origin, dir);
  const git = (...args) => sh(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args);
  if (mode) {
    mkdirSync(join(dir, 'docs', 'agents'), { recursive: true });
    writeFileSync(join(dir, 'docs', 'agents', 'handoff.md'), handoff(mode));
  }
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('push', '-q', 'origin', 'HEAD:main');
  const run = (...args) => spawnSync(process.execPath, [NEW_LANE, ...args], { cwd: dir, encoding: 'utf8', windowsHide: true });
  const commitOn = (file) => { writeFileSync(join(dir, file), file + '\n'); git('add', '-A'); git('commit', '-q', '-m', file); return git('rev-parse', 'HEAD'); };
  return { parent, dir, git, run, commitOn };
}

test('pull-request mode: fetches and cuts the lane from origin/<base>, not from HEAD', () => {
  const r = setup({ mode: 'pull request' });
  // origin/main moves on after the clone, and the local main has a commit origin lacks.
  const other = join(r.parent, 'other');
  execFileSync('git', ['clone', '-q', join(r.parent, 'origin.git'), other], { windowsHide: true });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'origin moves on'], { cwd: other, windowsHide: true });
  execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: other, windowsHide: true });
  const remoteTip = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: other, encoding: 'utf8', windowsHide: true }).trim();
  r.commitOn('local-only.txt');

  const out = r.run('1', 'auth');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /lane\/1-auth in .*app-lane-1, cut from origin\/main at [0-9a-f]+ \(pull request mode\)/);
  const wt = join(r.parent, 'app-lane-1');
  assert.ok(existsSync(wt));
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wt, encoding: 'utf8', windowsHide: true }).trim(), remoteTip);
  assert.equal(execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: wt, encoding: 'utf8', windowsHide: true }).trim(), 'lane/1-auth');
  assert.equal(r.git('config', '--get', 'branch.lane/1-auth.laneStart'), 'origin/main');
});

test('local-branch mode: cuts from the work branch checked out, or from --from', () => {
  const r = setup({ mode: 'local branch' });
  r.git('checkout', '-q', '-b', 'lanes/wave');
  const tip = r.commitOn('work.txt');
  const out = r.run('2', 'ui');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /cut from lanes\/wave .*\(local branch mode\)/);
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(r.parent, 'app-lane-2'), encoding: 'utf8', windowsHide: true }).trim(), tip);
  assert.equal(r.git('config', '--get', 'branch.lane/2-ui.laneStart'), 'lanes/wave');

  r.git('checkout', '-q', 'main');
  const from = r.run('3', 'api', '--from', 'lanes/wave');
  assert.equal(from.status, 0, from.stderr);
  assert.equal(r.git('rev-parse', 'lane/3-api'), tip);
});

test('local-branch mode refuses to cut from the base branch', () => {
  const r = setup({ mode: 'local branch' });
  const out = r.run('1', 'auth');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /the work branch would be the base branch main; create the work branch/);
  assert.ok(!existsSync(join(r.parent, 'app-lane-1')));
});

test('refuses when the branch or the directory already exists', () => {
  const r = setup({ mode: 'local branch' });
  r.git('checkout', '-q', '-b', 'lanes/wave');
  r.git('branch', 'lane/1-auth');
  let out = r.run('1', 'auth');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /branch lane\/1-auth already exists/);
  mkdirSync(join(r.parent, 'app-lane-2'));
  out = r.run('2', 'ui');
  assert.equal(out.status, 1);
  assert.match(out.stderr, /app-lane-2 already exists/);
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '--quiet', 'lane/2-ui'], { cwd: r.dir, windowsHide: true }).status, 1, 'no branch left behind');
});

test('without handoff.md it runs as local branch and says so; bad arguments exit 2', () => {
  const r = setup();
  r.git('checkout', '-q', '-b', 'lanes/wave');
  const out = r.run('1', 'auth');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^note: no docs\/agents\/handoff\.md: running as local branch/);
  assert.equal(r.run('0', 'x').status, 2);
  assert.equal(r.run('1', 'Bad Slug').status, 2);
  assert.equal(r.run('1').status, 2);
});
