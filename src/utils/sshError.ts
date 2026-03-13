const AUTHENTICATION_PATTERNS = [
  /all configured authentication methods failed/i,
  /authentication failed/i,
  /permission denied/i,
  /access denied/i,
  /userauth/i,
  /unable to authenticate/i
];

export function isAuthenticationError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return AUTHENTICATION_PATTERNS.some((pattern) => pattern.test(message));
}
