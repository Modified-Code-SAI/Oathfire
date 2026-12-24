// Oathfire Codex lore registry, mastery/raid chronicle unlock evaluators, and read-badge store.
//
// Core lore across all four Codex tabs (Factions, Heroes, Realms, The Ashen Crown) is always
// readable from day one with zero paywall or grind gate. Existing Hero Mastery levels and
// Raid clears illuminate bonus Chronicle Seal badges and field-notes cleanly.

import { HERO_DATA, HERO_IDS, HERO_NAMES, type HeroId, ROLE_NAMES, type Role } from '../../sim/data';
import { masteryOf } from '../../sim/mastery';

export type CodexTabId = 'factions' | 'heroes' | 'realms' | 'ashenCrown';

export interface CodexTabDef {
  id: CodexTabId;
  label: string;
  tagline: string;
}

export const CODEX_TABS: readonly CodexTabDef[] = [
  { id: 'factions', label: 'Factions', tagline: 'The two orders forged around the First Hearth' },
  { id: 'heroes', label: 'Heroes', tagline: 'Eight archetypes, their sworn twins, and the four roles' },
  { id: 'realms', label: 'Realms', tagline: 'Five contested strongholds and the volcanic Crucible' },
  { id: 'ashenCrown', label: 'The Ashen Crown', tagline: 'Malrik the Ashen Sovereign, Crucible host, and Oath tactics' },
] as const;

export type CodexUnlockRule =
  | { kind: 'always' }
  | { kind: 'heroMastery'; hero: HeroId; level: number }
  | { kind: 'anyMastery'; level: number }
  | { kind: 'raidClear'; variant?: 'coop' | 'pvpve'; count: number }
  | { kind: 'bossPhase'; phase: 1 | 2 | 3 };

export interface CodexProgress {
  /** Hero mastery points per HeroId (from Builds / masteryOf). */
  heroMasteryPoints?: Partial<Record<HeroId, number>>;
  /** Completed Co-op Siege of the Ashen Crown clears. */
  raidCoopClears?: number;
  /** Completed PvPvE Crownfall clears. */
  raidPvpveClears?: number;
  /** Highest Ashen Sovereign encounter phase reached (0..3). */
  highestBossPhase?: 0 | 1 | 2 | 3;
}

export interface CodexChronicleNote {
  title: string;
  text: string;
  requirementLabel: string;
  rule: CodexUnlockRule;
}

export interface CodexEntry {
  id: string;
  tab: CodexTabId;
  title: string;
  subtitle: string;
  accent?: string;
  heroId?: HeroId;
  realmId?: 'vowbridge' | 'bellgarth' | 'harrowmill' | 'fanewood' | 'hewnhollow' | 'crucible';
  role?: Role;
  summary: string;
  body: readonly string[];
  meta: ReadonlyArray<{ label: string; value: string }>;
  chronicle: CodexChronicleNote;
}

export interface CodexEntryStatus {
  id: string;
  /** Core lore is always unlocked and readable. */
  coreReadable: true;
  /** Whether the player has opened and read this entry. */
  read: boolean;
  /** Whether the bonus Chronicle Seal badge has been earned via Mastery or Raid clears. */
  chronicleUnlocked: boolean;
  /** True when the entry has unread lore or a newly unlocked Chronicle Seal not yet inspected. */
  hasBadge: boolean;
}

