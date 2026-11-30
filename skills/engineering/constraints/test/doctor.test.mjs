// doctor.mjs: which of a repo's copied scripts drifted from the skill's versions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const DOCTOR = join(SCRIPTS, 'doctor.mjs');
const run = (...args) => spawnSync(process.execPath, [DOCTOR, ...args], { encoding: 'utf8', windowsHide: true });

// A repo whose scripts/ is a fresh copy of the skill's, plus a script of its own.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'dili-doctor-'));
  cpSync(SCRIPTS, join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'scripts', 'floor-guard.config.json'), '{"stacks":["ts"]}');
  writeFileSync(join(dir, 'scripts', 'locked-check.mjs'), '// the repo\'s own\n');
  return dir;
}

test('doctor: exit 0 when every copy matches, also with CRLF line endings; doctor.mjs itself is not copied', () => {
  const dir = repo();
  rmSync(join(dir, 'scripts', 'doctor.mjs'));
  const gate = join(dir, 'scripts', 'gate.mjs');
  writeFileSync(gate, readFileSync(gate, 'utf8').replace(/\r?\n/g, '\r\n'));
  const out = run(dir);
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /^all \d+ scripts match the constraints skill/);
});

test('doctor: names each script that differs or is missing, and exits 1', () => {
  const dir = repo();
  writeFileSync(join(dir, 'scripts', 'gate.mjs'), '// an older gate\n');
  rmSync(join(dir, 'scripts', 'review.html'));
  const out = run(dir);
  assert.equal(out.status, 1);
  assert.match(out.stdout, /^differs  scripts\/gate\.mjs$/m);
  assert.match(out.stdout, /^missing  scripts\/review\.html$/m);
  assert.doesNotMatch(out.stdout, /scripts\/(receipt\.mjs|locked-check|floor-guard\.config)/, 'matching copies and the repo\'s own files stay out');
  assert.match(out.stdout, /2 of \d+ scripts drifted from the constraints skill; copy them again/);
});

test('doctor: refuses to compare the skill with itself, and a missing directory', () => {
  assert.equal(run(join(SCRIPTS, '..')).status, 2);
  assert.equal(run(join(tmpdir(), 'no-such-dili-repo')).status, 2);
});
