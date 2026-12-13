type JsonRequest = Omit<RequestInit, 'body'> & { body?: unknown };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function requestJson<Result>(
  path: string,
  { body, headers: initialHeaders, ...options }: JsonRequest = {},
): Promise<Result> {
  const headers = new Headers(initialHeaders);
  headers.set('Accept', 'application/json');
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(new URL(path, window.location.origin), {
    ...options,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : 'The request could not be completed. Please try again.';
    throw new ApiError(message, response.status);
  }

  return (await response.json()) as Result;
}
