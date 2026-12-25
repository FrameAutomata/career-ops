// #6782: `career-profile.mjs import` must read a leading bold span as a label
// only when the source has a colon there, and store the line without its `**`
// markers. Saved selections name facts by id, so the ids below are the ones the
// importer gave these lines while it still wrote "Led: a team".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';
import { describeSpawn } from './helpers/describe-spawn.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = join(ROOT, 'career-profile.mjs');

// Imports `cv` with every item approved, over `saved` when a profile is given.
function importAll(cv, saved) {
  const root = mkdtempSync(join(tmpdir(), 'career-profile-bold-'));
  try {
    const profilePath = join(root, 'data', 'career-profile.yml');
    mkdirSync(join(root, 'data'), { recursive: true });
    writeFileSync(join(root, 'cv.md'), cv);
    if (saved) writeFileSync(profilePath, yaml.dump(saved));
    const result = spawnSync(process.execPath, [CLI, 'import', 'cv.md', '--review'], {
      cwd: ROOT,
      env: { ...process.env, CAREER_OPS_ROOT: root },
      encoding: 'utf8', input: 'y\n'.repeat(200), timeout: 10000,
    });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, describeSpawn(result));
    return yaml.load(readFileSync(profilePath, 'utf8'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const texts = (items) => items.map((item) => item.label ?? item.text);
const jobFacts = (...lines) => texts(importAll(`## Experience\n### Acme -- Remote\n${lines.join('\n')}\n`).experiences[0].facts);

test('a bold verb gets no colon', () => {
  assert.deepEqual(jobFacts('- **Led** a team of 5 engineers', '**Location** Berlin'), ['Led a team of 5 engineers', 'Location Berlin']);
});

test('a bold degree or certification keeps the punctuation that follows it', () => {
  const profile = importAll([
    '## Education', '- **BSc Physics**, TU Berlin (2016)', '  - **Thesis** - graph search',
    '## Certifications', '- **AWS Certified Developer** (2021)', '',
  ].join('\n'));
  assert.deepEqual(texts(profile.education), ['BSc Physics, TU Berlin (2016)']);
  assert.deepEqual(texts(profile.education[0].facts), ['Thesis - graph search']);
  assert.deepEqual(texts(profile.certifications), ['AWS Certified Developer (2021)']);
});

test('a colon inside or right after the bold span still reads as label: value', () => {
  assert.deepEqual(jobFacts('- **Impact:** cut costs by 20%', '- **Scope**: three regions'), ['Impact: cut costs by 20%', 'Scope: three regions']);
});

test('a later bold span loses its markers, and its colon does not make the first span a label', () => {
  assert.deepEqual(jobFacts(
    '- **Reduced** latency by **40%**, then costs',
    '- **Tools:** **Docker** and **Git**',
    '- **Built** the intranet, **Stack:** Go',
  ), ['Reduced latency by 40%, then costs', 'Tools: Docker and Git', 'Built the intranet, Stack: Go']);
});

test('`**` inside a code span is a path, not bold', () => {
  assert.deepEqual(jobFacts(
    '- **Tooling:** moved `src/**/*.ts` and `test/**/*.ts` into **one** config',
    '- **Moved** `docs/**` and `src/**` out',
  ), ['Tooling: moved `src/**/*.ts` and `test/**/*.ts` into one config', 'Moved `docs/**` and `src/**` out']);
});

// Two degrees share a label, so the second one's ids are built from its facts,
// and the repeated "Led" bullet is dropped as a duplicate of the first.
const CV = [
  '## Summary', '', '**Analyst** with **ten years** in retail data', '',
  '## Experience', '', '### Acme -- Remote',
  '- **Led** a team of 5 engineers', '- **Led:** a team of 5 engineers', '- **Impact:** cut costs by 20%', '',
  '## Education', '',
  '- **BSc Physics**, TU Berlin (2016)', '  - **Thesis** on graph search',
  '- **BSc Physics**, TU Berlin (2016)', '  - **Exchange** year in Oslo', '',
  '## Certifications', '', '- **AWS Certified Developer** (2021)', '',
].join('\n');

// [id, text now, text saved before the fix]
const ITEMS = [
  ['summary-0522a75f5b9d', 'Analyst with ten years in retail data', 'Analyst: with **ten years** in retail data'],
  ['experiences-3150d24888ad', 'Acme -- Remote', 'Acme -- Remote'],
  ['experiences-310453178499', 'Led a team of 5 engineers', 'Led: a team of 5 engineers'],
  ['experiences-0ee0b2f099ec', 'Impact: cut costs by 20%', 'Impact: cut costs by 20%'],
  ['education-8b8396b07544', 'BSc Physics, TU Berlin (2016)', 'BSc Physics: , TU Berlin (2016)'],
  ['education-41de927e95f0', 'Exchange year in Oslo', 'Exchange: year in Oslo'],
  ['education-74bb7d001e4e', 'BSc Physics, TU Berlin (2016)', 'BSc Physics: , TU Berlin (2016)'],
  ['education-97d13b27983f', 'Thesis on graph search', 'Thesis: on graph search'],
  ['certifications-b436cbe9310b', 'AWS Certified Developer (2021)', 'AWS Certified Developer: (2021)'],
];

const flatten = (profile) => ['summary', 'experiences', 'projects', 'education', 'certifications', 'skills']
  .flatMap((key) => profile[key]).flatMap((item) => [item, ...(item.facts ?? [])]);

test('the ids are the ones built before the text changed', () => {
  assert.deepEqual(flatten(importAll(CV)).map((item) => [item.id, item.label ?? item.text]), ITEMS.map(([id, now]) => [id, now]));
});

test('importing again over a profile saved with the old text adds no duplicates', () => {
  const saved = importAll(CV);
  const before = new Map(ITEMS.map(([id, , old]) => [id, old]));
  for (const item of flatten(saved)) item['label' in item ? 'label' : 'text'] = before.get(item.id);
  assert.deepEqual(importAll(CV, saved), saved);
});
