export function isSocketAuthFailure(message: string): boolean {
  return /(access token|jwt|authentication|unauthori[sz]ed).*(expired|invalid|failed|required)|token has expired/i.test(
    message,
  );
}
