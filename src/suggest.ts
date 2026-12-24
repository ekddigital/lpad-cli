function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

/** The command a typo most likely meant, if any is close. */
export function suggestCommand(input: string, commands: string[]): string | null {
  const [best] = commands
    .map((command) => ({ command, score: distance(input, command) }))
    .sort((a, b) => a.score - b.score);
  return best && best.score <= 2 ? best.command : null;
}
