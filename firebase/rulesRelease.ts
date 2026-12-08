// Puts firestore.rules live in the real Firebase project, through Firebase's rules service, if what is live is not
// already the same. publish-rules.mts runs it from the checks on main, signed in as the match server's deploy
// account (see firebase/README.md). Nothing here is run by the game or the match server.

const SERVICE = 'https://firebaserules.googleapis.com/v1';

/** The part of fetch this needs. A test hands in a stand-in. */
export type RulesFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

export type ReleaseOutcome =
  /** What is live is already the file: nothing was done. */
  | { kind: 'same'; ruleset: string }
  /** The file is live now. */
  | { kind: 'published'; ruleset: string; was: string | null }
  /** The deploy account may not read or publish the rules (the one-time step in firebase/README.md is not done). */
  | { kind: 'not allowed'; status: number; detail: string }
  /** Firebase turned the file down: it does not compile. */
  | { kind: 'refused'; detail: string };

/** Something went wrong that is neither of the above: an answer nobody expects. */
export class RulesError extends Error {}

export interface ReleaseOptions {
  project: string;
  /** firestore.rules as it is in the repository. */
  content: string;
  /** A Google access token for the deploy account. */
  token: string;
  fetch: RulesFetch;
}

/** The same rules, whatever the line endings and the space at the ends of lines. */
export const sameRules = (a: string, b: string): boolean => {
  const plain = (s: string) => s.replace(/\r\n/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n').trim();
  return plain(a) === plain(b);
};

/** The short reason in an error answer, or the start of the answer. */
const reason = (body: string): string => {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } };
    if (typeof parsed.error?.message === 'string') return parsed.error.message;
  } catch {
    // Not JSON: the start of it will do.
  }
  return body.slice(0, 300);
};

export const releaseRules = async ({ project, content, token, fetch }: ReleaseOptions): Promise<ReleaseOutcome> => {
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    // The calls are counted against the Firebase project, not the deploy account's own project, where the
    // rules service is not switched on.
    'x-goog-user-project': project,
  };
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${SERVICE}/${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    return { status: res.status, text, json: () => JSON.parse(text) as Record<string, unknown> };
  };
  const release = `projects/${project}/releases/cloud.firestore`;

  const live = await call('GET', release);
  if (live.status === 401 || live.status === 403) return { kind: 'not allowed', status: live.status, detail: reason(live.text) };
  let was: string | null = null;
  if (live.status === 200) {
    was = String(live.json().rulesetName ?? '') || null;
    if (was) {
      const ruleset = await call('GET', was);
      if (ruleset.status === 401 || ruleset.status === 403) return { kind: 'not allowed', status: ruleset.status, detail: reason(ruleset.text) };
      if (ruleset.status !== 200) throw new RulesError(`Reading the live rules answered ${ruleset.status}: ${reason(ruleset.text)}`);
      const files = (ruleset.json().source as { files?: Array<{ content?: unknown }> } | undefined)?.files ?? [];
      if (files.length === 1 && typeof files[0]?.content === 'string' && sameRules(files[0].content, content)) return { kind: 'same', ruleset: was };
    }
  } else if (live.status !== 404) {
    throw new RulesError(`Asking which rules are live answered ${live.status}: ${reason(live.text)}`);
  }

  const made = await call('POST', `projects/${project}/rulesets`, { source: { files: [{ name: 'firestore.rules', content }] } });
  if (made.status === 401 || made.status === 403) return { kind: 'not allowed', status: made.status, detail: reason(made.text) };
  if (made.status === 400) return { kind: 'refused', detail: reason(made.text) };
  if (made.status !== 200) throw new RulesError(`Sending the rules answered ${made.status}: ${reason(made.text)}`);
  const ruleset = String(made.json().name ?? '');
  if (!ruleset) throw new RulesError(`Sending the rules gave no name back: ${made.text.slice(0, 300)}`);

  // A project whose rules were only ever published in the console has the release already; the first publish
  // from here to a project without one makes it.
  const put = live.status === 404
    ? await call('POST', `projects/${project}/releases`, { name: release, rulesetName: ruleset })
    : await call('PATCH', release, { release: { name: release, rulesetName: ruleset } });
  if (put.status === 401 || put.status === 403) return { kind: 'not allowed', status: put.status, detail: reason(put.text) };
  if (put.status !== 200) throw new RulesError(`Putting the rules live answered ${put.status}: ${reason(put.text)}`);
  return { kind: 'published', ruleset, was };
};
