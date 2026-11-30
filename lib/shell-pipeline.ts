/** Starts a new line, indented two spaces, after each `;` and before each `&&`, `||` and `|` that joins commands in a shell line. Operators inside quotes or after a backslash stay in place. */
export function breakShellOperators(command: string): string {
  let out = "";
  let quote: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    if (char === "\\" && quote !== "'") {
      out += char + (command[i + 1] ?? "");
      i++;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      out += char;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      out += char;
      continue;
    }
    if (char === ";" && command[i + 1] !== ";" && command[i - 1] !== ";") {
      const rest = command.slice(i + 1).trimStart();
      out += rest ? ";\n  " : ";";
      i = command.length - rest.length - 1;
      continue;
    }
    const operator = command.startsWith("&&", i) ? "&&" : command.startsWith("||", i) ? "||" : char === "|" && command[i - 1] !== ">" ? "|" : null;
    if (!operator) {
      out += char;
      continue;
    }
    out = `${out.trimEnd()}\n  ${operator}`;
    i += operator.length - 1;
  }
  return out;
}
