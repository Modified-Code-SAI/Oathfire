// Which things a player's game may show the instant the player acts, and which
// must wait for the match server.
//
// A player's game runs the rules for their own hero ahead of the server, so a
// cast, a jump or a blink is seen and heard with no delay. What that does to
// anyone else is for the server alone to decide.

/**
 * Events only the server may announce. Every other event a hero causes is shown
 * at once on that player's own screen. A new kind of event from the rules is
 * shown at once unless it is added here; add anything that reports an outcome
 * (harm, healing, a death, a status put on someone).
 */
export const SERVER_DECIDES: ReadonlySet<string> = new Set([
  'damage',
  'heal',
  'shield',
  'immune',
  'death',
  'respawn',
  'mend',
  'effect',
  'effectEnd',
  'frozen',
  'stun',
  'knock',
  'cleanse',
  'ultReady',
  'barrierHit',
  'summonEnd',
  'detonation',
  'oathstep',
  'staggerBreak',
  'oathLit',
  'oathBounty',
  'hazardPulse',
  'shrineSurge',
  'boonPick',
]);

export const isServerDecided = (type: unknown): boolean => typeof type === 'string' && SERVER_DECIDES.has(type);
