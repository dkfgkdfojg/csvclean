import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  cleanCsv,
  detectColumnKinds,
  normalizeEmail,
  normalizePhone,
  normalizePrice,
  normalizeWhitespace,
} from '../src/clean.js';

const fixtures = join(import.meta.dirname, 'fixtures');

test('normalizeWhitespace схлопывает пробелы, NBSP и zero-width', () => {
  assert.equal(normalizeWhitespace('\u00A0 Иванов \t  Иван \u00A0'), 'Иванов Иван');
  assert.equal(normalizeWhitespace('a\u200Bb'), 'ab');
  assert.equal(normalizeWhitespace('   '), '');
});

test('normalizePhone приводит российские номера к +7XXXXXXXXXX', () => {
  const cases = new Map([
    ['8 (900) 123-45-67', '+79001234567'],
    ['+7 900 123-45-67', '+79001234567'],
    ['7-900-123-45-67', '+79001234567'],
    ['9001234567', '+79001234567'],
    ['8 900 123 45 67 доб. 5', null],
    ['12345', null],
    ['', ''],
  ]);

  for (const [input, expected] of cases) {
    const result = normalizePhone(input);
    if (expected === null) {
      assert.equal(result.valid, false, input);
      assert.equal(result.value, input.trim(), input);
    } else {
      assert.equal(result.valid, true, input);
      assert.equal(result.value, expected, input);
    }
  }
});

test('normalizePhone не помечает канонический номер изменённым', () => {
  const result = normalizePhone('+79001234567');
  assert.deepEqual(result, { value: '+79001234567', valid: true, changed: false });
});

test('normalizeEmail приводит к нижнему регистру и проверяет формат', () => {
  assert.deepEqual(normalizeEmail(' SALES@FLOWERS.RU '), {
    value: 'sales@flowers.ru',
    valid: true,
    changed: true,
  });
  assert.equal(normalizeEmail('bad-email').valid, false);
  assert.equal(normalizeEmail('ok@mail.ru').changed, false);
});

test('normalizePrice убирает пробелы, приводит запятую и валюту', () => {
  const cases = new Map([
    ['1 200,50', '1200.50'],
    ['1\u00A0200,50 ₽', '1200.50'],
    ['1.200,50', '1200.50'],
    ['2 000', '2000'],
    ['1200', '1200'],
    ['1200.5', '1200.50'],
    ['1 200,50 руб.', '1200.50'],
    ['-1 200,50', '-1200.50'],
    ['abc', null],
    ['1.2345', null],
    ['', ''],
  ]);

  for (const [input, expected] of cases) {
    const result = normalizePrice(input);
    if (expected === null) {
      assert.equal(result.valid, false, input);
      assert.equal(result.value, input.trim(), input);
    } else {
      assert.equal(result.valid, true, input);
      assert.equal(result.value, expected, input);
    }
  }
});

test('detectColumnKinds узнаёт телефон, email и цену по заголовкам', () => {
  const kinds = detectColumnKinds(['Название', 'Телефон', 'E-mail', 'Цена, руб.', 'Комментарий']);
  assert.deepEqual(kinds, [null, 'phone', 'email', 'price', null]);
});

test('detectColumnKinds учитывает ручные переопределения', () => {
  const kinds = detectColumnKinds(['Название', 'Контакт', 'Стоимость'], {
    phone: ['Контакт'],
    price: ['Стоимость'],
  });
  assert.deepEqual(kinds, [null, 'phone', 'price']);
});

test('cleanCsv чистит фикстуру и возвращает отчёт', () => {
  const input = readFileSync(join(fixtures, 'messy.csv'), 'utf8');
  const expected = readFileSync(join(fixtures, 'messy.clean.csv'), 'utf8');
  const { csv, report } = cleanCsv(input);

  assert.equal(csv, expected);
  assert.equal(report.input.delimiter, ';');
  assert.equal(report.input.dataRows, 6);
  assert.equal(report.output.dataRows, 4);
  assert.deepEqual(report.changes, {
    trimmedCells: 4,
    emptyRowsRemoved: 1,
    duplicatesRemoved: 1,
    phonesNormalized: 4,
    phonesInvalid: 1,
    emailsNormalized: 2,
    emailsInvalid: 1,
    pricesNormalized: 4,
    pricesInvalid: 1,
    formulaCells: 0,
    formulasEscaped: 0,
  });
  assert.deepEqual(report.detectedColumns, {
    phone: ['Телефон'],
    email: ['Email'],
    price: ['Цена'],
  });
});

test('cleanCsv дедуплицирует по ключевой колонке', () => {
  const input = 'Имя;Телефон\nПервый;+79001234567\nВторой;8 900 123-45-67\nТретий;+79007654321\n';
  const { csv, report } = cleanCsv(input, { key: 'Телефон' });

  assert.equal(csv, 'Имя;Телефон\nПервый;+79001234567\nТретий;+79007654321\n');
  assert.equal(report.changes.duplicatesRemoved, 1);
  assert.equal(report.output.dataRows, 2);
});

test('cleanCsv без заголовка обрабатывает все строки', () => {
  const input = 'Иван;8 900 123-45-67\ni@mail.ru;Иван\n';
  const { csv, report } = cleanCsv(input, { header: false, columns: { phone: ['#2'] } });

  assert.equal(report.input.dataRows, 2);
  assert.equal(csv, 'Иван;+79001234567\ni@mail.ru;Иван\n');
});

test('cleanCsv находит формулы и экранирует их по флагу', () => {
  const input = 'Имя;Заметка\nA;=1+1\nB;обычный текст\n';
  const plain = cleanCsv(input);
  assert.equal(plain.report.changes.formulaCells, 1);
  assert.equal(plain.report.changes.formulasEscaped, 0);
  assert.match(plain.report.warnings.join(' '), /--sanitize-formulas/);
  assert.match(plain.csv, /A;=1\+1/);

  const safe = cleanCsv(input, { sanitizeFormulas: true });
  assert.equal(safe.report.changes.formulasEscaped, 1);
  assert.match(safe.csv, /A;'=1\+1/);
});

test('cleanCsv умеет писать BOM и CRLF', () => {
  const { csv } = cleanCsv('a,b\n1,2\n', { bom: true, crlf: true });
  assert.equal(csv, '\uFEFFa,b\r\n1,2\r\n');
});

test('cleanCsv на пустом вводе возвращает пустой результат', () => {
  const { csv, report } = cleanCsv('');
  assert.equal(csv, '');
  assert.equal(report.input.records, 0);
  assert.equal(report.output.records, 0);
});