export interface CodexKeeper {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const CODEX_STORAGE_KEY = 'oathfire.codex.read.v1';

// ------------------------------------------------------------------ 1. Factions

const FACTION_ENTRIES: readonly CodexEntry[] = [
  {
    id: 'faction-sunsworn',
    tab: 'factions',
    title: 'The Sunsworn Keepers',
    subtitle: 'Wardens of the Dawnstone Hearth · South Gate',
    accent: '#f2b632',
    summary: 'Sworn to guard the living shrines so the Ember never cools—or consumes the valley whole.',
    body: [
      'Born from the bridge-wardens of Vowbridge and the abbey orders of Bellgarth, the Sunsworn Keepers bind their vows in daylight over gilded iron. They believe the First Hearth was kindled to shelter mortal towns, never to crown a single ruler.',
      'In battle the Keepers fight in measured formations—anchoring objectives behind Bulwark walls while Menders keep every line unbroken. When an Ember Surge shrine opens, they claim it to quench the Sovereign’s volcanic ash before it reaches the lowlands.',
    ],
    meta: [
      { label: 'Crest', value: 'Radiant Chevron & Sun-Ring' },
      { label: 'Seat', value: 'Vowbridge High Span' },
      { label: 'Doctrine', value: 'Hold the Hearth, Break the Crown' },
    ],
    chronicle: {
      title: 'Keeper’s Field Seal',
      text: 'The Sunsworn archives record that every hero’s Lit Oath carries a spark of the original Vowbridge lantern—and draws the gaze of every rival hunter the moment it ignites.',
      requirementLabel: 'Reach Mastery Level 3 on any hero',
      rule: { kind: 'anyMastery', level: 3 },
    },
  },
  {
    id: 'faction-cinderbound',
    tab: 'factions',
    title: 'The Cinderbound Pact',
    subtitle: 'Reclaimers of the Obsidian Kiln · North Gate',
    accent: '#ff7a2a',
    summary: 'Forged in the quarry kilns of Hewnhollow, the Pact wagers everything on seizing the Ashen Crown’s fire.',
    body: [
      'Where the Keepers see a calamity to contain, the Cinderbound Pact sees a dying age that can only survive by tempering itself in hotter flame. Their companies recruit quarry-breakers, frontier storm-callers, and outlawed duelists who answer no abbey bell.',
      'In Crownfall raids the Pact strikes with fierce tempo—shattering Crucible Seals first to claim Crown Relics, ambushing rival squads at the extraction beacon, and turning every Oath Detonation into a decisive breach.',
    ],
    meta: [
      { label: 'Crest', value: 'Split Diamond & Kiln Flame' },
      { label: 'Seat', value: 'Hewnhollow Deep Cut' },
      { label: 'Doctrine', value: 'Temper in Fire, Take the Crown' },
    ],
    chronicle: {
      title: 'Pact Kiln Ledger',
      text: 'Cinderbound scouts discovered that the Ashen Sovereign’s Aegis cracks fastest under Storm-and-Radiance Shatter Wards—turning Keeper light into the Pact’s sharpest chisel.',
      requirementLabel: 'Clear a Raid or Crownfall match',
      rule: { kind: 'raidClear', count: 1 },
    },
  },
];

// ------------------------------------------------------------------ 2. Heroes & Roles

const ROLE_LORE: Readonly<Record<Role, string>> = {
  bulwark: 'Bulwarks carve safe ground from chaos—soaking volleys, anchoring seals, and forcing enemies to commit on their terms.',
  striker: 'Strikers bend range, burn, and summoned bone into relentless area pressure that punishes clustered formations.',
  prowler: 'Prowlers slip behind shields and flanks, collapsing vulnerable targets before support lines can turn.',
  mender: 'Menders sustain the tempo of every skirmish through restorative light, totems, shields, and storm disruption.',
};

interface HeroLoreSeed {
  heroId: HeroId;
  accent: string;
  origin: string;
  twinLore: string;
  craftLore: string;
  chronicleText: string;
}

const HERO_LORE_SEEDS: readonly HeroLoreSeed[] = [
  {
    heroId: 'warrior',
    accent: '#e0662a',
    origin: 'Pass-Wardens of Hewnhollow',
    twinLore: 'Ragnor and Ragnhild Warbrand share a single mountain oath: whoever takes the field carries the family tower shield, while the other keeps the pass wall standing.',
    craftLore: 'A front-line wall built around arcing axes, planted iron cover, and seismic charges. In Crucible raids, Warrior’s slams and Riftcleave rip chunks out of the Sovereign’s Stagger gauge.',
    chronicleText: 'Warbrand smiths groove the axe beard to whistle in crosswinds—signaling allies to rally inside the Roar before an enemy volley lands.',
  },
  {
    heroId: 'templar',
    accent: '#f2b632',
    origin: 'Bellgarth Sun-Choir',
    twinLore: 'Iskren and Iskra Sunbrand were knighted on the same solstice noon; their twin vows split the Lightwall liturgy so one watches the river bridges and the other the abbey terrace.',
    craftLore: 'Commands radiant barriers, Sunhammers from overhead, and the Aegis dome. Templar’s Radiance reliably triggers Shatter Ward detonations against shielded Crucible foes.',
    chronicleText: 'During the first Crucible breach, Iskra held an Aegis dome long enough for three wounded allies to break Malrik’s Cataclysm Nova.',
  },
  {
    heroId: 'pyromancer',
    accent: '#ff7a2a',
    origin: 'Kiln-Scholars of Harrowmill',
    twinLore: 'Sorvan and Sorcha Cinderwrath tempered their staves in the same lightning-struck kiln—Sorcha favors reckless leaping barrages while Sorvan measures every ember arc to the inch.',
    craftLore: 'Master of Burn primers, Frost Ring crowd control, and Emberstep escapes. Pairing Pyromancer’s Cinder Bolt with Shaman Storm triggers explosive Solar Overloads.',
    chronicleText: 'A double-stepped Emberstep timed to a boss cleave qualifies for an Oathstep counter, refunding cooldown heat on the spot.',
  },
  {
    heroId: 'necromancer',
    accent: '#58c66a',
    origin: 'Ossuary Keepers of the Pale Acre',
    twinLore: 'Malrik and Malys Gravecall bear the ancient northern name once worn by the Ashen Sovereign himself—a lineage oath sworn to keep the dead bound rather than enthroned.',
    craftLore: 'Commands Marrow Lances, Curse hexes, and relentless Thralls. Necromancer’s Curse primers set up devastating Soul Rend detonations that heal nearby allies on burst.',
    chronicleText: 'The Gravecall twins refuse to speak the Sovereign’s full title inside the Crucible; bones laid in his hall still answer the older cadence of his voice.',
  },
  {
    heroId: 'rogue',
    accent: '#9a5ce6',
    origin: 'Duskwatch of Vowbridge',
    twinLore: 'Kesh and Kessa Nightfang grew up running the rain-slick arches beneath Vowbridge, trading cloaks so no guild ledger could ever prove which twin collected a bounty.',
    craftLore: 'Deadliest up close with barbed knives, hemlock clouds, and Duskstep flanks. Rogue excels at slipping behind Ashguard Bulwark shields and cashing in Lit Oath bounties.',
    chronicleText: 'Nightfang blades are quenched in Fanewood hemlock—a quick Venom Fan followed by Pyromancer fire erupts into a spreading Cinder Bloom.',
  },
  {
    heroId: 'druid',
    accent: '#6fb53a',
    origin: 'Root-Walkers of Fanewood',
    twinLore: 'Ulvar and Ulva Thornhide answered the beech wood’s call together; Ulvar wears the elder bear’s winter weight while Ulva hunts the canopy trails in dire-cat form.',
    craftLore: 'Shifts seamlessly between ranged briar control and ferocious beast dives. Druid’s thorns prime Curse/Bleed states while Elderbear claws detonate Soul Rend bursts.',
    chronicleText: 'Fanewood’s tidal brooks never slow a Thornhide hunter who rides the current—wild roots anchor fastest where water meets stone.',
  },
  {
    heroId: 'cleric',
    accent: '#3fcdb8',
    origin: 'Bellgarth Hospice & Vowkeepers',
    twinLore: 'Marek and Maren Graveward tend the lanterns of the fallen; when one marches to the front with Shielding Vow, the other keeps the vigil candles burning at home.',
    craftLore: 'Anchors team survival with Mending Light, Vigil sanctums, and Chorus of Dawn. Cleric’s Radiance bolts turn Storm-soaked targets into brittle Shatter Ward kills.',
    chronicleText: 'The Graveward vow forbids abandoning a downed ally—even in the Ashen Crucible, a single Winged Vow can preserve the squad’s last Respawn Ember.',
  },
  {
    heroId: 'shaman',
    accent: '#4f8df0',
    origin: 'High-Ridge Stormcarvers',
    twinLore: 'Vokar and Vokara Stormrend carve twin thunder-totems from lightning-split pine, arguing only over whether gale or rain wins a bridge faster.',
    craftLore: 'Weaves healing Wellspring totems, Granite wards, Galeleap updrafts, and crackling Skyfork bolts. Shaman’s Storm primers power both Solar Overload and Shatter Ward combos.',
    chronicleText: 'Standing in Fanewood’s flooded brook or catching a Crucible updraft doubles a Stormcarver’s sightlines for cross-arena Thunderheads.',
  },
];

const HERO_ENTRIES: readonly CodexEntry[] = HERO_LORE_SEEDS.map((seed): CodexEntry => {
  const hero = HERO_DATA[seed.heroId];
  const names = HERO_NAMES[seed.heroId];
  const roleName = ROLE_NAMES[hero.role];
  return {
    id: `hero-${seed.heroId}`,
    tab: 'heroes',
    heroId: seed.heroId,
    role: hero.role,
    title: `${hero.archetype} — ${names.male.split(' ')[0]} & ${names.female.split(' ')[0]}`,
    subtitle: `${roleName} · ${seed.origin}`,
    accent: seed.accent,
    summary: `${hero.tagline} ${ROLE_LORE[hero.role]}`,
    body: [seed.twinLore, seed.craftLore],
    meta: [
      { label: 'Sworn Twins', value: `${names.male} / ${names.female}` },
      { label: 'Role', value: roleName },
      { label: 'Vitals', value: `${hero.maxHp} HP · ${hero.moveSpeed.toFixed(1)} m/s` },
    ],
    chronicle: {
      title: `${hero.archetype} Mastery Note`,
      text: seed.chronicleText,
      requirementLabel: `Reach Mastery Level 3 as ${hero.archetype}`,
      rule: { kind: 'heroMastery', hero: seed.heroId, level: 3 },
    },
  };
});

// ------------------------------------------------------------------ 3. Realms

const REALM_ENTRIES: readonly CodexEntry[] = [
  {
    id: 'realm-vowbridge',
    tab: 'realms',
    realmId: 'vowbridge',
    title: 'Vowbridge',
    subtitle: 'Golden Hour · Great Stone Span',
    accent: '#ffc98c',
    summary: 'A sunlit stone market town built across the arches of a surging river.',
    body: [
      'Every oath sworn between valley lords was once witnessed at Vowbridge’s center arch. Clay rooftops, river piers, and side alleyways frame rapid cross-bridge skirmishes with sharp vertical dropoffs.',
      'Hazard Signature — River Surge & Shatter Parapets: periodic surges send mist and radial shock pulses across mid-bridge, punishing teams that linger near broken battlements.',
    ],
    meta: [
      { label: 'Atmosphere', value: 'Golden Hour Amber' },
      { label: 'Dynamic Hazard', value: 'River Surge & Shatter Parapets' },
      { label: 'Modes', value: 'Ember Run · Stronghold · Signal Fires' },
    ],
    chronicle: {
      title: 'Bridge-Warden Chart',
      text: 'Control the upper parapet sightlines before Ember Surge spawns at 3:30; knockbacks along the middle arch turn contested shrines into instant river falls.',
      requirementLabel: 'Reach Mastery Level 2 on any hero',
      rule: { kind: 'anyMastery', level: 2 },
    },
  },
  {
    id: 'realm-bellgarth',
    tab: 'realms',
    realmId: 'bellgarth',
    title: 'Bellgarth',
    subtitle: 'Late-Dusk Violet-Gold · Vine-Hill Abbey',
    accent: '#a996e8',
    summary: 'A twilight hillside abbey lit by glowing stained glass and iron fire-bowls.',
    body: [
      'Bellgarth’s twin cloisters rise above terraced vineyards where evening mist settles purple against warm torchlight. Narrow arches reward disciplined flanking and high-ground rotations.',
      'Hazard Signature — Belfry Shockwave: the great iron bell tolls across the central nave, sending a telegraphed radial shockwave that displaces anyone caught in the open.',
    ],
    meta: [
      { label: 'Atmosphere', value: 'Late-Dusk Violet-Gold' },
      { label: 'Dynamic Hazard', value: 'Belfry Shockwave' },
      { label: 'Modes', value: 'Ember Run · Stronghold · Signal Fires' },
    ],
    chronicle: {
      title: 'Abbey Campanile Note',
      text: 'The bell clapper groans a full second before the nave shockwave rings out—Oathstepping the pulse refunds cooldowns right as the center clears.',
      requirementLabel: 'Reach Mastery Level 3 on any hero',
      rule: { kind: 'anyMastery', level: 3 },
    },
  },
  {
    id: 'realm-harrowmill',
    tab: 'realms',
    realmId: 'harrowmill',
    title: 'Harrowmill',
    subtitle: 'Harvest Afternoon · Sunlit Mill & Wheatfields',
    accent: '#ffbd70',
    summary: 'Amber harvest sun pouring over wooden mill-lofts, threshing yards, and swaying autumn grain.',
    body: [
      'Harrowmill feeds both orders when truce holds—and becomes a vertical shooting gallery when war returns. Mill galleries and rope hoists let mobile squads rain pressure down on cart lanes.',
      'Hazard Signature — Gale Updrafts: roaring harvest wind columns lift heroes smoothly onto high mill lofts for sudden plunge engagements and clean escapes.',
    ],
    meta: [
      { label: 'Atmosphere', value: 'Harvest Afternoon Gold' },
      { label: 'Dynamic Hazard', value: 'Gale Updrafts' },
      { label: 'Modes', value: 'Ember Run · Stronghold · Signal Fires' },
    ],
    chronicle: {
      title: 'Miller’s Wind-Vane Log',
      text: 'Updraft ribbons double as quick high-ground resets for Bulwarks without built-in leaps—watch the golden air currents along the barn flanks.',
      requirementLabel: 'Reach Mastery Level 3 on any hero',
      rule: { kind: 'anyMastery', level: 3 },
    },
  },
  {
    id: 'realm-fanewood',
    tab: 'realms',
    realmId: 'fanewood',
    title: 'Fanewood',
    subtitle: 'Misty Morning Glade · Beech-Wood Temple',
    accent: '#8cd4be',
    summary: 'An ancient sunlit sanctuary nested among silver-sage beech groves and shallow forest streams.',
    body: [
      'Pillars overgrown with moss divide Fanewood into rhythmic ambush lanes where mist catches early sunbeams. Sightlines break sharply around the ruined temple steps.',
      'Hazard Signature — Tidal Brook Flood: swelling stream waters sweep the lower channel, applying knee-deep drag while supercharging Storm primers on wading combatants.',
    ],
    meta: [
      { label: 'Atmosphere', value: 'Misty Morning Silver-Sage' },
      { label: 'Dynamic Hazard', value: 'Tidal Brook Flood' },
      { label: 'Modes', value: 'Ember Run · Stronghold · Signal Fires' },
    ],
    chronicle: {
      title: 'Grove-Walker Treatise',
      text: 'Dry stone ledges flanking the brook preserve full sprint speed—lure shielded foes into the flooded ford and strike them with Radiance for an instant Shatter Ward.',
      requirementLabel: 'Reach Mastery Level 3 on any hero',
      rule: { kind: 'anyMastery', level: 3 },
    },
  },
  {
    id: 'realm-hewnhollow',
    tab: 'realms',
    realmId: 'hewnhollow',
    title: 'Hewnhollow',
    subtitle: 'High-Altitude Amber-Slate · Deep Stone Quarry',
    accent: '#9eb2c4',
    summary: 'Terraced slate ledges cut deep into a volcanic ridge, drifting with quarry dust and glowing ash.',
    body: [
      'Carved to raise the walls of Vowbridge and the kilns of the Pact, Hewnhollow pits high rim snipers against brawlers contesting the quarry floor below.',
      'Hazard Signature — Ash Geysers: magma vents beneath the slate floor telegraph incandescent columns that scorch and launch careless fighters skyward.',
    ],
    meta: [
      { label: 'Atmosphere', value: 'High-Altitude Amber-Slate' },
      { label: 'Dynamic Hazard', value: 'Ash Geysers' },
      { label: 'Modes', value: 'Ember Run · Stronghold · Signal Fires' },
    ],
    chronicle: {
      title: 'Quarrymaster Warning',
      text: 'Every Ash Geyser paints a striped danger circle before erupting; knock enemies into a vent right as its inner fill reaches the rim.',
      requirementLabel: 'Reach Mastery Level 4 on any hero',
      rule: { kind: 'anyMastery', level: 4 },
    },
  },
  {
    id: 'realm-crucible',
    tab: 'realms',
    realmId: 'crucible',
    title: 'The Ashen Crucible',
    subtitle: 'Volcanic Cathedral · Seat of the Ashen Crown',
    accent: '#ff5a36',
    summary: 'A multi-tier obsidian sanctuary suspended over a molten moat—home to Siege of the Ashen Crown and Crownfall.',
    body: [
      'Split into the Kiln Aqueduct (West Wing), Ossuary Cloister (East Wing), Upper Gallery, and central Sanctum Throne, the Crucible was built to entomb the First Hearth’s rogue keeper.',
      'Four thermal updrafts ring the recessed magma moat, letting squads vault onto gallery ledges to dodge sweeping solar beams while contesting the two Ancient Seals and the mid-raid Boon Dais.',
    ],
    meta: [
      { label: 'Atmosphere', value: 'Ember Surge -> Ember Eclipse' },
      { label: 'Dynamic Hazard', value: 'Perimeter Lava Vents & 4 Thermal Updrafts' },
      { label: 'Modes', value: 'Co-op Siege (1–5) · Crownfall (3v3vBoss)' },
    ],
    chronicle: {
      title: 'Sanctum Architect Blueprint',
      text: 'The jogged basalt pillars surrounding the Throne are tall enough to sever the Sovereign’s sweeping Solar Beam—stay near a pillar or thermal updraft once he crosses 65% health.',
      requirementLabel: 'Reach Phase 2 inside The Ashen Crucible',
      rule: { kind: 'bossPhase', phase: 2 },
    },
  },
];

// ------------------------------------------------------------------ 4. The Ashen Crown

const ASHEN_CROWN_ENTRIES: readonly CodexEntry[] = [
  {
    id: 'crown-sovereign',
    tab: 'ashenCrown',
    title: 'Malrik, The Ashen Sovereign',
    subtitle: 'Three-Phase Raid Boss · Weakpoint Core 1.5× DMG / 1.8× Stagger',
    accent: '#ffcf7a',
    summary: 'The first Oath-King, entombed in gilded obsidian armor that burns hotter as each seal breaks.',
    body: [
      'Phase I — Armored Sentinel (100%–65% HP): Malrik stalks the Sanctum with 140° Greatsword Cleaves, leaping Crater Slams, and Cinder Lance Barrages. Strike his glowing Crown and Chest Core to build early Stagger.',
      'Phase II — Shattered Crucible (65%–30% HP): Malrik leaps invulnerably to the center throne, summons Crucible reinforcements, raises an Oath Aegis vulnerable to Detonations, and sweeps a 360° Solar Beam—duck behind pillars or ride thermal updrafts.',
      'Phase III — Ember Eclipse (30%–0% HP): The sky blackens into volcanic eclipse as Malrik chains Cleave -> Crater Slam -> a 4.5-second Cataclysm Nova. Fill his golden Stagger bar to 100% during the cast to interrupt the wipe and open a 4.0-second 1.65× Staggered damage window!',
    ],
    meta: [
      { label: 'Phase Thresholds', value: '65% Shattered · 30% Ember Eclipse' },
      { label: 'Weakpoint', value: 'Crown / Chest Core (1.5× DMG · 1.8× Stagger)' },
      { label: 'Stagger Window', value: '4.0s Staggered · 1.65× Incoming Damage' },
    ],
    chronicle: {
      title: 'Crownbreaker’s Record',
      text: 'Saving one Storm + Burn or Radiance Detonation for Malrik’s 30% Cataclysm Nova nearly fills his Stagger gauge single-handedly, securing the kill before Collapse.',
      requirementLabel: 'Defeat Malrik in Co-op Siege or Crownfall',
      rule: { kind: 'raidClear', count: 1 },
    },
  },
  {
    id: 'crown-mobs',
    tab: 'ashenCrown',
    title: 'The Crucible Host',
    subtitle: 'Four Sentinel Archetypes · 16-Unit Sanctum Cap',
    accent: '#ff8d78',
    summary: 'Ash-forged retainers bound to Malrik’s throne, each demanding a distinct counter.',
    body: [
      'Cinder Thrall: fast volcanic swarmer that rushes in packs and bursts in a telegraphed ember pop on death—finish them at mid-range or step back before the pop.',
      'Ashguard Bulwark: heavy shieldbearer whose frontal tower shield blocks shots within ±65° of its facing—flank around its shoulder or crack its guard with a Shatter Ward detonation.',
      'Pyre Warden & Oath Hound: Wardens lob telegraphed mortar circles from upper ledges while Hounds crouch into a 0.65-second lunge line—sidestep the lunge and prioritize Wardens before Phase II beams begin.',
    ],
    meta: [
      { label: 'Swarmer', value: 'Cinder Thrall (Death Ember Pop)' },
      { label: 'Frontline', value: 'Ashguard Bulwark (±65° Shield)' },
      { label: 'Backline / Flank', value: 'Pyre Warden · Oath Hound (0.65s Lunge)' },
    ],
    chronicle: {
      title: 'Crucible Bestiary Seal',
      text: 'Ashguard shields cannot block AoE Detonation shockwaves—priming a Thrall beside a Bulwark lets a single Solar Overload clear both.',
      requirementLabel: 'Reach Phase 1 in The Ashen Crucible',
      rule: { kind: 'bossPhase', phase: 1 },
    },
  },
  {
    id: 'crown-synergy',
    tab: 'ashenCrown',
    title: 'Oath Detonations & Oathstep',
    subtitle: 'Elemental Combo System & 0.22s Perfect Counter Window',
    accent: '#7fd8ff',
    summary: 'Prime enemies with elemental tags, detonate them for massive team payoff, and Oathstep telegraphs for instant cooldown refunds.',
    body: [
      'Four Oath Detonations (6s per-target cooldown): Solar Overload (Burn + Storm -> 5.5m AoE blast + 35% bonus Stagger), Shatter Ward (Storm/Water + Radiance -> strips up to 140 Shield + 3s Brittle 1.2×), Soul Rend (Curse + Heavy/Melee -> burst + 15% cooldown refund + ally heal pulse), and Cinder Bloom (Thorn/Curse + Burn -> expanding 4.5m burn pulse).',
      'Oathstep Counter: dodging, dashing, or raising guard within 0.22 seconds of an incoming hazard or boss strike triggers a crisp chime, refunds 35% of your active cooldown, and empowers your next strike with 1.25× Stagger pressure.',
    ],
    meta: [
      { label: 'Primers (4.5s)', value: 'Burn · Storm · Curse · Radiance' },
      { label: 'Detonations', value: 'Solar Overload · Shatter Ward · Soul Rend · Cinder Bloom' },
      { label: 'Oathstep', value: '0.22s Window · 35% CD Refund · 1.25× Stagger' },
    ],
    chronicle: {
      title: 'Tactician’s Seal of the Crown',
      text: 'In Crownfall (3v3vBoss), teams that coordinate one Primer hero, one Detonator, and one Mender take the Sovereign’s Extraction Beacon twice as fast as solo skirmishers.',
      requirementLabel: 'Win a Crownfall (PvPvE) Raid',
      rule: { kind: 'raidClear', variant: 'pvpve', count: 1 },
    },
  },
  {
    id: 'crown-hearth-forge',
    tab: 'ashenCrown',
    title: 'Hearth Forge, Runes & Oath Tree',
    subtitle: 'Chronicles Campaign Buildcraft · 5 Relic Slots & 12-Star Constellation',
    accent: '#ffb844',
    summary: 'Forge Relics from Common to Mythic Masterwork +10, awaken 4-piece Sacred Orders, etch permanent Hearth Runes, and swap 3 Buildcraft Loadouts.',
    body: [
      'Relic Tempering & Rarity Ascension: spend Ember Shards, Sunfire Ore, and Crown Seals to Temper Relics up to +10 Masterwork (+90% base power) or Ascend any cherished drop all the way to Mythic while preserving its Temper level, Sacred Order, and etched Rune.',
      'Sacred Orders & Hearth Runes: attune Relics to Sunsworn, Cinderbound, Nightfang, or Sovereign for potent 2-piece & 4-piece aura bonuses, and etch 1 of 6 Hearth Runes (Sunfire, Iron Vow, Sundering, Gale, Siphoning, Fortune) for custom stat breakpoints.',
      'Oath Talent Constellation: earn +1 Oath Point every Campaign Level (up to Lv 50) across Flame, Stone, and Wind paths—or click Pyre Slayer, Bastion Immortal, or Tempest Weaver to test a full Capstone build in one stroke.',
    ],
    meta: [
      { label: 'Forge Ceiling', value: 'Mythic +10 Masterwork · 6 Hearth Runes' },
      { label: 'Sacred Orders', value: 'Sunsworn · Cinderbound · Nightfang · Sovereign' },
      { label: 'Oath Tree', value: '12 Stars · 3 Paths · 1-Click Quick Builds & Free Respec' },
    ],
    chronicle: {
      title: 'Runemaster’s Margin Note',
      text: 'Every 5 Reliquary opens climbs softly toward guaranteed Legendary (cap 10) and Mythic (cap 20) pity—lock your favorite Boss Trophies before batch-salvaging.',
      requirementLabel: 'Clear any Chronicles Campaign chapter or Raid',
      rule: { kind: 'raidClear', count: 1 },
    },
  },
  {
    id: 'crown-mythic-vault',
    tab: 'ashenCrown',
    realmId: 'crucible',
    title: 'Mythic+ Keys & Sovereign Vault',
    subtitle: 'Infinite Endgame Ladder · +1..+20 Affixes, Weekly Vault & Boss Rush',
    accent: '#ff5268',
    summary: 'Climb Mythic+ Keystones across all 12 chapters, build Daily Pact Streaks, race All-12 Boss Rush splits, and unseal Monday Sovereign Vaults.',
    body: [
      'Mythic+ Keystones (+1 to +20): raise your Keystone level on Mythic difficulty to activate escalating Sovereign Affixes and build per-chapter Mythic Rating toward Eternal Oathbound.',
      'Sovereign Weekly Vault & Daily Pact Streaks: clear 3, 6, and 10 chapters each Monday-rolling week to claim 3 escalating Vault Reliquaries—pushing M+5 and M+10 upgrades Seal I & II straight to Sovereign and Mythic tiers. Chain 3+ consecutive Daily Pact Contracts to guarantee Mythic bonus drops.',
      'Infinite Ascension & Boss Rush: overflow XP past Campaign Level 50 fuels Sovereign Ascension Ranks (★1+) for permanent Power, Max HP, and Shard Luck, while Boss Rush skips seals for instant head-to-head Story Boss PB speedruns.',
    ],
    meta: [
      { label: 'Mythic+ Cap', value: 'Key +20 · Aggregate Eternal Oathbound Rating' },
      { label: 'Weekly Vault', value: '3 / 6 / 10 Runs · M+5/M+10 Reliquary Upgrades' },
      { label: 'Endgame Loops', value: 'Ascension ★1+ · Daily Streak · All-12 Boss Rush' },
    ],
    chronicle: {
      title: 'Eternal Oathbound Ledger',
      text: 'Clearing all 12 Story Bosses in Boss Rush unlocks your combined All-12 Speedrun Split in both the Chronicle Bestiary and Career Banner.',
      requirementLabel: 'Reach Phase 3 against Malrik, The Ashen Sovereign',
      rule: { kind: 'bossPhase', phase: 3 },
    },
  },
];

export const CODEX_ENTRIES: readonly CodexEntry[] = [
  ...FACTION_ENTRIES,
  ...HERO_ENTRIES,
  ...REALM_ENTRIES,
  ...ASHEN_CROWN_ENTRIES,
];

/** Returns all entries belonging to a specific Codex tab in display order. */
export const entriesForTab = (tab: CodexTabId): readonly CodexEntry[] =>
  CODEX_ENTRIES.filter((entry) => entry.tab === tab);

/** Finds a Codex entry by its unique ID, or null if unknown. */
export const entryById = (id: string): CodexEntry | null =>
  CODEX_ENTRIES.find((entry) => entry.id === id) ?? null;

/** Evaluates whether a Chronicle Seal bonus note is unlocked for the given mastery & raid progress. */
export const isChronicleUnlocked = (rule: CodexUnlockRule, progress: CodexProgress = {}): boolean => {
  switch (rule.kind) {
    case 'always':
      return true;
    case 'heroMastery': {
      const pts = progress.heroMasteryPoints?.[rule.hero] ?? 0;
      return masteryOf(pts).level >= rule.level;
    }
    case 'anyMastery': {
      const map = progress.heroMasteryPoints;
      if (!map) return false;
      for (const hero of HERO_IDS) {
        if (masteryOf(map[hero] ?? 0).level >= rule.level) return true;
      }
      return false;
    }
    case 'raidClear': {
      const coop = progress.raidCoopClears ?? 0;
      const pvpve = progress.raidPvpveClears ?? 0;
      if (rule.variant === 'coop') return coop >= rule.count;
      if (rule.variant === 'pvpve') return pvpve >= rule.count;
      return coop + pvpve >= rule.count;
    }
    case 'bossPhase':
      return (progress.highestBossPhase ?? 0) >= rule.phase;
  }
};

interface StoredCodexState {
  read: string[];
  seenChronicles: string[];
}

/**
 * Tracks read status and newly unlocked Chronicle Seal badges cleanly in storage without
 * ever blocking core lore reading.
 */
export class CodexStore {
  private readonly readIds = new Set<string>();
  private readonly seenChronicleIds = new Set<string>();

