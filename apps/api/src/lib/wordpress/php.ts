// The values of PHP's serialize(), which Bricks stores its pages in. Only arrays and plain values:
// objects are refused, and nothing is run

const MAX_DEPTH = 40;

export function unserialize(input: string): unknown {
  const data = Buffer.from(input, 'utf8');
  let at = 0;
  const until = (end: string) => {
    const index = data.indexOf(end, at);
    if (index < 0) throw new Error('Cut off');
    const result = data.toString('utf8', at, index);
    at = index + end.length;
    return result;
  };
  const value = (depth: number): unknown => {
    if (depth > MAX_DEPTH) throw new Error('Too deep');
    const type = String.fromCharCode(data[at] ?? 0);
    at += 2;
    switch (type) {
      case 'N': return null;
      case 'b': return until(';') === '1';
      case 'i':
      case 'd': return Number(until(';'));
      case 's': {
        const length = Number(until(':'));
        const text = data.toString('utf8', at + 1, at + 1 + length);
        at += length + 3;
        return text;
      }
      case 'a': {
        const count = Number(until(':'));
        at += 1;
        const result: Array<[string, unknown]> = [];
        for (let i = 0; i < count && at < data.length; i++) result.push([String(value(depth + 1)), value(depth + 1)]);
        at += 1;
        return result.every(([key], index) => key === String(index)) ? result.map(([, item]) => item) : Object.fromEntries(result);
      }
      default: throw new Error('Not a value that can be read');
    }
  };
  return value(0);
}
