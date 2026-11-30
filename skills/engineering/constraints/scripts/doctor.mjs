#!/usr/bin/env node
// Compares a repo's copies of the bar's scripts with this skill's versions.
//
//   node <constraints skill>/scripts/doctor.mjs [repo]
//
// The set is what step 5 of the constraints skill copies into <repo>/scripts/: every .mjs file
// here but this one, and review.html. Line endings do not count. Prints one line per script that differs or is
// missing, then a summary. Exit 0 when every copy matches, 1 on drift, 2 when it cannot run.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_SCRIPTS = dirname(fileURLToPath(import.meta.url));

export function skillScripts() {
  return readdirSync(SKILL_SCRIPTS).filter((f) => (f.endsWith('.mjs') && f !== 'doctor.mjs') || f === 'review.html').sort();
}

const text = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

// One entry per script: { file, state } with state 'same', 'differs' or 'missing'.
export function drift(repo) {
  const target = join(repo, 'scripts');
  return skillScripts().map((file) => {
    const copy = join(target, file);
    if (!existsSync(copy)) return { file, state: 'missing' };
    return { file, state: text(copy) === text(join(SKILL_SCRIPTS, file)) ? 'same' : 'differs' };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = resolve(process.argv[2] ?? process.cwd());
  if (resolve(repo, 'scripts') === SKILL_SCRIPTS) {
    console.error('doctor: that is the constraints skill itself; pass the repo: node <constraints skill>/scripts/doctor.mjs <repo>');
    process.exit(2);
  }
  if (!existsSync(repo)) { console.error(`doctor: no such directory: ${repo}`); process.exit(2); }
  const results = drift(repo);
  for (const r of results) if (r.state !== 'same') console.log(`${r.state.padEnd(8)} scripts/${r.file}`);
  const off = results.filter((r) => r.state !== 'same');
  console.log(off.length
    ? `${off.length} of ${results.length} scripts drifted from the constraints skill; copy them again from ${SKILL_SCRIPTS}, keeping floor-guard.config.json`
    : `all ${results.length} scripts match the constraints skill`);
  process.exit(off.length ? 1 : 0);
}
