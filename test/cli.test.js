import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = join(import.meta.dirname, '..');
const bin = join(root, 'bin', 'csvclean.js');
const fixtures = join(import.meta.dirname, 'fixtures');

function run(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    encoding: 'utf8',
    ...options,
  });
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'csvclean-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('CLI печатает справку и версию', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Использование:/);
  assert.match(help.stdout, /--sanitize-formulas/);

  const version = run(['--version']);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^\d+\.\d+\.\d+\n$/);
});

test('CLI чистит фикстуру, пишет CSV, отчёт и JSON в stdout', (t) => {
  const dir = tempDir(t);
  const input = join(dir, 'messy.csv');
  const output = join(dir, 'clean.csv');
  const reportPath = join(dir, 'report.json');
  writeFileSync(input, readFileSync(join(fixtures, 'messy.csv'), 'utf8'), 'utf8');

  const result = run([input, '-o', output, '--report', reportPath]);
  assert.equal(result.status, 0, result.stderr);

  const expected = readFileSync(join(fixtures, 'messy.clean.csv'), 'utf8');
  assert.equal(readFileSync(output, 'utf8'), expected);

  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  assert.equal(report.changes.duplicatesRemoved, 1);
  assert.equal(report.changes.emptyRowsRemoved, 1);
  assert.equal(report.changes.phonesNormalized, 4);
  assert.equal(report.changes.emailsNormalized, 2);
  assert.equal(report.changes.pricesNormalized, 4);
  assert.equal(report.output.dataRows, 4);
  assert.deepEqual(JSON.parse(result.stdout), report);
});

test('CLI по умолчанию создаёт <input>.clean.csv', (t) => {
  const dir = tempDir(t);
  const input = join(dir, 'price.csv');
  writeFileSync(input, 'name;price\nA;1 200,50\n', 'utf8');

  const result = run([input, '--quiet']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(readFileSync(join(dir, 'price.clean.csv'), 'utf8'), 'name;price\nA;1200.50\n');
});

test('CLI снимает BOM и CRLF, отражая это в отчёте', (t) => {
  const dir = tempDir(t);
  const input = join(dir, 'bom.csv');
  const output = join(dir, 'bom.clean.csv');
  const messy = readFileSync(join(fixtures, 'messy.csv'), 'utf8').replaceAll('\n', '\r\n');
  writeFileSync(input, `\uFEFF${messy}`, 'utf8');

  const result = run([input, '-o', output]);
  assert.equal(result.status, 0, result.stderr);

  const clean = readFileSync(output, 'utf8');
  assert.equal(clean.startsWith('\uFEFF'), false);
  assert.equal(clean.includes('\r'), false);
  assert.equal(clean, readFileSync(join(fixtures, 'messy.clean.csv'), 'utf8'));

  const report = JSON.parse(result.stdout);
  assert.equal(report.input.bom, true);
  assert.equal(report.input.crlf, true);
  assert.equal(report.output.bom, false);
});

test('CLI пишет BOM и CRLF по флагам', (t) => {
  const dir = tempDir(t);
  const input = join(dir, 'simple.csv');
  const output = join(dir, 'out.csv');
  writeFileSync(input, 'a,b\n1,2\n', 'utf8');

  const result = run([input, '-o', output, '--bom', '--crlf', '--quiet']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, 'utf8'), '\uFEFFa,b\r\n1,2\r\n');
});

test('CLI читает stdin', (t) => {
  const dir = tempDir(t);
  const output = join(dir, 'stdin.csv');
  const result = run(['-', '-o', output, '--quiet'], {
    input: 'Имя;Телефон\nA;8 900 123-45-67\n',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, 'utf8'), 'Имя;Телефон\nA;+79001234567\n');
});

test('CLI возвращает код 2 на неизвестную опцию и 1 на отсутствующий файл', (t) => {
  const badOption = run(['--nope']);
  assert.equal(badOption.status, 2);
  assert.match(badOption.stderr, /неизвестная опция/);

  const missing = run([join(tempDir(t), 'missing.csv')]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /не удалось прочитать/);
});

test('CLI не создаёт выходной файл при ошибке аргументов', (t) => {
  const output = join(tempDir(t), 'never.csv');
  const result = run(['--delimiter', '?', '-o', output]);
  assert.equal(result.status, 2);
  assert.equal(existsSync(output), false);
});
