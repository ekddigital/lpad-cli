const SECRET_NAME =
  /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|_KEY$|DATABASE_URL|_DSN$/i;

/** True when a variable is probably sensitive, whether or not it is flagged. */
export function looksSecret(key: string, value = ""): boolean {
  if (/\/\/[^/@\s]+:[^/@\s]+@/.test(value)) return true; // user:password@host
  return !key.startsWith("NEXT_PUBLIC_") && SECRET_NAME.test(key);
}
