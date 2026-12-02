// Checks firestore.rules, and the game's code for reading and writing saves, against Firebase's stand-in
// database on this computer. Nothing here touches the real project. Run it from the repository's folder
// (it needs Java), and do so before publishing a change to the rules:
//
//   npx --yes firebase-tools@15.36.0 emulators:exec --config firebase/firebase.json --only firestore \
//     --project demo-oathfire "npx tsx firebase/check-rules.mts"
import { formsOf } from '../src/sim/data';
import { type Fetch, SaveError, readSave, saveAddress, saveFields, writeSave } from '../src/sim/net/firestore';
import { type Progress, sameProgress } from '../src/sim/progress';

const PROJECT = 'demo-oathfire';
const HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8089';
const fetchVia: Fetch = (url, init) => fetch(url.replace('https://firestore.googleapis.com', `http://${HOST}`), init as RequestInit) as never;
const opts = { project: PROJECT, fetch: fetchVia };

// The stand-in database takes unsigned tokens, so any account can be played.
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid: string) => {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid, iat: now, exp: now + 3600, auth_time: now, firebase: { sign_in_provider: 'google.com' } })}.`;
};

let failed = 0;
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); if (!ok) failed++; };
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return e instanceof SaveError ? e.status : -1; } };
const raw = async (uid: string, tok: string | null, method: string, body?: unknown) => {
  const res = await fetchVia(saveAddress(uid, PROJECT), { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return res.status;
};

const [, sparkFan] = formsOf('pyromancer', 'primary') as [string, string];
const thirdQ = formsOf('pyromancer', 'q')[2]!;
const ann: Progress = {
  heroes: { pyromancer: { earned: [sparkFan, thirdQ], total: 245, chosen: { primary: sparkFan, q: thirdQ } } },
  settings: { sensitivity: 1.35, fov: 100, volume: 0.8, music: 0.5, invertY: false, showFps: true, difficulty: 'hard', name: 'Ann' },
};

check('a new player has no save yet', (await readSave('ann', token('ann'), opts)) === null);
check('a player can write their own save', (await status(writeSave('ann', token('ann'), ann, opts))) === 200);
const back = await readSave('ann', token('ann'), opts);
check('and read it back exactly as written', back !== null && sameProgress(back, ann), JSON.stringify(back));
check('a second write replaces the first', (await status(writeSave('ann', token('ann'), { ...ann, settings: { name: 'Ann2' } }, opts))) === 200 && (await readSave('ann', token('ann'), opts))?.settings.name === 'Ann2');
check("another player cannot read it", (await status(readSave('ann', token('bob'), opts))) === 403);
check("another player cannot write it", (await status(writeSave('ann', token('bob'), ann, opts))) === 403);
check('nobody signed in cannot read it', (await raw('ann', null, 'GET')) === 403);
check('nobody signed in cannot write it', (await raw('ann', null, 'PATCH', { fields: saveFields(ann) })) === 403);
check('a save with something extra in it is refused', (await raw('ann', token('ann'), 'PATCH', { fields: { ...saveFields(ann), email: { stringValue: 'x@y.z' } } })) === 403);
check('a save missing its heroes is refused', (await raw('bob', token('bob'), 'PATCH', { fields: { v: { integerValue: '1' }, settings: { mapValue: {} }, saved: { timestampValue: new Date().toISOString() } } })) === 403);
check('a save whose heroes are not a map is refused', (await raw('bob', token('bob'), 'PATCH', { fields: { ...saveFields(ann), heroes: { stringValue: 'all' } } })) === 403);
check('a player can delete their own save', (await raw('ann', token('ann'), 'DELETE')) === 200);
check('and it is gone', (await readSave('ann', token('ann'), opts)) === null);
const elsewhere = await fetchVia(`http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/other/ann`, { headers: { authorization: `Bearer ${token('ann')}` } });
check('everything outside the saves stays shut', elsewhere.status === 403);

console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
