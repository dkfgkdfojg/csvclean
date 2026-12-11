const BOM = '\uFEFF';

export function detectDelimiter(text) {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/, 1)[0] ?? '';
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = -1;

  for (const delimiter of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i += 1) {
      const char = firstLine[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (!inQuotes && char === delimiter) {
        count += 1;
      }
    }
    if (count > bestCount) {
      bestCount = count;
      best = delimiter;
    }
  }

  return bestCount > 0 ? best : ',';
}

export function parseCsv(text, options = {}) {
  const source = String(text);
  const hadBom = source.startsWith(BOM);
  const body = hadBom ? source.slice(BOM.length) : source;
  const hadCrlf = /\r\n|\r/.test(body);
  const delimiter = options.delimiter ?? detectDelimiter(body);

  const rows = [];
  let row = [];
  let field = '';
  let fieldQuoted = false;
  let inQuotes = false;
  let i = 0;

  const endField = () => {
    row.push(field);
    field = '';
    fieldQuoted = false;
  };

  while (i < body.length) {
    const char = body[i];

    if (inQuotes) {
      if (char === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      if (char === '\r') {
        field += '\n';
        i += body[i + 1] === '\n' ? 2 : 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (char === '"' && field === '' && !fieldQuoted) {
      inQuotes = true;
      fieldQuoted = true;
      i += 1;
      continue;
    }

    if (char === delimiter) {
      endField();
      i += 1;
      continue;
    }

    if (char === '\n' || char === '\r') {
      const isBlank = row.length === 0 && field === '' && !fieldQuoted;
      if (isBlank) {
        rows.push([]);
      } else {
        endField();
        rows.push(row);
      }
      row = [];
      field = '';
      fieldQuoted = false;
      i += char === '\r' && body[i + 1] === '\n' ? 2 : 1;
      continue;
    }

    field += char;
    i += 1;
  }

  if (row.length > 0 || field !== '' || fieldQuoted) {
    endField();
    rows.push(row);
  }

  return { rows, delimiter, hadBom, hadCrlf };
}

function needsQuoting(value, delimiter) {
  if (value === '') return false;
  if (value.includes(delimiter) || /[",\r\n]/.test(value)) return true;
  return /^\s|\s$/.test(value);
}

export function serializeCsv(rows, options = {}) {
  const delimiter = options.delimiter ?? ',';
  const eol = options.crlf ? '\r\n' : '\n';
  const prefix = options.bom ? BOM : '';
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        const value = cell == null ? '' : String(cell);
        if (!needsQuoting(value, delimiter)) return value;
        return `"${value.replaceAll('"', '""')}"`;
      })
      .join(delimiter),
  );

  return prefix + lines.join(eol) + (lines.length > 0 ? eol : '');
}
