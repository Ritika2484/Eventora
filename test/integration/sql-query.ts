type LoggedQuery = { query: string; params: string };

export function postgresRowLimit({ query, params }: LoggedQuery) {
  const limit = /\bLIMIT\s+(?:\$(\d+)|(\d+))\b/i.exec(query);
  if (!limit) {
    return undefined;
  }

  const [, parameter, literal] = limit;
  const value = parameter
    ? (JSON.parse(params) as unknown[])[Number(parameter) - 1]
    : literal;
  if (typeof value !== 'number' && typeof value !== 'string') {
    return undefined;
  }

  const rows = Number(value);
  return Number.isSafeInteger(rows) && rows >= 0 ? rows : undefined;
}
