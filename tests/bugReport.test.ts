import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bugReportUrl } from '../src/bugReport.ts';

test('compila i campi del modulo GitHub senza interpretare il testo come parametri', () => {
  const steps = 'Apro R&B + jazz\nSeleziono #1? &labels=test';
  const url = new URL(bugReportUrl('  Coda vuota  ', steps, '1.2.3', 'Web', 'Coda 0'));
  assert.equal(url.origin + url.pathname, 'https://github.com/GioMocchi03/music-bank/issues/new');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    template: 'bug_report.yml',
    title: '[Music Bank] Coda vuota',
    version: '1.2.3',
    device: 'Web',
    steps,
    evidence: 'Coda 0',
  });
  const form = readFileSync('.github/ISSUE_TEMPLATE/bug_report.yml', 'utf8');
  for (const id of ['version', 'device', 'steps', 'evidence']) {
    assert.ok(form.includes('id: ' + id));
  }
  assert.ok(form.includes('label: Come riprodurre il problema'));
});
