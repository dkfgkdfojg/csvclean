# CsvClean — отчёт о сборке (задача #70)

Дата: 2026-12-01
Проект: `/home/mesopfile/Projects/income/csvclean`
Стек: Node.js 26.13.1, только стандартная библиотека, без npm-зависимостей.
Публикация, commit/push и сеть не выполнялись.

## Что сделано

- CSV-парсер и сериализатор: BOM, CRLF/LF/CR, кавычки, `""`, разделители
  `, ; \t |`, переводы строк внутри кавычек, автоопределение разделителя.
- Очистка:
  - trim и схлопывание пробелов, NBSP, zero-width;
  - удаление пустых строк;
  - удаление дублей после нормализации (вся строка или колонка `--key`);
  - телефоны → `+7XXXXXXXXXX`;
  - email → нижний регистр;
  - цены `1 200,50`, `1.200,50 ₽`, `1 200,50 руб.` → `1200.50`.
- Автоопределение колонок по заголовкам (рус/англ) и ручное переопределение,
  в том числе по номеру колонки `#2`.
- JSON-отчёт: вход/выход, определённые колонки, счётчики изменений, примеры
  (до 50, значения до 80 символов), предупреждения, пути файлов.
- Обнаружение CSV formula injection: предупреждение по умолчанию, экранирование
  апострофом через `--sanitize-formulas`.
- CLI: файлы и stdin/stdout, коды выхода 0/1/2, BOM/CRLF-флаги, `--quiet`.
- 28 тестов на `node:test`, фикстуры, README, SECURITY, MIT, GitHub Actions CI.

## Файлы

```
package.json
bin/csvclean.js
src/csv.js
src/clean.js
src/cli.js
src/index.js
test/csv.test.js
test/clean.test.js
test/cli.test.js
test/fixtures/messy.csv
test/fixtures/messy.clean.csv
README.md
SECURITY.md
LICENSE
.github/workflows/ci.yml
artifacts/csvclean-build.md
```

## Как запустить

```bash
cd /home/mesopfile/Projects/income/csvclean
npm test
node bin/csvclean.js test/fixtures/messy.csv -o /tmp/sample.clean.csv --report /tmp/sample.json
node bin/csvclean.js --help
```

Библиотека:

```js
import { cleanCsv } from './src/index.js';
const { csv, report } = cleanCsv(text, { key: 'Телефон' });
```

## Проверка

### `npm test`

```
ℹ tests 28
ℹ pass 28
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

Покрытие сценариев:

- `test/csv.test.js` (7): BOM/CRLF, пустые строки, финальный разделитель,
  пустой файл, автоопределение `; , \t |`, экранирование и round-trip,
  BOM/CRLF на выходе.
- `test/clean.test.js` (13): пробелы/NBSP/zero-width, телефоны (8/7/+7/10 цифр,
  добавочный, мусор), канонический номер без изменений, email, цены (запятая,
  точка, валюта, минус, мусор), определение и переопределение колонок, полная
  очистка фикстуры со сверкой с эталоном и отчётом, дедупликация по ключу,
  режим без заголовка, формулы и `sanitizeFormulas`, BOM/CRLF, пустой ввод.
- `test/cli.test.js` (8): help/version, полный прогон с CSV+JSON, путь по
  умолчанию, снятие BOM/CRLF, запись BOM/CRLF, stdin, коды 1/2, отсутствие
  выходного файла при ошибке аргументов.

### `npm run test:coverage`

```
all files | 95.40 % lines | 83.98 % branches | 94.29 % funcs
clean.js  | 98.32 % lines | 89.31 % branches | 95.24 % funcs
csv.js    | 97.76 % lines | 93.44 % branches | 100.00 % funcs
cli.js    | 88.50 % lines | 50.00 % branches | 85.71 % funcs
```

### Ручной сценарий

Команда:

```bash
node bin/csvclean.js test/fixtures/messy.csv -o /tmp/opencode/csvclean-demo/clean.csv --report /tmp/opencode/csvclean-demo/report.json
```

Результат (файл):

```
Название;Телефон;Email;Цена
Ромашка;+79001234567;sales@flowers.ru;1200.50
Василёк;+79007654321;info@flowers.ru;2000
Лютик;+79001234567;bad-email;1200.50
Клевер;12345;ok@mail.ru;abc
```

Отчёт: `records 7 → 5`, `dataRows 6 → 4`, `emptyRowsRemoved 1`,
`duplicatesRemoved 1`, `phonesNormalized 4`, `phonesInvalid 1`,
`emailsNormalized 2`, `emailsInvalid 1`, `pricesNormalized 4`,
`pricesInvalid 1`. Некорректные значения (`bad-email`, `12345`, `abc`)
сохранены как есть и попали в счётчики `*Invalid`.

## Ограничения

- Один телефон и один email на ячейку; несколько контактов в ячейке не
  разбираются, добавочные номера считаются некорректными.
- Заголовок — первая непустая строка. Без заголовка автоопределение колонок не
  работает, нужны переопределения вида `--phone-col '#2'`.
- Разделитель определяется только по первой строке; при неоднозначности нужен
  явный `--delimiter`.
- Цена `1.200` трактуется как 1200; неоднозначные `1200.000` могут быть поняты
  неверно. Точность ограничена двумя знаками после точки.
- Дубли сравниваются по очищенным значениям. Отчёт считает изменения во всех
  обработанных строках, включая ту, которая затем удалена как дубль (поэтому в
  фикстуре `phonesNormalized 4`, хотя в результате 4 строки).
- Формулы только обнаруживаются; по умолчанию не экранируются.
- Нет рекурсивной обработки каталогов, слияния прайсов и проверки контактов.

## Непроверенное

- GitHub Actions не запускался: репозитория и сети нет. Матрица `22.x/24.x/26.x`
  и YAML не проверены на реальном runner.
- Приложение проверено только на Node 26.13.1 (Linux). Node 22/24, Windows и
  macOS не запускались.
- Реальные выгрузки Excel/CRM, большие файлы и производительность не
  тестировались — только синтетические фикстуры.
- Поведение экранированных формул в Excel/LibreOffice/Google Sheets вручную не
  проверялось.
- Автоопределение нестандартных заголовков ограничено списком шаблонов; на
  чужих языках и необычных названиях колонок не проверялось.
- Не проверялось поведение при симлинках, нехватке прав и переполнении диска.
