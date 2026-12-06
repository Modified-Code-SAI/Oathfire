// Reading what was saved, or what someone else sent, without trusting its shape.

/** True for a plain object: not null, and not a list. */
export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A whole number from 0 up to `most`, whatever was given. Anything that is not a number above zero counts as 0. */
export const wholeUpTo = (x: unknown, most: number): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(Math.floor(x), most) : 0);

/** The plain object kept in a line of text. Null for text that cannot be read, or that holds anything else. */
export const objectFrom = (text: string): Record<string, unknown> | null => {
  try {
    const raw: unknown = JSON.parse(text);
    return isObject(raw) ? raw : null;
  } catch {
    return null;
  }
};
