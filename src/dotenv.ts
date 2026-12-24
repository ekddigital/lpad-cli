/** Quote a value so that dotenv loaders read back exactly what was stored. */
export function formatEnvValue(value: string): string {
  if (/^[A-Za-z0-9_\-./:@,+=]*$/.test(value)) return value;
  const multiline = /[\r\n]/.test(value);
  if (!multiline && !value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !value.includes("\\")) {
    return `"${value.replace(/\r/g, "\\r").replace(/\n/g, "\\n")}"`;
  }
  if (!value.includes("'")) return `'${value}'`;
  return `\`${value}\``;
}
