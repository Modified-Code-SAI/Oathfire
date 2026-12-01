# Accounts: signing in with Google, and saved progress

Players can sign in with their Google account from the menu. Their progress then
follows them to any computer: the forms they have earned, the form chosen for each
button, how far along the next form is, and their settings (all but picture quality,
which stays with each computer). Anyone who does not sign in plays exactly as
before, with everything kept in their browser.

## How it fits together

- **Firebase**, in the Google Cloud project `oathfire-516402`, signs players in
  with Google. The game loads Firebase's code only when someone presses Sign in, or
  comes back to a browser where they were signed in.
- **Firestore**, Firebase's database (region `us-east1`), holds one save for each
  player: `players/<their account id>`. It holds progress and settings and nothing
  about who they are (no name, no email address).
- **The rules** in `firestore.rules` let a player read and write their own save and
  nobody else's. The game and the match server both reach Firestore with the
  player's own sign-in token, so the rules decide for both.
- **The match server** checks a signed-in player's sign-in token (Google's
  signature on it says which account it is) and reads their save, then seats them
  with only the forms the save says they earned. A player who has not signed in is
  seated with the forms they bring, as before accounts: every form is built to the
  same strength, so nothing is gained by claiming one.

## Signing in, and what happens to progress

Signing in puts what this browser holds together with what the account holds.
Nothing earned on either side is lost: a form earned in either is earned, and the
larger count of points toward forms stands. Where they chose differently (the form
on a button, a setting) the account wins, since it holds the newest choice made on
whichever computer.

From then on each change is saved to the account a moment after it is made, and
anything another computer saved meanwhile is taken in. If the account cannot be
reached, play goes on and the menu says so; the next change tries again. Before
joining an online match, anything waiting is saved at once, so the server sees the
newest forms.

The browser keeps its own copy of a signed-in player's builds apart from those
played without signing in. Signing out puts the browser back as it was before.

The code: `src/client/account/` (signing in, saving), `src/sim/progress.ts` (the
save and how two copies are put together), `src/sim/net/firestore.ts` (reading and
writing a save), `server/accounts.ts` (the server's check).

## Setting it up

This was done once, on 2026-12-01. It is written down for doing again.

By hand, in the [Firebase console](https://console.firebase.google.com), signed in
as the project's owner (these accept Google's terms, and only the console can make
the Google sign-in client):

1. Add Firebase to the existing Google Cloud project `oathfire-516402`.
2. Authentication, Get started, Google: switch it on, public-facing name
   "Oathfire", a support email, Save.

The rest can be done from a computer with `gcloud` signed in as the owner. Every
call carries `Authorization: Bearer $(gcloud auth print-access-token)` and
`x-goog-user-project: oathfire-516402`:

3. Register a web app: `POST https://firebase.googleapis.com/v1beta1/projects/oathfire-516402/webApps`
   with `{"displayName":"Oathfire"}`, then read its settings from
   `.../webApps/<appId>/config`. They go in `src/client/account/firebase.ts`.
4. Let the published game's address use sign-in: add `modified-code-sai.github.io`
   to `authorizedDomains` with `PATCH https://identitytoolkit.googleapis.com/admin/v2/projects/oathfire-516402/config?updateMask=authorizedDomains`.
5. Make the database: `gcloud firestore databases create --location=us-east1 --project=oathfire-516402`.
6. Put the rules in force: `POST https://firebaserules.googleapis.com/v1/projects/oathfire-516402/rulesets`
   with `firestore.rules` as the source, then point the release
   `projects/oathfire-516402/releases/cloud.firestore` at the new ruleset.

When `firestore.rules` changes, step 6 is done again.

## What it costs

Signing in with Google is free. Firestore's free allowance is 50,000 reads and
20,000 writes a day; a player uses a few of each per match. The project's budget
alert (see `server/README.md`) covers it too.
