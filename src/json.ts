/**
 * Reading JSON with one meaning: an object that repeats a member is refused
 * (JSON.parse would silently keep the last), and the source text of chosen
 * top-level numbers is kept, so a number JSON.parse rounds can be told from
 * an exact one. One iterative pass over text JSON.parse has accepted, so
 * nesting depth costs no stack.
 */

export class JsonError extends Error {}

type Frame = { names: Set<string> | null; expectName: boolean };

/**
 * Parses `text`, refusing repeated members. For each member named in
 * `exactNumbers` on the top-level object whose value is a number, returns the
 * number's source text.
 */
export function parseStrict(text: string, exactNumbers: readonly string[] = []): { value: unknown; sources: Map<string, string> } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new JsonError('not JSON');
  }
  const sources = new Map<string, string>();
  const stack: Frame[] = [];
  /** A top-level member whose number to keep, until its value starts. */
  let capture: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const top = stack[stack.length - 1];
    if (capture !== null && c !== ':' && c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r') {
      if (c === '-' || (c >= '0' && c <= '9')) {
        let j = i;
        while (j < text.length && !',}] \t\n\r'.includes(text[j]!)) j++;
        sources.set(capture, text.slice(i, j));
        i = j - 1;
        capture = null;
        continue;
      }
      capture = null;
    }
    if (c === '{') stack.push({ names: new Set(), expectName: true });
    else if (c === '[') stack.push({ names: null, expectName: false });
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',' && top?.names) top.expectName = true;
    else if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (top?.names && top.expectName) {
        const name = JSON.parse(text.slice(i, j + 1)) as string;
        if (top.names.has(name)) throw new JsonError(`the member ${JSON.stringify(name)} appears twice`);
        top.names.add(name);
        top.expectName = false;
        if (stack.length === 1 && exactNumbers.includes(name)) capture = name;
      }
      i = j;
    }
  }
  return { value, sources };
}
