import { parseCsv, serializeCsv } from './csv.js';

const KIND_PATTERNS = {
  email: ['email', 'e-mail', 'mail', 'почта', 'почт'],
  phone: ['phone', 'telephone', 'tel', 'mobile', 'моб', 'телефон', 'сотов', 'whatsapp', 'viber'],
  price: ['price', 'cost', 'amount', 'цена', 'цены', 'стоимост', 'сумм', 'прайс', 'тариф', 'руб'],
};

const KIND_ORDER = ['email', 'phone', 'price'];
const KNOWN_KINDS = new Set(KIND_ORDER);

export function normalizeWhitespace(value) {
  return String(value ?? '')
    .replace(/[\u00A0\u202F\u2007]/g, ' ')
    .replace(/\u200B/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function headerKey(value) {
  return normalizeWhitespace(value)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export function detectColumnKinds(headerRow = [], overrides = {}) {
  const keys = headerRow.map(headerKey);
  const kinds = new Array(headerRow.length).fill(null);

  const explicit = new Map();
  for (const [kind, names] of Object.entries(overrides)) {
    if (!KIND_PATTERNS[kind]) continue;
    const list = (Array.isArray(names) ? names : [names]).map(headerKey).filter(Boolean);
    if (list.length > 0) explicit.set(kind, new Set(list));
  }

  for (let i = 0; i < keys.length; i += 1) {
    if (!keys[i]) continue;
    for (const kind of explicit.keys()) {
      if (explicit.get(kind).has(keys[i])) {
        kinds[i] = kind;
        break;
      }
    }
  }

  for (let i = 0; i < keys.length; i += 1) {
    if (kinds[i] || !keys[i]) continue;
    for (const kind of KIND_ORDER) {
      if (KIND_PATTERNS[kind].some((pattern) => keys[i].includes(headerKey(pattern)))) {
        kinds[i] = kind;
        break;
      }
    }
  }

  return kinds;
}

export function normalizePhone(raw) {
  const original = String(raw ?? '').trim();
  if (original === '') return { value: '', valid: true, changed: false };

  const digits = original.replace(/\D/g, '');
  let value;

  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) {
    value = `+7${digits.slice(1)}`;
  } else if (digits.length === 10) {
    value = `+7${digits}`;
  } else {
    return { value: original, valid: false, changed: false };
  }

  return { value, valid: true, changed: value !== original };
}

export function normalizeEmail(raw) {
  const original = String(raw ?? '').trim();
  const value = original.toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
  return { value, valid, changed: value !== original };
}

function parseDecimalBody(body) {
  const separators = [...body].filter((char) => char === '.' || char === ',');
  if (separators.length === 0) return { integer: body, fraction: '' };

  const lastSeparator = Math.max(body.lastIndexOf('.'), body.lastIndexOf(','));
  const tail = body.slice(lastSeparator + 1);
  if (!/^\d+$/.test(tail)) return null;

  if (tail.length <= 2) {
    return {
      integer: body.slice(0, lastSeparator),
      fraction: tail,
    };
  }

  if (tail.length === 3) {
    const groups = body.split(/[.,]/);
    if (groups.length > 1 && groups.every((group, index) => (index === 0 ? /^\d{1,3}$/.test(group) : /^\d{3}$/.test(group)))) {
      return { integer: groups.join(''), fraction: '' };
    }
    return null;
  }

  return null;
}

export function normalizePrice(raw) {
  const original = String(raw ?? '').trim();
  if (original === '') return { value: '', valid: true, changed: false };

  const compact = original.replace(/[\u00A0\u202F\u2007]/g, ' ').replace(/\s+/g, '');
  const sign = compact.startsWith('-') ? '-' : '';
  const body = compact.replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');

  if (body === '' || !/\d/.test(body)) {
    return { value: original, valid: false, changed: false };
  }

  const parsedValue = parseDecimalBody(body);
  if (!parsedValue) {
    return { value: original, valid: false, changed: false };
  }

  let integer = parsedValue.integer.replace(/[.,]/g, '');
  let fraction = parsedValue.fraction;
  if (integer === '') integer = '0';
  integer = integer.replace(/^0+(?=\d)/, '');
  if (fraction.length === 1) fraction = `${fraction}0`;

  const value = `${sign}${integer}${fraction ? `.${fraction}` : ''}`;
  return { value, valid: true, changed: value !== original };
}

export function looksLikeFormula(value) {
  return /^[=+@\t\r]/.test(value) || /^-\S/.test(value);
}

function truncate(value, limit = 80) {
  const text = String(value ?? '');
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

export function cleanCsv(text, options = {}) {
  const useHeader = options.header !== false;
  const maxExamples = options.maxExamples ?? 50;
  const parsed = parseCsv(text, { delimiter: options.delimiter });

  const changes = {
    trimmedCells: 0,
    emptyRowsRemoved: 0,
    duplicatesRemoved: 0,
    phonesNormalized: 0,
    phonesInvalid: 0,
    emailsNormalized: 0,
    emailsInvalid: 0,
    pricesNormalized: 0,
    pricesInvalid: 0,
    formulaCells: 0,
    formulasEscaped: 0,
  };
  const examples = [];
  const warnings = [];

  const addExample = (row, column, kind, from, to) => {
    if (examples.length >= maxExamples) return;
    examples.push({ row, column, kind, from: truncate(from), to: truncate(to) });
  };

  const rows = parsed.rows;
  let headerIndex = -1;
  let headerRow = [];

  if (useHeader) {
    headerIndex = rows.findIndex((row) => row.some((cell) => normalizeWhitespace(cell) !== ''));
    if (headerIndex === -1) {
      headerRow = [];
    } else {
      headerRow = rows[headerIndex];
      for (let i = 0; i < headerIndex; i += 1) changes.emptyRowsRemoved += 1;
    }
  }

  const cleanHeader = headerRow.map((cell) => {
    const value = normalizeWhitespace(cell);
    if (value !== cell) changes.trimmedCells += 1;
    return value;
  });

  const kinds = detectColumnKinds(cleanHeader, options.columns ?? {});
  const columnName = (index) => cleanHeader[index] || `#${index + 1}`;

  for (const [kind, names] of Object.entries(options.columns ?? {})) {
    if (!KNOWN_KINDS.has(kind)) continue;
    for (const name of (Array.isArray(names) ? names : [names])) {
      const match = /^#(\d+)$/.exec(String(name).trim());
      if (match) {
        kinds[Number(match[1]) - 1] = kind;
      }
    }
  }

  let keyIndex = null;
  if (options.key) {
    if (!useHeader) {
      warnings.push('Ключ дедупликации игнорируется без заголовка.');
    } else {
      const wanted = headerKey(options.key);
      keyIndex = cleanHeader.findIndex((cell) => headerKey(cell) === wanted);
      if (keyIndex === -1) {
        warnings.push(`Колонка ключа "${options.key}" не найдена, дедупликация по всей строке.`);
      }
    }
  }

  const outputRows = [];
  const seen = new Set();
  const start = useHeader && headerIndex >= 0 ? headerIndex + 1 : 0;
  let dataRows = 0;

  for (let rowIndex = start; rowIndex < rows.length; rowIndex += 1) {
    const sourceRow = rows[rowIndex];
    dataRows += 1;

    if (sourceRow.length === 0 || sourceRow.every((cell) => normalizeWhitespace(cell) === '')) {
      changes.emptyRowsRemoved += 1;
      continue;
    }

    const line = rowIndex + 1;
    const cleanRow = [];

    for (let column = 0; column < sourceRow.length; column += 1) {
      const originalCell = sourceRow[column];
      let value = normalizeWhitespace(originalCell);
      const kind = kinds[column] ?? null;

      if (value !== originalCell) {
        changes.trimmedCells += 1;
        addExample(line, columnName(column), 'trim', originalCell, value);
      }

      if (kind === 'phone') {
        const result = normalizePhone(value);
        if (!result.valid) {
          changes.phonesInvalid += 1;
          addExample(line, columnName(column), 'phone-invalid', value, value);
        }
        if (result.changed) {
          changes.phonesNormalized += 1;
          addExample(line, columnName(column), 'phone', value, result.value);
        }
        value = result.value;
      } else if (kind === 'email') {
        const result = normalizeEmail(value);
        if (!result.valid) {
          changes.emailsInvalid += 1;
          addExample(line, columnName(column), 'email-invalid', value, result.value);
        }
        if (result.changed) {
          changes.emailsNormalized += 1;
          addExample(line, columnName(column), 'email', value, result.value);
        }
        value = result.value;
      } else if (kind === 'price') {
        const result = normalizePrice(value);
        if (!result.valid) {
          changes.pricesInvalid += 1;
          addExample(line, columnName(column), 'price-invalid', value, value);
        } else if (result.changed) {
          changes.pricesNormalized += 1;
          addExample(line, columnName(column), 'price', value, result.value);
        }
        value = result.value;
      }

      if (!kind && looksLikeFormula(value)) {
        changes.formulaCells += 1;
        if (options.sanitizeFormulas) {
          value = `'${value}`;
          changes.formulasEscaped += 1;
        }
        addExample(line, columnName(column), 'formula', originalCell, value);
      }

      cleanRow.push(value);
    }

    if (options.dedupe !== false) {
      const key = keyIndex !== null ? (cleanRow[keyIndex] ?? '') : cleanRow.join('\u0000');
      if (seen.has(key)) {
        changes.duplicatesRemoved += 1;
        continue;
      }
      seen.add(key);
    }

    outputRows.push(cleanRow);
  }

  if (changes.formulaCells > 0 && !options.sanitizeFormulas) {
    warnings.push(
      `Найдено ячеек, похожих на формулы: ${changes.formulaCells}. Запустите с --sanitize-formulas, чтобы экранировать их.`,
    );
  }

  const outputHeader = useHeader && headerIndex >= 0 ? [cleanHeader] : [];
  const outputAll = [...outputHeader, ...outputRows];
  const outputColumns = cleanHeader.length
    || outputRows.reduce((max, row) => Math.max(max, row.length), 0);

  const detectedColumns = {};
  for (let i = 0; i < kinds.length; i += 1) {
    if (!kinds[i]) continue;
    detectedColumns[kinds[i]] ??= [];
    detectedColumns[kinds[i]].push(columnName(i));
  }

  const report = {
    input: {
      records: rows.length,
      dataRows,
      columns: headerRow.length,
      delimiter: parsed.delimiter === '\t' ? 'tab' : parsed.delimiter,
      bom: parsed.hadBom,
      crlf: parsed.hadCrlf,
    },
    output: {
      records: outputAll.length,
      dataRows: outputRows.length,
      columns: outputColumns,
      bom: Boolean(options.bom),
      crlf: Boolean(options.crlf),
    },
    detectedColumns,
    changes,
    examples,
    warnings,
  };

  const csv = serializeCsv(outputAll, {
    delimiter: parsed.delimiter,
    bom: Boolean(options.bom),
    crlf: Boolean(options.crlf),
  });

  return {
    csv,
    report,
    rows: outputAll,
    header: useHeader && headerIndex >= 0 ? cleanHeader : null,
    delimiter: parsed.delimiter,
  };
}
