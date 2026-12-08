import { describe, expect, it } from 'vitest';
import { type RulesFetch, RulesError, releaseRules, sameRules } from './rulesRelease';

const PROJECT = 'demo-oathfire';
const RELEASE = `projects/${PROJECT}/releases/cloud.firestore`;
const RULES = "rules_version = '2';\nservice cloud.firestore {}\n";

/** A stand-in for Firebase's rules service: answers from a table, and keeps every call made. */
const service = (answers: Record<string, { status: number; body?: unknown }>) => {
  const calls: Array<{ method: string; path: string; body?: unknown; headers: Record<string, string> }> = [];
  const fetch: RulesFetch = async (url, init) => {
    const path = url.replace('https://firebaserules.googleapis.com/v1/', '');
    calls.push({ method: init.method, path, headers: init.headers, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
    const answer = answers[`${init.method} ${path}`] ?? { status: 500, body: { error: { message: 'not expected' } } };
    return { status: answer.status, text: async () => JSON.stringify(answer.body ?? {}) };
  };
  return { fetch, calls };
};

const live = (content: string) => ({
  [`GET ${RELEASE}`]: { status: 200, body: { name: RELEASE, rulesetName: `projects/${PROJECT}/rulesets/old` } },
  [`GET projects/${PROJECT}/rulesets/old`]: { status: 200, body: { name: `projects/${PROJECT}/rulesets/old`, source: { files: [{ name: 'firestore.rules', content }] } } },
});

describe('putting the database rules live', () => {
  it('leaves the live rules alone when they are already the file', async () => {
    const { fetch, calls } = service(live(RULES.replace(/\n/g, '\r\n') + '   \n'));
    expect(await releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).toEqual({ kind: 'same', ruleset: `projects/${PROJECT}/rulesets/old` });
    expect(calls.map((c) => c.method)).toEqual(['GET', 'GET']);
  });

  it('sends the file and points the live rules at it when they differ', async () => {
    const { fetch, calls } = service({
      ...live("rules_version = '2';\nservice cloud.firestore { /* older */ }\n"),
      [`POST projects/${PROJECT}/rulesets`]: { status: 200, body: { name: `projects/${PROJECT}/rulesets/new` } },
      [`PATCH ${RELEASE}`]: { status: 200, body: { name: RELEASE, rulesetName: `projects/${PROJECT}/rulesets/new` } },
    });
    expect(await releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).toEqual({
      kind: 'published', ruleset: `projects/${PROJECT}/rulesets/new`, was: `projects/${PROJECT}/rulesets/old`,
    });
    expect(calls[2]?.body).toEqual({ source: { files: [{ name: 'firestore.rules', content: RULES }] } });
    expect(calls[3]?.body).toEqual({ release: { name: RELEASE, rulesetName: `projects/${PROJECT}/rulesets/new` } });
    // Every call is signed, and counted against the Firebase project.
    for (const call of calls) expect(call.headers).toMatchObject({ authorization: 'Bearer t', 'x-goog-user-project': PROJECT });
  });

  it('makes the release when the project has never had one', async () => {
    const { fetch, calls } = service({
      [`GET ${RELEASE}`]: { status: 404, body: { error: { message: 'not found' } } },
      [`POST projects/${PROJECT}/rulesets`]: { status: 200, body: { name: `projects/${PROJECT}/rulesets/new` } },
      [`POST projects/${PROJECT}/releases`]: { status: 200, body: {} },
    });
    expect(await releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).toEqual({ kind: 'published', ruleset: `projects/${PROJECT}/rulesets/new`, was: null });
    expect(calls[2]?.body).toEqual({ name: RELEASE, rulesetName: `projects/${PROJECT}/rulesets/new` });
  });

  it('says so, without sending anything, when the deploy account may not read the rules', async () => {
    const { fetch, calls } = service({ [`GET ${RELEASE}`]: { status: 403, body: { error: { message: 'The caller does not have permission' } } } });
    expect(await releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).toEqual({ kind: 'not allowed', status: 403, detail: 'The caller does not have permission' });
    expect(calls).toHaveLength(1);
  });

  it('says so when it may read the rules but not publish them', async () => {
    const { fetch } = service({
      ...live('older'),
      [`POST projects/${PROJECT}/rulesets`]: { status: 403, body: { error: { message: 'no' } } },
    });
    expect((await releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).kind).toBe('not allowed');
  });

  it('passes on why Firebase turned the file down', async () => {
    const { fetch } = service({
      ...live('older'),
      [`POST projects/${PROJECT}/rulesets`]: { status: 400, body: { error: { message: 'Compilation errors in firestore.rules' } } },
    });
    expect(await releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).toEqual({ kind: 'refused', detail: 'Compilation errors in firestore.rules' });
  });

  it('fails on an answer nobody expects', async () => {
    const { fetch } = service({ [`GET ${RELEASE}`]: { status: 503, body: 'down' } });
    await expect(releaseRules({ project: PROJECT, content: RULES, token: 't', fetch })).rejects.toBeInstanceOf(RulesError);
  });

  it('reads two copies of the rules as the same whatever their line endings', () => {
    expect(sameRules('a\r\nb  \r\n', 'a\nb\n')).toBe(true);
    expect(sameRules('a\nb', 'a\nc')).toBe(false);
  });
});
