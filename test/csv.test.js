import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectDelimiter, parseCsv, serializeCsv } from '../src/csv.js';

test('parseCsv убирает BOM и нормализует CRLF', () => {
  const text = '\uFEFFname,note\r\n"Smith, J","line1\r\nline2"\r\n"say ""hi""",end\r\n';
  const parsed = parseCsv(text);

  assert.equal(parsed.hadBom, true);
  assert.equal(parsed.hadCrlf, true);
  assert.equal(parsed.delimiter, ',');
  assert.deepEqual(parsed.rows, [
    ['name', 'note'],
    ['Smith, J', 'line1\nline2'],
    ['say "hi"', 'end'],
  ]);
});

test('parseCsv сохраняет пустые строки и не добавляет строку после финального перевода', () => {
  const parsed = parseCsv('a\n\nb\n');
  assert.deepEqual(parsed.rows, [['a'], [], ['b']]);
});

test('parseCsv поддерживает завершающий разделитель', () => {
  const parsed = parseCsv('a,b,\n1,2,\n');
  assert.deepEqual(parsed.rows, [
    ['a', 'b', ''],
    ['1', '2', ''],
  ]);
});

test('parseCsv понимает пустые файлы', () => {
  assert.deepEqual(parseCsv('').rows, []);
  assert.deepEqual(parseCsv('\n\n').rows, [[], []]);
});

test('detectDelimiter выбирает ; , tab и | по первой строке', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(detectDelimiter('a|b|c\n1|2|3'), '|');
  assert.equal(detectDelimiter('\uFEFFa;b\n1;2'), ';');
});

test('serializeCsv экранирует кавычки, разделители и переводы строк', () => {
  const rows = [['a,b', 'x"y', 'line\nz', ' lead', 'trail ']];
  const text = serializeCsv(rows, { delimiter: ',' });
  assert.equal(text, '"a,b","x""y","line\nz"," lead","trail "\n');
  assert.deepEqual(parseCsv(text).rows, rows);
});

test('serializeCsv добавляет BOM и CRLF только по флагам', () => {
  const text = serializeCsv([['a', 'b']], { bom: true, crlf: true });
  assert.equal(text, '\uFEFFa,b\r\n');
});