  constructor(
    private readonly keeper: CodexKeeper | null = typeof localStorage !== 'undefined' ? localStorage : null,
    private readonly key = CODEX_STORAGE_KEY,
  ) {
    this.load();
  }

  private load(): void {
    try {
      const raw = this.keeper?.getItem(this.key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<StoredCodexState>;
      if (Array.isArray(parsed.read)) {
        for (const id of parsed.read) if (typeof id === 'string') this.readIds.add(id);
      }
      if (Array.isArray(parsed.seenChronicles)) {
        for (const id of parsed.seenChronicles) if (typeof id === 'string') this.seenChronicleIds.add(id);
      }
    } catch {
      // Ignore corrupt or unavailable storage.
    }
  }

  private save(): void {
    try {
      const payload: StoredCodexState = {
        read: [...this.readIds],
        seenChronicles: [...this.seenChronicleIds],
      };
      this.keeper?.setItem(this.key, JSON.stringify(payload));
    } catch {
      // Private browsing / restricted storage fallback.
    }
  }

  isRead(entryId: string): boolean {
    return this.readIds.has(entryId);
  }

  /** Marks an entry's core lore (and its Chronicle Seal, if currently unlocked) as inspected. */
  markRead(entryId: string, progress: CodexProgress = {}): boolean {
    const entry = entryById(entryId);
    if (!entry) return false;
    const unlocked = isChronicleUnlocked(entry.chronicle.rule, progress);
    const changedRead = !this.readIds.has(entryId);
    const changedChronicle = unlocked && !this.seenChronicleIds.has(entryId);
    this.readIds.add(entryId);
    if (unlocked) this.seenChronicleIds.add(entryId);
    if (changedRead || changedChronicle) this.save();
    return changedRead || changedChronicle;
  }

  /** Marks every Codex entry and every currently unlocked Chronicle Seal as read in one sweep. */
  markAllRead(progress: CodexProgress = {}): number {
    let changed = 0;
    for (const entry of CODEX_ENTRIES) {
      const unlocked = isChronicleUnlocked(entry.chronicle.rule, progress);
      const needRead = !this.readIds.has(entry.id);
      const needChronicle = unlocked && !this.seenChronicleIds.has(entry.id);
      if (needRead) this.readIds.add(entry.id);
      if (needChronicle) this.seenChronicleIds.add(entry.id);
      if (needRead || needChronicle) changed++;
    }
    if (changed > 0) this.save();
    return changed;
  }

  statusOf(entryId: string, progress: CodexProgress = {}): CodexEntryStatus {
    const entry = entryById(entryId);
    const read = this.readIds.has(entryId);
    const chronicleUnlocked = entry ? isChronicleUnlocked(entry.chronicle.rule, progress) : false;
    const unseenChronicle = chronicleUnlocked && !this.seenChronicleIds.has(entryId);
    return {
      id: entryId,
      coreReadable: true,
      read,
      chronicleUnlocked,
      hasBadge: !read || unseenChronicle,
    };
  }

  badgeCountForTab(tab: CodexTabId, progress: CodexProgress = {}): number {
    let count = 0;
    for (const entry of entriesForTab(tab)) {
      if (this.statusOf(entry.id, progress).hasBadge) count++;
    }
    return count;
  }

  totalBadgeCount(progress: CodexProgress = {}): number {
    let count = 0;
    for (const entry of CODEX_ENTRIES) {
      if (this.statusOf(entry.id, progress).hasBadge) count++;
    }
    return count;
  }

  chronicleSummary(progress: CodexProgress = {}): { unlocked: number; total: number } {
    let unlocked = 0;
    for (const entry of CODEX_ENTRIES) {
      if (isChronicleUnlocked(entry.chronicle.rule, progress)) unlocked++;
    }
    return { unlocked, total: CODEX_ENTRIES.length };
  }
}
