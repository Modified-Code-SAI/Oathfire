// Short things worth knowing, shown while a map is raised or a match server answers, and on the title screen
// while the game loads. Each one is true of the game as it is: change a tip when the rule it tells of changes.
// A key is named by its action in braces, `{scores}`, and shown as the player has it (keys.ts sayKeys).

export const TIPS: readonly string[] = [
  'Hold {scores} in a match to see the scoreboard: defeats, assists, damage, healing and shielding for every hero.',
  'Hold {calls} for the call wheel: point at a call and let go. Your team sees it, and hears it in your hero’s voice.',
  'Press {ping} to mark the spot or the enemy under your crosshair for your team.',
  'Hold {emotes} for the emote wheel: wave, cheer, dance, sit down, or make your hero’s own gesture. Everyone nearby sees it.',
  'In an online room of friends, press {chat} to type to your team. Tab in the box says it to everyone in the room instead.',
  'Three new challenges come each day, and a bigger one each week. Each pays mastery to the hero you finish it with.',
  'The Career page keeps every match you finish: totals, your best ever in one match, and your last few matches.',
  'What heroes say is written at the bottom of the screen, with enemies’ names in their colour. Settings sizes it or turns it off.',
  'Every ability button has more than one form. All of them are equally strong; they just play differently.',
  'New forms are earned by playing matches as a hero. Any form, earned or not, can be tried in the practice yard.',
  '{f} uses your movement ability. Any key can be changed in Settings.',
  'Your ultimate fills as you deal damage or heal, and a little on its own. When the ring around {ult} is full, press {ult}.',
  'In Ember Run, light the shrine first, then push its fire along the road to the enemy gate. First to four wins.',
  'In Stronghold the lit ring moves from place to place, so nobody can dig in for long.',
  'In Signal Fires a fire you light keeps scoring with nobody at it. Hold all three for a blaze: twice the points.',
  'In Signal Fires, put out the enemy\'s fire and its embers are yours: it is already a third lit for your team.',
  'Team mates slip through one another. Enemies are solid: they can block a doorway, and so can you.',
  'Jump at a ledge about as high as your head and keep pushing toward it: your hero pulls themselves up.',
  'Rooftops and the tops of walls can be stood on. High ground sees more.',
  'You can ride the fire cart in Ember Run, and hide behind it. It is solid.',
  'A red arc around your crosshair points to whoever is hurting you, and follows them as you turn.',
  'Green numbers are health given back. They rise from whoever you heal, and beside your own health when you are healed.',
  'Online, friends who join with your room code land on your team.',
  'Online, you can change hero or team without leaving the room. The change happens at your gate, or while you are down.',
  'Bots come in three strengths, Easy, Normal and Hard. Choose on the Play page.',
  'Signed in with Google, your forms and settings follow you to any computer.',
  'If the picture stutters, the game lowers its own picture quality. You can set it yourself in Settings.',
  'Press Esc at any time for the menu. A match against bots waits for you while it is open; an online match does not.',
  'The druid fights in two shapes. As the cat, jump again in the air.',
  'When the rogue’s marked foe goes down, the rogue’s shroud and step are ready again at once.',
  'Bulwarks hold the front, strikers deal the damage, prowlers come from the side, and menders keep everyone standing.',
];

/** A tip, picked by a number that can be anything: the same number always gives the same tip. */
export const tipFor = (n: number): string => TIPS[((Math.floor(n) % TIPS.length) + TIPS.length) % TIPS.length]!;

/** Takes the tips in a shuffled order, so the same one does not come round twice in a row. */
export class TipDeck {
  private order: number[] = [];
  private last = -1;

  constructor(private readonly random: () => number = Math.random) {}

  next(): string {
    if (this.order.length === 0) {
      this.order = TIPS.map((_, i) => i);
      for (let i = this.order.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.order[i], this.order[j]] = [this.order[j]!, this.order[i]!];
      }
      // A new round does not start with the tip that ended the last.
      if (this.order[this.order.length - 1] === this.last && this.order.length > 1) [this.order[0], this.order[this.order.length - 1]] = [this.order[this.order.length - 1]!, this.order[0]!];
    }
    this.last = this.order.pop()!;
    return TIPS[this.last]!;
  }
}
