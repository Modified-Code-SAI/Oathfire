// Puts firestore.rules live in the Firebase project if it differs from what is live (see firebase/README.md).
// The checks on main run it once the rules have passed their own check against Firebase's stand-in database,
// signed in as the match server's deploy account:
//
//   GOOGLE_ACCESS_TOKEN=... npx tsx firebase/publish-rules.mts
//
// Until that account is allowed to publish rules in the Firebase project (a one-time step in the README), it says
// so as a warning and leaves the live rules alone, without failing the checks: the rules can still be pasted in
// the console by hand, as before.
import { appendFileSync, readFileSync } from 'node:fs';
import { FIREBASE_PROJECT } from '../src/sim/net/firestore';
import { RulesError, releaseRules } from './rulesRelease';

const token = process.env.GOOGLE_ACCESS_TOKEN ?? '';
const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
};

if (!token) {
  console.log('::warning title=Database rules not published::No Google sign-in was given, so the live rules were left as they are.');
  process.exit(0);
}

const content = readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');
try {
  const outcome = await releaseRules({ project: FIREBASE_PROJECT, content, token, fetch: (url, init) => fetch(url, init) });
  switch (outcome.kind) {
    case 'same':
      say(`The database rules live in ${FIREBASE_PROJECT} are already firestore.rules (${outcome.ruleset}).`);
      break;
    case 'published':
      say(`Published firestore.rules to ${FIREBASE_PROJECT} as ${outcome.ruleset}${outcome.was ? ` (it was ${outcome.was})` : ''}.`);
      break;
    case 'not allowed':
      console.log(`::warning title=Database rules not published::The deploy account may not publish rules in ${FIREBASE_PROJECT} yet (${outcome.status}: ${outcome.detail}). See "Publishing the rules" in firebase/README.md.`);
      say(`The database rules were **not** published: the deploy account may not publish rules in ${FIREBASE_PROJECT} yet (${outcome.status}). See "Publishing the rules" in firebase/README.md for the one-time step. Until then, paste firestore.rules in the Firebase console by hand.`);
      break;
    case 'refused':
      say(`Firebase refused firestore.rules: ${outcome.detail}`);
      process.exit(1);
  }
} catch (error) {
  if (!(error instanceof RulesError)) throw error;
  say(`Publishing the database rules failed: ${error.message}`);
  process.exit(1);
}
