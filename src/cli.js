import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import { cleanCsv } from './clean.js';

const USAGE = `csvclean ${pkg.version} — чистка CSV с прайсами и контактами

Использование:
  csvclean <input.csv> [опции]
  cat messy.csv | csvclean - -o clean.csv

Опции:
  -o, --output <file>        куда писать чистый CSV (по умолчанию <input>.clean.csv)
      --report <file>        сохранить JSON-отчёт в файл
      --delimiter <char>     , ; | tab или auto (по умолчанию auto)
      --key <column>         дедупликация по значению колонки (по умолчанию вся строка)
      --no-header            в CSV нет строки заголовка
      --no-dedup             не удалять дубли
      --bom                  записать BOM в начало результата
      --crlf                 писать переводы строк CRLF
      --sanitize-formulas    экранировать ячейки, похожие на формулы (=, +, @, -)
      --phone-col <names>    колонки телефонов через запятую
      --email-col <names>    колонки email через запятую
      --price-col <names>    колонки цен через запятую
      --quiet                не печатать отчёт в stdout
  -h, --help                 показать справку
  -v, --version              показать версию

Коды выхода: 0 — успех, 1 — ошибка выполнения, 2 — ошибка аргументов.
`;

function fail(message, code = 2) {
  process.stderr.write(`csvclean: ${message}\n`);
  process.exitCode = code;
  return null;
}

function parseDelimiter(raw) {
  if (raw === 'auto') return undefined;
  if (raw === 'tab' || raw === '\\t') return '\t';
  if (raw === ',' || raw === ';' || raw === '|') return raw;
  return null;
}

export function parseArgs(argv) {
  const options = {
    input: null,
    output: null,
    report: null,
    header: true,
    dedupe: true,
    bom: false,
    crlf: false,
    sanitizeFormulas: false,
    quiet: false,
    delimiter: undefined,
    key: null,
    columns: {},
    help: false,
    version: false,
  };

  const takeValue = (flag, index) => {
    const value = argv[index + 1];
    if (value === undefined || (value.startsWith('-') && value !== '-')) {
      throw new Error(`для ${flag} нужно значение`);
    }
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '-v' || arg === '--version') {
      options.version = true;
    } else if (arg === '-o' || arg === '--output') {
      options.output = takeValue(arg, i);
      i += 1;
    } else if (arg === '--report') {
      options.report = takeValue(arg, i);
      i += 1;
    } else if (arg === '--delimiter') {
      const value = takeValue(arg, i);
      const delimiter = parseDelimiter(value);
      if (delimiter === null) throw new Error(`неизвестный разделитель: ${value}`);
      options.delimiter = delimiter;
      i += 1;
    } else if (arg === '--key') {
      options.key = takeValue(arg, i);
      i += 1;
    } else if (arg === '--phone-col' || arg === '--email-col' || arg === '--price-col') {
      const kind = arg.slice(2, -4);
      options.columns[kind] = takeValue(arg, i)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      i += 1;
    } else if (arg === '--no-header') {
      options.header = false;
    } else if (arg === '--no-dedup') {
      options.dedupe = false;
    } else if (arg === '--bom') {
      options.bom = true;
    } else if (arg === '--crlf') {
      options.crlf = true;
    } else if (arg === '--sanitize-formulas') {
      options.sanitizeFormulas = true;
    } else if (arg === '--quiet') {
      options.quiet = true;
    } else if (arg.startsWith('-') && arg !== '-') {
      throw new Error(`неизвестная опция: ${arg}`);
    } else if (options.input === null) {
      options.input = arg;
    } else {
      throw new Error(`лишний аргумент: ${arg}`);
    }
  }

  return options;
}

function defaultOutputPath(input) {
  if (input === '-') return '-';
  const name = basename(input);
  if (/\.csv$/i.test(name)) return resolve(input.replace(/\.csv$/i, '.clean.csv'));
  return resolve(`${input}.clean.csv`);
}

export function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return fail(error.message);
  }

  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (options.version) {
    process.stdout.write(`${pkg.version}\n`);
    return;
  }
  if (!options.input) {
    return fail('не указан входной файл. Справка: csvclean --help');
  }

  const outputPath = options.output ?? defaultOutputPath(options.input);
  const reportPath = options.report ? resolve(options.report) : null;

  let text;
  try {
    text = options.input === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(options.input), 'utf8');
  } catch (error) {
    return fail(`не удалось прочитать ${options.input}: ${error.message}`, 1);
  }

  let result;
  try {
    result = cleanCsv(text, {
      header: options.header,
      dedupe: options.dedupe,
      bom: options.bom,
      crlf: options.crlf,
      sanitizeFormulas: options.sanitizeFormulas,
      delimiter: options.delimiter,
      key: options.key,
      columns: options.columns,
    });
  } catch (error) {
    return fail(`ошибка обработки: ${error.message}`, 1);
  }

  result.report.files = {
    input: options.input === '-' ? 'stdin' : resolve(options.input),
    output: outputPath === '-' ? 'stdout' : outputPath,
    report: reportPath,
  };

  try {
    if (outputPath === '-') {
      process.stdout.write(result.csv);
    } else {
      writeFileSync(outputPath, result.csv, 'utf8');
    }
    if (reportPath) {
      writeFileSync(reportPath, `${JSON.stringify(result.report, null, 2)}\n`, 'utf8');
    }
  } catch (error) {
    return fail(`не удалось записать результат: ${error.message}`, 1);
  }

  if (!options.quiet) {
    const target = outputPath === '-' ? process.stderr : process.stdout;
    target.write(`${JSON.stringify(result.report, null, 2)}\n`);
  }
}
