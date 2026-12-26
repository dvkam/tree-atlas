function* csv(text: string, delimiter: "," | ";"): Generator<string[], void> {
  let row = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === delimiter || c === "\n")) {
      row.push(field);
      field = "";
      if (c === "\n") {
        yield row;
        row = [];
      }
    } else if (c !== "\r" || quoted) field += c;
  }
  if (quoted) throw Error("Unclosed CSV quote");
  if (field || row.length) {
    row.push(field);
    yield row;
  }
}
export function* records(
  text: string,
  delimiter: "," | ";" = ",",
): Generator<Record<string, string>> {
  const iterator = csv(text, delimiter);
  const headers = iterator.next().value;
  if (!headers || headers.some((key) => !key.trim()) || new Set(headers).size !== headers.length)
    throw Error("Missing or repeated CSV header");
  for (const row of iterator) {
    if (row.length === 1 && row[0] === "") continue;
    if (row.length !== headers.length) throw Error(`CSV columns ${row.length}/${headers.length}`);
    yield Object.fromEntries(headers.map((k, i) => [k, row[i] ?? ""]));
  }
}
