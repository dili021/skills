// gate.mjs not-stacked: a lane branch carries no commits of another lane that its start point lacks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo } from './helpers.mjs';

// main with one commit; `lane(name, from)` cuts a lane branch from `from` with its start point
// recorded as main, the way new-lane.mjs leaves it, and adds one commit on it.
function laneRepo() {
  const r = makeRepo({ config: { stacks: ['ts'] } });
  r.write('src/app.ts', 'export const a = 1;\n');
  r.commit('base');
  r.lane = (name, from = 'main') => {
    r.git('checkout', '-q', '-b', name, from);
    r.git('config', `branch.${name}.laneStart`, 'main');
    r.write(`src/${name.replace(/\W/g, '-')}.ts`, 'export {};\n');
    r.commit(name);
    return r.git('rev-parse', 'HEAD');
  };
  r.gateOn = (branch) => { r.git('checkout', '-q', branch); return r.node('gate.mjs', ['not-stacked']); };
  return r;
}

test('not-stacked passes off a lane branch and on lanes cut from their start point', () => {
  const r = laneRepo();
  assert.match(r.node('gate.mjs', ['not-stacked']).stdout, /ok {4}not-stacked: not a lane branch/);
  r.lane('lane/1-auth');
  r.lane('lane/2-ui');
  for (const b of ['lane/1-auth', 'lane/2-ui']) {
    const out = r.gateOn(b);
    assert.equal(out.status, 0, out.stdout);
    assert.match(out.stdout, /cut from main/);
  }
});

test('not-stacked fails a lane cut from another lane, and only that lane', () => {
  const r = laneRepo();
  const first = r.lane('lane/1-auth');
  r.lane('lane/2-ui', 'lane/1-auth');
  const out = r.gateOn('lane/2-ui');
  assert.equal(out.status, 1);
  assert.ok(out.stdout.includes(`lane/2-ui carries 1 commit(s) of lane/1-auth that are not on main (${first.slice(0, 7)}); cut the lane again from main`), out.stdout);
  assert.equal(r.gateOn('lane/1-auth').status, 0, 'the lane it was cut from is not stacked');
});

test('not-stacked fails a lane that merged another lane, and clears once that lane is on the start point', () => {
  const r = laneRepo();
  r.lane('lane/1-auth');
  r.lane('lane/3-api');
  r.git('merge', '-q', '--no-ff', '-m', 'take auth', 'lane/1-auth');
  assert.match(r.gateOn('lane/3-api').stdout, /lane\/3-api carries 1 commit\(s\) of lane\/1-auth/);
  assert.equal(r.gateOn('lane/1-auth').status, 0, 'the merged lane is not stacked');
  r.git('checkout', '-q', 'main');
  r.git('merge', '-q', '--no-ff', '-m', 'land auth', 'lane/1-auth');
  assert.equal(r.gateOn('lane/3-api').status, 0, 'landed commits are on the start point');
});

test('not-stacked: without a recorded start point, origin/<base> in pull-request mode, else an error', () => {
  const r = laneRepo();
  r.git('checkout', '-q', '-b', 'lane/1-auth');
  const out = r.node('gate.mjs', ['not-stacked']);
  assert.equal(out.status, 2);
  assert.match(out.stdout, /ERROR not-stacked: no start point for lane\/1-auth; create lanes with the lanes skill's new-lane\.mjs/);
  mkdirSync(join(r.dir, 'docs/agents'), { recursive: true });
  writeFileSync(join(r.dir, 'docs/agents/handoff.md'), '**Mode:** pull request\n\n**Base branch:** main\n');
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
  const pr = r.node('gate.mjs', ['not-stacked']);
  assert.equal(pr.status, 0, pr.stdout);
  assert.match(pr.stdout, /cut from origin\/main/);
});
