// Small pieces of writing that the menus and the display in play all do the same way.

/** Makes a piece of text safe to put inside markup. Names typed by other players pass through here. */
export const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A number as people write it: rounded, with commas at the thousands. */
export const whole = (n: number): string => Math.round(n).toLocaleString('en-US');

/** A count with its word: "1 bout", "3 bouts". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
