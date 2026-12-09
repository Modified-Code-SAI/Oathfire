// Blows on a raised shield, as others see the warrior who holds it. A blow on the hero's body knocks the chest
// away from it (rig.ts `flinch`), but a blow the tower shield takes never touches the body, so the warrior stood
// stock still behind it however hard it was hit: shot after shot struck home and nothing moved. Now each blow
// drives the shield and the chest behind it back, and a heavy one rocks the hips as well (stagger.ts), the
// warrior's great weight keeping it small. The blow that breaks the shield knocks him back hardest. In his own
// view the shield is already driven back against him (viewmodel.ts).

export const SHIELD_BLOW = {
  /** How hard the lightest blow knocks him, 0 to 1 as for `flinch`. */
  least: 0.45,
  /** And how much harder each point of damage the shield takes. */
  perPoint: 1 / 350,
  /** The hardest a blow the shield holds can knock him. */
  most: 0.85,
  /** The blow that breaks it. */
  breaking: 1,
};

/** How hard a blow on the raised shield knocks the warrior holding it, 0 to 1. */
export const shieldBlow = (amount: number, broken: boolean): number => {
  if (broken) return SHIELD_BLOW.breaking;
  if (amount <= 0) return 0;
  return Math.min(SHIELD_BLOW.most, SHIELD_BLOW.least + amount * SHIELD_BLOW.perPoint);
};
