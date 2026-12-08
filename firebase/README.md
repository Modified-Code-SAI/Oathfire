# Accounts: signing in with Google, and saved progress

Players can sign in with their Google account from the menu. Their progress then
follows them to any computer: the forms they have earned, the form chosen for each
button, how far along the next form is, and their settings (all but picture quality,
which stays with each computer). Anyone who does not sign in plays exactly as
before, with everything kept in their browser.

## How it fits together

- **Firebase**, in its own project `oathfire-a77d7` (apart from the match
  server's Google Cloud project `oathfire-516402`), signs players in with
  Google. The game loads Firebase's code only when someone presses Sign in, or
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

This was done once, on 2026-12-01, by hand in the
[Firebase console](https://console.firebase.google.com/project/oathfire-a77d7),
signed in as the project's owner:

1. Create the Firebase project (it became `oathfire-a77d7`).
2. Authentication, Get started, Google: switch it on, public-facing name
   "Oathfire", a support email, Save.
3. Project settings, Your apps, Web: register an app named "Oathfire". Its
   settings go in `src/client/account/firebase.ts`, and the project's id in
   `FIREBASE_PROJECT` in `src/sim/net/firestore.ts`.
4. Authentication, Settings, Authorized domains: add `modified-code-sai.github.io`,
   so the published game may open Google's sign-in window.
5. Firestore Database, Create database: location `us-east1`, production mode.
6. Firestore, Rules: paste `firestore.rules` and Publish. (Since 8 December
   the checks on main publish it; see below.)

## Publishing the rules

The checks run `check-rules.mts` against Firebase's stand-in database on every
change (the "database rules" job in `.github/workflows/deploy.yml`). On main, once
that passes, `publish-rules.mts` compares `firestore.rules` with the rules live in
`oathfire-a77d7` and, if they differ, publishes the file. The site goes up after
it, so a new game never saves something the live rules would refuse. The file in
the repository is what counts: a change made by hand in the console is put back
by the next run on main.

It signs in the same way as the match server's deploy (no key is stored), as
`github-deploy@oathfire-516402.iam.gserviceaccount.com`. That account belongs to
the match server's project, so it needs a one-time grant in the Firebase project,
made by the project's owner:

1. Open [IAM for oathfire-a77d7](https://console.cloud.google.com/iam-admin/iam?project=oathfire-a77d7)
   and press Grant access.
2. New principals: `github-deploy@oathfire-516402.iam.gserviceaccount.com`.
3. Roles: **Firebase Rules Admin**, and (Add another role) **Service Usage
   Consumer**, which lets its calls count against the Firebase project. Save.

Until then the job warns ("Database rules not published") and leaves the live
rules alone; they can still be pasted in the console by hand.

Before changing the rules, check them on this computer against Firebase's
stand-in database (it needs Java; nothing touches the real project):

```
npx --yes firebase-tools@15.36.0 emulators:exec --config firebase/firebase.json \
  --only firestore --project demo-oathfire "npx tsx firebase/check-rules.mts"
```

It writes, reads and deletes a save as its owner, and checks that other players,
anyone not signed in, and saves of the wrong shape are all turned away.

The match server needs nothing in this project: it reads saves with the player's
own token, and checks tokens against Google's published keys.

## What it costs

Signing in with Google is free. Firestore's free allowance is 50,000 reads and
20,000 writes a day; a player saves a few times per match, each save a read and a
write, and joining an online match is one more read.
