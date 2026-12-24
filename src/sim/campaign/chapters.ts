// Oathfire: Chronicles of the Ashen Crown — 6-Act / 12-Chapter Story Campaign Registry.
// Pure serializable data with zero DOM or renderer dependencies.

import type { HeroId } from '../data';
import type { MobKind } from '../raid/types';

export type CampaignDifficulty = 'story' | 'heroic' | 'mythic';

export type ChapterEncounterKind =
  | 'siege'
  | 'breach'
  | 'purge'
  | 'survival'
  | 'hunt'
  | 'gauntlet'
  | 'finale';

export type BossVisualArchetype =
  | 'warlord'
  | 'kilnHerald'
  | 'inquisitor'
  | 'forgemaster'
  | 'blightstalker'
  | 'revenant'
  | 'sentinel'
  | 'sovereign';

export type ChestTier = 'iron' | 'gilded' | 'sovereign' | 'mythic';

export interface StoryDialogueLine {
  readonly speaker: string;
  readonly role: string;
  readonly heroId?: HeroId;
  readonly accent: string;
  readonly text: string;
}

export interface CampaignBossProfile {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly archetype: BossVisualArchetype;
  readonly accentHex: number;
  readonly armorHex: number;
  readonly scale: number;
  readonly hpMult: number;
  readonly damageMult: number;
  readonly staggerMult: number;
  readonly phases: 2 | 3;
  readonly trophyRelicTemplateId: string;
  readonly entranceLine: string;
  readonly phaseTwoLine: string;
  readonly defeatLine: string;
}

export interface CampaignWaveSpec {
  readonly mobs: ReadonlyArray<{ kind: MobKind; count: number }>;
}

export interface CampaignChapter {
  readonly id: string;
  readonly index: number;
  readonly act: 1 | 2 | 3 | 4 | 5 | 6;
  readonly actTitle: string;
  readonly realmId: 'vowbridge' | 'bellgarth' | 'harrowmill' | 'fanewood' | 'hewnhollow' | 'crucible';
  readonly realmName: string;
  readonly title: string;
  readonly subtitle: string;
  readonly recommendedLevel: number;
  readonly encounterKind: ChapterEncounterKind;
  readonly mapPos: readonly [number, number];
  readonly sealCount: 1 | 2;
  readonly clockSeconds: number;
  readonly respawnEmbers: number;
  readonly phaseMoodOverride: 'base' | 'emberSurge' | 'emberEclipse';
  readonly boss: CampaignBossProfile;
  readonly sealWaves: readonly CampaignWaveSpec[];
  readonly bossWaves: readonly CampaignWaveSpec[];
  readonly briefing: readonly StoryDialogueLine[];
  readonly transmissions: {
    readonly onStart: StoryDialogueLine;
    readonly onSealMid: StoryDialogueLine;
    readonly onBossSpawn: StoryDialogueLine;
    readonly onBossPhase: StoryDialogueLine;
    readonly onVictory: StoryDialogueLine;
  };
  readonly epilogue: string;
  readonly rewards: {
    readonly xp: number;
    readonly shards: number;
    readonly ore: number;
    readonly seals: number;
    readonly chestTier: ChestTier;
  };
  readonly starParSec: number;
}

export interface DifficultySpec {
  readonly id: CampaignDifficulty;
  readonly label: string;
  readonly subtitle: string;
  readonly enemyHpMult: number;
  readonly enemyDmgMult: number;
  readonly xpMult: number;
  readonly shardMult: number;
  readonly oreMult: number;
  readonly sealBonus: number;
  readonly rarityBoost: number;
}

export const CAMPAIGN_DIFFICULTIES: Readonly<Record<CampaignDifficulty, DifficultySpec>> = Object.freeze({
  story: {
    id: 'story',
    label: 'Story',
    subtitle: 'Balanced narrative march for solo heroes and squads.',
    enemyHpMult: 0.78,
    enemyDmgMult: 0.76,
    xpMult: 1.0,
    shardMult: 1.0,
    oreMult: 1.0,
    sealBonus: 0,
    rarityBoost: 0,
  },
  heroic: {
    id: 'heroic',
    label: 'Heroic',
    subtitle: 'Fiercer warbands, +45% XP & Shards, higher Epic/Legendary odds.',
    enemyHpMult: 1.25,
    enemyDmgMult: 1.15,
    xpMult: 1.45,
    shardMult: 1.45,
    oreMult: 1.5,
    sealBonus: 1,
    rarityBoost: 0.25,
  },
  mythic: {
    id: 'mythic',
    label: 'Mythic',
    subtitle: 'Relentless sovereign fury, +95% rewards, guaranteed Epic+ & Crown Seals.',
    enemyHpMult: 1.85,
    enemyDmgMult: 1.5,
    xpMult: 1.95,
    shardMult: 1.95,
    oreMult: 2.1,
    sealBonus: 3,
    rarityBoost: 0.6,
  },
});

export const CAMPAIGN_CHAPTERS: readonly CampaignChapter[] = Object.freeze([
  {
    id: 'ch01_vowbridge_span',
    index: 1,
    act: 1,
    actTitle: 'Act I · The Lanterns of Vowbridge',
    realmId: 'vowbridge',
    realmName: 'Vowbridge',
    title: 'The Night the Span Fell',
    subtitle: 'Hold the market bridge against the first Cinderbound vanguard.',
    recommendedLevel: 1,
    encounterKind: 'siege',
    mapPos: [14, 72],
    sealCount: 2,
    clockSeconds: 540,
    respawnEmbers: 12,
    phaseMoodOverride: 'base',
    boss: {
      id: 'vorn_bridgebreaker',
      name: 'Vorn the Bridgebreaker',
      title: 'Cinderbound Siege Captain',
      archetype: 'warlord',
      accentHex: 0xff7a2a,
      armorHex: 0x3b2a24,
      scale: 0.88,
      hpMult: 0.52,
      damageMult: 0.68,
      staggerMult: 0.68,
      phases: 2,
      trophyRelicTemplateId: 'relic_bridgebreaker_crest',
      entranceLine: 'Drop your lanterns, Keepers! Vowbridge belongs to the Kiln tonight!',
      phaseTwoLine: 'You crack my iron? Then taste the furnace underneath!',
      defeatLine: 'The span... still stands... Tell the Pact... the Keepers woke...',
    },
    sealWaves: [
      { mobs: [{ kind: 'cinderThrall', count: 3 }, { kind: 'oathHound', count: 1 }] },
      { mobs: [{ kind: 'cinderThrall', count: 2 }, { kind: 'ashguardBulwark', count: 1 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'cinderThrall', count: 2 }, { kind: 'pyreWarden', count: 1 }] }],
    briefing: [
      { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Signal bells across Vowbridge just went silent. Cinderbound raiders planted kiln-seals on both arches.' },
      { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'If those seals ignite, the whole river market burns before dawn. Shatter them, draft an Oath Boon, and break their captain.' },
    ],
    transmissions: {
      onStart: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Step into the glowing Seal rings to break the Cinderbound wards—watch for rushing Thralls!' },
      onSealMid: { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'One ward shattered! Hold the second seal and prepare for the Boon Dais.' },
      onBossSpawn: { speaker: 'Vorn the Bridgebreaker', role: 'Cinderbound Captain', accent: '#ff5a36', text: 'Keepers on my bridge?! Come forward and measure your vows against my iron!' },
      onBossPhase: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'His chest hearth is flaring! Aim for the core and fill his Stagger bar to shatter his guard!' },
      onVictory: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Vowbridge breathes again! Claim Vorn’s reliquary—his orders point upriver.' },
    },
    epilogue: 'Among Vorn’s charred gauntlets lies an obsidian charter sealed by Malrik’s Ash-Heralds: Vowbridge was only a distraction to bleed the southern watch.',
    rewards: { xp: 240, shards: 150, ore: 20, seals: 1, chestTier: 'iron' },
    starParSec: 260,
  },
  {
    id: 'ch02_river_embers',
    index: 2,
    act: 1,
    actTitle: 'Act I · The Lanterns of Vowbridge',
    realmId: 'vowbridge',
    realmName: 'Vowbridge',
    title: 'Embers on the River',
    subtitle: 'Cut off the Cinderbound fire-barge scouts before they reach Bellgarth.',
    recommendedLevel: 3,
    encounterKind: 'breach',
    mapPos: [25, 64],
    sealCount: 2,
    clockSeconds: 540,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberSurge',
    boss: {
      id: 'kaelith_kiln_herald',
      name: 'Kaelith, Kiln-Herald',
      title: 'Voice of the First Furnace',
      archetype: 'kilnHerald',
      accentHex: 0xff9436,
      armorHex: 0x45221c,
      scale: 0.9,
      hpMult: 0.62,
      damageMult: 0.74,
      staggerMult: 0.74,
      phases: 2,
      trophyRelicTemplateId: 'relic_herald_censer',
      entranceLine: 'The Dawnstone dims! Behold the brighter fire promised by the Sovereign!',
      phaseTwoLine: 'Rise, ash-born! Drown this river in embers!',
      defeatLine: 'Quench me if you can... Bellgarth’s bells already crack...',
    },
    sealWaves: [
      { mobs: [{ kind: 'pyreWarden', count: 2 }, { kind: 'cinderThrall', count: 2 }] },
      { mobs: [{ kind: 'oathHound', count: 2 }, { kind: 'ashguardBulwark', count: 1 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'pyreWarden', count: 2 }, { kind: 'cinderThrall', count: 2 }] }],
    briefing: [
      { speaker: 'Kessa Nightfang', role: 'Vowbridge Duskwatch', heroId: 'rogue', accent: '#9a5ce6', text: 'A Kiln-Herald named Kaelith slipped past the river chains under smoke cover. She’s calling mortar fire straight onto the upper piers.' },
      { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Then we crash her ritual right on the stones. Break her twin pyres and take her censer.' },
    ],
    transmissions: {
      onStart: { speaker: 'Kessa Nightfang', role: 'Duskwatch Rogue', heroId: 'rogue', accent: '#9a5ce6', text: 'Pyre Wardens are shelling the arches—sidestep the striped circles and trigger Oathsteps!' },
      onSealMid: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Halfway! Don’t let the Ashguard Bulwarks box you in—flank behind their shields.' },
      onBossSpawn: { speaker: 'Kaelith, Kiln-Herald', role: 'Pact Emissary', accent: '#ff9436', text: 'So the bridge rats bite back! Let the river boil around your boots!' },
      onBossPhase: { speaker: 'Kessa Nightfang', role: 'Duskwatch Rogue', heroId: 'rogue', accent: '#9a5ce6', text: 'She’s channeling a full solar sweep—duck behind stone cover or launch upward!' },
      onVictory: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Kaelith’s censer is ours. Bellgarth’s abbey terrace is next on their march.' },
    },
    epilogue: 'With the river secured, smoke rises over the northern abbey spires of Bellgarth. The Sun-Choir’s twilight bells toll an urgent summons.',
    rewards: { xp: 340, shards: 220, ore: 30, seals: 1, chestTier: 'iron' },
    starParSec: 270,
  },
  {
    id: 'ch03_vespers_of_ash',
    index: 3,
    act: 2,
    actTitle: 'Act II · The Silent Bells of Bellgarth',
    realmId: 'bellgarth',
    realmName: 'Bellgarth',
    title: 'Vespers of Ash',
    subtitle: 'Reclaim the twilight cloister before the Sun-Choir reliquary falls.',
    recommendedLevel: 5,
    encounterKind: 'purge',
    mapPos: [34, 42],
    sealCount: 2,
    clockSeconds: 570,
    respawnEmbers: 12,
    phaseMoodOverride: 'base',
    boss: {
      id: 'inquisitor_veyl',
      name: 'Inquisitor Veyl',
      title: 'Oathbreaker of the Cloister',
      archetype: 'inquisitor',
      accentHex: 0xc28cff,
      armorHex: 0x2e263b,
      scale: 0.94,
      hpMult: 0.72,
      damageMult: 0.8,
      staggerMult: 0.8,
      phases: 2,
      trophyRelicTemplateId: 'relic_veyl_signet',
      entranceLine: 'The Sun-Choir prayed to a fading ember. I swore my oath to the Sovereign’s dawn!',
      phaseTwoLine: 'Behold radiant judgment bent to the Crown!',
      defeatLine: 'Forgive me, Bellgarth... the choir’s light... still burns...',
    },
    sealWaves: [
      { mobs: [{ kind: 'ashguardBulwark', count: 2 }, { kind: 'cinderThrall', count: 3 }] },
      { mobs: [{ kind: 'oathHound', count: 2 }, { kind: 'pyreWarden', count: 2 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'ashguardBulwark', count: 1 }, { kind: 'oathHound', count: 2 }] }],
    briefing: [
      { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'Inquisitor Veyl turned traitor at vespers, sealing the abbey gates from within with corrupted Dawnstone wards.' },
      { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Pair Storm and Radiance to trigger Shatter Wards—Veyl’s stolen Aegis won’t hold against a true Detonation.' },
    ],
    transmissions: {
      onStart: { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'The twilight lanterns still mark the cloister path. Cleanse both seals swiftly!' },
      onSealMid: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'First abbey seal cleansed! Watch the upper courtyard—Oath Hounds are flanking!' },
      onBossSpawn: { speaker: 'Inquisitor Veyl', role: 'Oathbreaker', accent: '#c28cff', text: 'Brothers and sisters of the Choir—kneel before the new sun!' },
      onBossPhase: { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'Veyl raised a corrupted Aegis! Land an elemental Oath Detonation to crack it wide open!' },
      onVictory: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'The outer cloister is free, yet the great bell-nave still trembles...' },
    },
    epilogue: 'Veyl’s fallen signet hums with stolen choir resonance. Deeper inside Bellgarth, the Arch-Bellringer prepares a toll meant to wake the bones of the valley.',
    rewards: { xp: 460, shards: 290, ore: 42, seals: 1, chestTier: 'gilded' },
    starParSec: 290,
  },
  {
    id: 'ch04_shattered_nave',
    index: 4,
    act: 2,
    actTitle: 'Act II · The Silent Bells of Bellgarth',
    realmId: 'bellgarth',
    realmName: 'Bellgarth',
    title: 'The Shattered Nave',
    subtitle: 'Endure the midnight abbey siege and silence Arch-Bellringer Morvath.',
    recommendedLevel: 8,
    encounterKind: 'survival',
    mapPos: [44, 34],
    sealCount: 2,
    clockSeconds: 600,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberSurge',
    boss: {
      id: 'morvath_bellringer',
      name: 'Arch-Bellringer Morvath',
      title: 'Cantor of the Shattered Chime',
      archetype: 'inquisitor',
      accentHex: 0x62d4ff,
      armorHex: 0x24283a,
      scale: 0.98,
      hpMult: 0.82,
      damageMult: 0.85,
      staggerMult: 0.85,
      phases: 3,
      trophyRelicTemplateId: 'relic_bellringer_chime',
      entranceLine: 'Every toll shakes bone from mortar! Hear the Sovereign’s requiem!',
      phaseTwoLine: 'Sound the bronze! Break their ranks beneath the belfry!',
      defeatLine: 'Silence... at last... the eastern granaries still burn...',
    },
    sealWaves: [
      { mobs: [{ kind: 'cinderThrall', count: 4 }, { kind: 'ashguardBulwark', count: 2 }] },
      { mobs: [{ kind: 'pyreWarden', count: 2 }, { kind: 'oathHound', count: 2 }, { kind: 'ashguardBulwark', count: 1 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'cinderThrall', count: 3 }, { kind: 'pyreWarden', count: 2 }] }],
    briefing: [
      { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Morvath’s iron bell carries the same cadence Malrik used centuries ago. If it tolls three times, every tomb beneath Bellgarth rises.' },
      { speaker: 'Vokara Stormrend', role: 'Stormcarver', heroId: 'shaman', accent: '#4f8df0', text: 'Then we answer his bell with thunder. Hold the nave and shatter his resonance.' },
    ],
    transmissions: {
      onStart: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Destroy both bell-anchor seals before the third chime completes!' },
      onSealMid: { speaker: 'Vokara Stormrend', role: 'Stormcarver', heroId: 'shaman', accent: '#4f8df0', text: 'The nave echoes with thunder—one seal left, keep your combo climbing!' },
      onBossSpawn: { speaker: 'Arch-Bellringer Morvath', role: 'Chime Cantor', accent: '#62d4ff', text: 'Uninvited guests in the choir loft! Ring out their final hour!' },
      onBossPhase: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Cataclysmic chime incoming—dump every stun and weakpoint shot to break his Stagger!' },
      onVictory: { speaker: 'Vokara Stormrend', role: 'Stormcarver', heroId: 'shaman', accent: '#4f8df0', text: 'Bellgarth stands! Look east—orange smoke climbs over Harrowmill’s wheatfields.' },
    },
    epilogue: 'Bellgarth’s golden windows blaze safely again. From the belfry overlook, the entire harvest ridge of Harrowmill glows crimson with kiln-fires.',
    rewards: { xp: 600, shards: 370, ore: 55, seals: 2, chestTier: 'gilded' },
    starParSec: 310,
  },
  {
    id: 'ch05_scorched_furrows',
    index: 5,
    act: 3,
    actTitle: 'Act III · The Burning Harvest of Harrowmill',
    realmId: 'harrowmill',
    realmName: 'Harrowmill',
    title: 'Scorched Furrows',
    subtitle: 'Quench the kiln-anchors threatening the valley’s harvest ridge.',
    recommendedLevel: 11,
    encounterKind: 'hunt',
    mapPos: [56, 62],
    sealCount: 2,
    clockSeconds: 600,
    respawnEmbers: 12,
    phaseMoodOverride: 'base',
    boss: {
      id: 'matriarch_ostra',
      name: 'Cinder-Matriarch Ostra',
      title: 'Reaper of the Ash-Fields',
      archetype: 'kilnHerald',
      accentHex: 0xff6e24,
      armorHex: 0x422416,
      scale: 0.96,
      hpMult: 0.92,
      damageMult: 0.9,
      staggerMult: 0.9,
      phases: 2,
      trophyRelicTemplateId: 'relic_ostra_ember_mantle',
      entranceLine: 'Why feed the valley when wheat burns so much brighter?!',
      phaseTwoLine: 'Ride the harvest wind, flames! Leave only cinder!',
      defeatLine: 'The millstones... turn against us... Tharn will bury you in slag...',
    },
    sealWaves: [
      { mobs: [{ kind: 'oathHound', count: 3 }, { kind: 'pyreWarden', count: 2 }] },
      { mobs: [{ kind: 'cinderThrall', count: 4 }, { kind: 'ashguardBulwark', count: 2 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'oathHound', count: 2 }, { kind: 'pyreWarden', count: 2 }] }],
    briefing: [
      { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'Harrowmill was my home before the Pact corrupted our harvest kilns. Matriarch Ostra is feeding the windmills with volatile slag.' },
      { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'If the ridge burns, Fanewood’s southern boughs catch next. Let’s tear down her anchors.' },
    ],
    transmissions: {
      onStart: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'Cut through the wheatfields and smother both Kiln-Anchors before the wind shifts!' },
      onSealMid: { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'Hounds are stalking the furrow lines—keep moving and use the high mill decks!' },
      onBossSpawn: { speaker: 'Cinder-Matriarch Ostra', role: 'Ash-Field Reaper', accent: '#ff6e24', text: 'Sorcha’s little friends? Your own kiln-fire taught us how to scorch this hill!' },
      onBossPhase: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'Watch the triple cinder barrages—dodge on the ring flash for free Oathstep barriers!' },
      onVictory: { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'The fields are saved—but Forgemaster Tharn still holds the upper granary.' },
    },
    epilogue: 'Smoke clears across the golden barley as villagers emerge from the root cellars, pointing toward the glowing foundry chimney atop Harrowmill’s crown.',
    rewards: { xp: 760, shards: 460, ore: 70, seals: 2, chestTier: 'gilded' },
    starParSec: 320,
  },
  {
    id: 'ch06_kilnmasters_toll',
    index: 6,
    act: 3,
    actTitle: 'Act III · The Burning Harvest of Harrowmill',
    realmId: 'harrowmill',
    realmName: 'Harrowmill',
    title: "The Kiln-Master's Toll",
    subtitle: 'Storm the fortified foundry crown and topple Forgemaster Tharn.',
    recommendedLevel: 14,
    encounterKind: 'breach',
    mapPos: [65, 54],
    sealCount: 2,
    clockSeconds: 630,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberSurge',
    boss: {
      id: 'forgemaster_tharn',
      name: 'Forgemaster Tharn',
      title: 'Armorer of the Ashen Host',
      archetype: 'forgemaster',
      accentHex: 0xffb347,
      armorHex: 0x3b312a,
      scale: 1.04,
      hpMult: 1.05,
      damageMult: 0.96,
      staggerMult: 0.96,
      phases: 3,
      trophyRelicTemplateId: 'relic_tharn_anvil_crest',
      entranceLine: 'Every Ashguard shield was hammered on my anvil! Let me temper your bones!',
      phaseTwoLine: 'Stoke the bellows! Pour molten iron over the courtyard!',
      defeatLine: 'A fine edge... you carry true hearth-steel... take my hammer...',
    },
    sealWaves: [
      { mobs: [{ kind: 'ashguardBulwark', count: 3 }, { kind: 'pyreWarden', count: 2 }] },
      { mobs: [{ kind: 'cinderThrall', count: 4 }, { kind: 'oathHound', count: 2 }, { kind: 'ashguardBulwark', count: 1 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'ashguardBulwark', count: 2 }, { kind: 'pyreWarden', count: 2 }] }],
    briefing: [
      { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Forgemaster Tharn built the siege plates for Malrik’s entire vanguard. Break his furnace and the Pact loses its steel.' },
      { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'He fights slow and hits like an avalanche. Chain Detonations and punish every Stagger window.' },
    ],
    transmissions: {
      onStart: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Shatter the foundry vents—watch the heavy Bulwark phalanx!' },
      onSealMid: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'Furnace pressure dropping! Finish the second seal and brace for Tharn!' },
      onBossSpawn: { speaker: 'Forgemaster Tharn', role: 'Armorer of Ash', accent: '#ffb347', text: 'Come test your relics against masterwork slag! Let the sparks fly!' },
      onBossPhase: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Tharn’s anvil core is wide open—pour everything into his chest weakpoint!' },
      onVictory: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'The foundry falls silent! Claim Tharn’s Sovereign Reliquary—Fanewood calls next.' },
    },
    epilogue: 'Tharn’s forge ledger reveals that Pact timber-cutters have invaded Fanewood to harvest ancient spirit-beech for the Crucible’s final ignition.',
    rewards: { xp: 940, shards: 560, ore: 90, seals: 3, chestTier: 'sovereign' },
    starParSec: 330,
  },
  {
    id: 'ch07_hollow_canopy',
    index: 7,
    act: 4,
    actTitle: 'Act IV · The Weeping Roots of Fanewood',
    realmId: 'fanewood',
    realmName: 'Fanewood',
    title: 'Hollow Canopy',
    subtitle: 'Cleanse the corrupted tidal shrines and hunt the Alpha Blightstalker.',
    recommendedLevel: 17,
    encounterKind: 'hunt',
    mapPos: [48, 80],
    sealCount: 2,
    clockSeconds: 630,
    respawnEmbers: 12,
    phaseMoodOverride: 'base',
    boss: {
      id: 'blightstalker_fenris',
      name: 'Blightstalker Fenris',
      title: 'Cinder-Crowned Alpha Beast',
      archetype: 'blightstalker',
      accentHex: 0x58e688,
      armorHex: 0x1e3326,
      scale: 0.98,
      hpMult: 1.12,
      damageMult: 1.0,
      staggerMult: 1.0,
      phases: 2,
      trophyRelicTemplateId: 'relic_fenris_fang_talisman',
      entranceLine: 'A thunderous howl splits the mist as emerald-ember jaws emerge from the brook!',
      phaseTwoLine: 'Fenris calls the pack—every shadow beneath the beech boughs surges forward!',
      defeatLine: 'The corrupted crown shatters into silver mist; the brook runs clear once more.',
    },
    sealWaves: [
      { mobs: [{ kind: 'oathHound', count: 4 }, { kind: 'cinderThrall', count: 3 }] },
      { mobs: [{ kind: 'oathHound', count: 3 }, { kind: 'pyreWarden', count: 2 }, { kind: 'ashguardBulwark', count: 1 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'oathHound', count: 3 }, { kind: 'cinderThrall', count: 2 }] }],
    briefing: [
      { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'The Pact branded Fanewood’s guardian wolf with an ash-collar. Fenris now hunts everything that steps across the flooded stones.' },
      { speaker: 'Vokara Stormrend', role: 'Stormcarver', heroId: 'shaman', accent: '#4f8df0', text: 'The mist hides their flanks, but lightning loves wet timber. Cleanse the tidal stones and free the beast.' },
    ],
    transmissions: {
      onStart: { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'Listen to the brook—Oath Hounds lunge in straight lines. Sidestep and punish!' },
      onSealMid: { speaker: 'Vokara Stormrend', role: 'Stormcarver', heroId: 'shaman', accent: '#4f8df0', text: 'One tidal shrine restored! The canopy mist is parting—stay sharp!' },
      onBossSpawn: { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'Fenris is here! Shatter that burning collar before he drags the grove under!' },
      onBossPhase: { speaker: 'Vokara Stormrend', role: 'Stormcarver', heroId: 'shaman', accent: '#4f8df0', text: 'Pack frenzy! Clear his hounds fast and build Soul Rend detonations!' },
      onVictory: { speaker: 'Ulva Thornhide', role: 'Root-Walker', heroId: 'druid', accent: '#6fb53a', text: 'Rest now, old friend. The Elder Bough still cries out deeper in the glade.' },
    },
    epilogue: 'Silver moss blooms where Fenris’s ash-collar broke, revealing ancient Gravecall sigils carved into the stones of the Elder Bough.',
    rewards: { xp: 1120, shards: 660, ore: 105, seals: 3, chestTier: 'sovereign' },
    starParSec: 340,
  },
  {
    id: 'ch08_elder_bough',
    index: 8,
    act: 4,
    actTitle: 'Act IV · The Weeping Roots of Fanewood',
    realmId: 'fanewood',
    realmName: 'Fanewood',
    title: 'The Elder Bough',
    subtitle: 'Defend the ancient heartwood and lay Sylvan Revenant Caelum to rest.',
    recommendedLevel: 20,
    encounterKind: 'survival',
    mapPos: [62, 84],
    sealCount: 2,
    clockSeconds: 660,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberSurge',
    boss: {
      id: 'revenant_caelum',
      name: 'Sylvan Revenant Caelum',
      title: 'First Keeper of the Weeping Roots',
      archetype: 'revenant',
      accentHex: 0x3fcdb8,
      armorHex: 0x2f4844,
      scale: 1.04,
      hpMult: 1.24,
      damageMult: 1.05,
      staggerMult: 1.05,
      phases: 3,
      trophyRelicTemplateId: 'relic_caelum_heartwood',
      entranceLine: 'Who dares wake the oath-dead beneath the Elder Bough?',
      phaseTwoLine: 'Roots and marrow—bind the trespassers to the soil!',
      defeatLine: 'Ah... the living Keepers still honor the Hearth... march north to Hewnhollow...',
    },
    sealWaves: [
      { mobs: [{ kind: 'cinderThrall', count: 5 }, { kind: 'pyreWarden', count: 2 }] },
      { mobs: [{ kind: 'ashguardBulwark', count: 2 }, { kind: 'oathHound', count: 3 }, { kind: 'pyreWarden', count: 1 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'cinderThrall', count: 3 }, { kind: 'ashguardBulwark', count: 2 }] }],
    briefing: [
      { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Malrik’s necromantic pulse roused Caelum, the first warden who helped bind the Sovereign long ago. Only defeating him in honest combat can lift the hex.' },
      { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'Honor his memory by fighting cleanly. Break the hex-stones and claim his blessing for the northern ascent.' },
    ],
    transmissions: {
      onStart: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Sever the twin hex-roots—don’t let the Thralls detonate near your squad!' },
      onSealMid: { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'The grove’s lanterns are relighting! One hex-stone remains!' },
      onBossSpawn: { speaker: 'Sylvan Revenant Caelum', role: 'Ancient Keeper', accent: '#3fcdb8', text: 'Show me whether mortal vows still burn bright enough to face the Sovereign!' },
      onBossPhase: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Eclipse phase! Interrupt his Cataclysm Nova with Stagger bursts!' },
      onVictory: { speaker: 'Maren Graveward', role: 'Bellgarth Cleric', heroId: 'cleric', accent: '#3fcdb8', text: 'Caelum’s spirit rests in peace—and his Heartwood relic grants us passage into Hewnhollow.' },
    },
    epilogue: 'Before fading into golden pollen, Caelum reveals the hidden weakness of the Ashen Crown: Malrik’s Aegis shatters only when opposing elements detonate in unison.',
    rewards: { xp: 1320, shards: 780, ore: 125, seals: 3, chestTier: 'sovereign' },
    starParSec: 350,
  },
  {
    id: 'ch09_deep_cut_chains',
    index: 9,
    act: 5,
    actTitle: 'Act V · The Obsidian Cut of Hewnhollow',
    realmId: 'hewnhollow',
    realmName: 'Hewnhollow',
    title: 'Chains of the Deep Cut',
    subtitle: 'Sever the obsidian ore hoists feeding the Ashen Crucible.',
    recommendedLevel: 23,
    encounterKind: 'breach',
    mapPos: [72, 30],
    sealCount: 2,
    clockSeconds: 660,
    respawnEmbers: 12,
    phaseMoodOverride: 'base',
    boss: {
      id: 'warden_drek',
      name: 'Warden-Captain Drek',
      title: 'Iron Jailer of Hewnhollow',
      archetype: 'warlord',
      accentHex: 0xff8a3c,
      armorHex: 0x30363f,
      scale: 1.06,
      hpMult: 1.38,
      damageMult: 1.12,
      staggerMult: 1.1,
      phases: 3,
      trophyRelicTemplateId: 'relic_drek_quarry_plate',
      entranceLine: 'Nobody climbs out of the Deep Cut alive! Drop the winch chains!',
      phaseTwoLine: 'Quarry wall, crush ’em! Bulwarks, lock shields!',
      defeatLine: 'The hoists... snapped... Korvath will split your skulls at the summit...',
    },
    sealWaves: [
      { mobs: [{ kind: 'ashguardBulwark', count: 3 }, { kind: 'cinderThrall', count: 4 }] },
      { mobs: [{ kind: 'pyreWarden', count: 3 }, { kind: 'oathHound', count: 3 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'ashguardBulwark', count: 2 }, { kind: 'oathHound', count: 2 }] }],
    briefing: [
      { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Hewnhollow was my clan’s pass before the Pact turned the slate quarry into Malrik’s ammunition pit. Time to snap their hoists.' },
      { speaker: 'Kessa Nightfang', role: 'Duskwatch Rogue', heroId: 'rogue', accent: '#9a5ce6', text: 'High ledges, cold wind, and zero room for sloppy footwork. Use the rope lifts to claim the upper rim.' },
    ],
    transmissions: {
      onStart: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Break both winch-seals—use the cliff ledges to flank the Bulwark shields!' },
      onSealMid: { speaker: 'Kessa Nightfang', role: 'Duskwatch Rogue', heroId: 'rogue', accent: '#9a5ce6', text: 'West hoist down! Watch the high quarry rim for Warden mortars!' },
      onBossSpawn: { speaker: 'Warden-Captain Drek', role: 'Iron Jailer', accent: '#ff8a3c', text: 'A Warbrand crawling back home? I’ll chain you right beside the ore carts!' },
      onBossPhase: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Drek’s enraged! Bait his Crater Slam wide, then smash his exposed crown!' },
      onVictory: { speaker: 'Kessa Nightfang', role: 'Duskwatch Rogue', heroId: 'rogue', accent: '#9a5ce6', text: 'The quarry supply line is broken. Only General Korvath blocks the Crucible road.' },
    },
    epilogue: 'Shattered winch chains cascade into the slate chasm. Beyond the high ridge, the volcanic rim of The Ashen Crucible paints the night clouds blood-gold.',
    rewards: { xp: 1550, shards: 920, ore: 150, seals: 4, chestTier: 'sovereign' },
    starParSec: 360,
  },
  {
    id: 'ch10_quarry_reckoning',
    index: 10,
    act: 5,
    actTitle: 'Act V · The Obsidian Cut of Hewnhollow',
    realmId: 'hewnhollow',
    realmName: 'Hewnhollow',
    title: 'The Quarry Reckoning',
    subtitle: 'Shatter the Cinderbound elite vanguard under General Korvath.',
    recommendedLevel: 26,
    encounterKind: 'gauntlet',
    mapPos: [80, 22],
    sealCount: 2,
    clockSeconds: 690,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberSurge',
    boss: {
      id: 'general_korvath',
      name: 'General Korvath',
      title: 'Grand Champion of the Cinderbound Pact',
      archetype: 'forgemaster',
      accentHex: 0xff4e2a,
      armorHex: 0x261d22,
      scale: 1.1,
      hpMult: 1.52,
      damageMult: 1.18,
      staggerMult: 1.16,
      phases: 3,
      trophyRelicTemplateId: 'relic_korvath_war_crown',
      entranceLine: 'At last—worthy steel! Show me if the Keepers deserve to enter the Crucible!',
      phaseTwoLine: 'Every veteran of the Pact, on my standard! Break their line!',
      defeatLine: 'Magnificent... take the Crucible key... end Malrik’s madness where I could not...',
    },
    sealWaves: [
      { mobs: [{ kind: 'ashguardBulwark', count: 3 }, { kind: 'pyreWarden', count: 3 }, { kind: 'oathHound', count: 2 }] },
      { mobs: [{ kind: 'cinderThrall', count: 5 }, { kind: 'ashguardBulwark', count: 2 }, { kind: 'pyreWarden', count: 2 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'ashguardBulwark', count: 2 }, { kind: 'pyreWarden', count: 2 }, { kind: 'oathHound', count: 2 }] }],
    briefing: [
      { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'General Korvath himself awaits at the upper pass. He believes only the strongest warrior can seize Malrik’s fire without burning the world.' },
      { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'He’s no coward—expect an honest, brutal brawl. Upgrade your relics at the Hearth Forge before we charge.' },
    ],
    transmissions: {
      onStart: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Break the twin Pact standards—their full vanguard is committed here!' },
      onSealMid: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'One standard down! Keep your combo multiplier blazing for maximum spoils!' },
      onBossSpawn: { speaker: 'General Korvath', role: 'Pact Champion', accent: '#ff4e2a', text: 'Salute your blades, Keepers! Only the victor walks through the Obsidian Gate!' },
      onBossPhase: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Korvath enters Ember Eclipse! Save your ultimates to break his Cataclysm!' },
      onVictory: { speaker: 'Ragnor Warbrand', role: 'Pass-Warden', heroId: 'warrior', accent: '#e0662a', text: 'Korvath yields the Obsidian Key. The Ashen Crucible lies open before us!' },
    },
    epilogue: 'Defeated but unbroken, Korvath orders the surviving Pact banners to hold the rear against Malrik’s thralls while your company crosses the basalt threshold into the Crucible.',
    rewards: { xp: 1850, shards: 1120, ore: 185, seals: 5, chestTier: 'mythic' },
    starParSec: 380,
  },
  {
    id: 'ch11_crucible_gates',
    index: 11,
    act: 6,
    actTitle: 'Act VI · Siege of the Ashen Crown',
    realmId: 'crucible',
    realmName: 'The Ashen Crucible',
    title: 'Gates of the Crucible',
    subtitle: 'Breach the volcanic nave and shatter Malrik’s Outer Kiln-Sentinel.',
    recommendedLevel: 30,
    encounterKind: 'siege',
    mapPos: [84, 52],
    sealCount: 2,
    clockSeconds: 720,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberSurge',
    boss: {
      id: 'sentinel_vaelor',
      name: 'Kiln-Sentinel Vaelor',
      title: 'Automaton of the Molten Moat',
      archetype: 'sentinel',
      accentHex: 0xff6220,
      armorHex: 0x22191c,
      scale: 1.14,
      hpMult: 1.65,
      damageMult: 1.22,
      staggerMult: 1.2,
      phases: 3,
      trophyRelicTemplateId: 'relic_vaelor_obsidian_core',
      entranceLine: 'TRESPASSERS DETECTED IN THE OUTER NAVE. PURGING BY MAGMA.',
      phaseTwoLine: 'THERMAL VENTS OVERCHARGED. INITIATING SOLAR SWEEP.',
      defeatLine: 'SANCTUM SEAL... BREACHED... THE SOVEREIGN AWAKENS...',
    },
    sealWaves: [
      { mobs: [{ kind: 'ashguardBulwark', count: 3 }, { kind: 'pyreWarden', count: 3 }, { kind: 'cinderThrall', count: 4 }] },
      { mobs: [{ kind: 'oathHound', count: 4 }, { kind: 'ashguardBulwark', count: 2 }, { kind: 'pyreWarden', count: 2 }] },
    ],
    bossWaves: [{ mobs: [{ kind: 'cinderThrall', count: 4 }, { kind: 'pyreWarden', count: 2 }] }],
    briefing: [
      { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'The heat inside the Crucible could melt steel, and the lava moat drops straight into the caldera. Ride the glowing thermal updrafts to stay airborne.' },
      { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Malrik’s obsidian sentinel Vaelor guards the outer throne causeway. Shatter the Aqueduct and Cloister seals to pull it down.' },
    ],
    transmissions: {
      onStart: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'Watch the moat edge! Break both wing seals—ride the orange updrafts to clear the lava!' },
      onSealMid: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'Aqueduct Seal shattered! Clear the Cloister Seal and claim your Oath Boon!' },
      onBossSpawn: { speaker: 'Kiln-Sentinel Vaelor', role: 'Sanctum Automaton', accent: '#ff6220', text: 'NONE STEP UPON THE SOVEREIGN CAUSEWAY UNSCORCHED.' },
      onBossPhase: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'Duck behind the four obsidian sanctum pillars when the Solar Beam sweeps!' },
      onVictory: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'The outer sentinel falls! Above the magma throne, the Ashen Sovereign rises.' },
    },
    epilogue: 'Vaelor’s molten hull collapses into the caldera moat, extinguishing the inner wards. Ahead sits the Sanctum Throne, where Malrik waits with the Ashen Crown blazing.',
    rewards: { xp: 2200, shards: 1380, ore: 230, seals: 6, chestTier: 'mythic' },
    starParSec: 400,
  },
  {
    id: 'ch12_ashen_sovereign',
    index: 12,
    act: 6,
    actTitle: 'Act VI · Siege of the Ashen Crown',
    realmId: 'crucible',
    realmName: 'The Ashen Crucible',
    title: 'Throne of the Ashen Sovereign',
    subtitle: 'Confront Malrik in the Ember Eclipse and reclaim the First Hearth.',
    recommendedLevel: 35,
    encounterKind: 'finale',
    mapPos: [88, 74],
    sealCount: 2,
    clockSeconds: 780,
    respawnEmbers: 12,
    phaseMoodOverride: 'emberEclipse',
    boss: {
      id: 'malrik_ashen_sovereign',
      name: 'Malrik, The Ashen Sovereign',
      title: 'Undying Lord of the First Furnace',
      archetype: 'sovereign',
      accentHex: 0xffcf5c,
      armorHex: 0x1b1418,
      scale: 1.2,
      hpMult: 1.95,
      damageMult: 1.3,
      staggerMult: 1.3,
      phases: 3,
      trophyRelicTemplateId: 'relic_ashen_crown_mythic',
      entranceLine: 'Every oath sworn in this valley was lit from MY hearth! Kneel and return the spark!',
      phaseTwoLine: 'THE CRUCIBLE SHATTERS! Look upon the Solar Beam and despair!',
      defeatLine: 'So... a new flame outshines the Crown... Keep the Hearth... if you can bear its weight...',
    },
    sealWaves: [
      { mobs: [{ kind: 'ashguardBulwark', count: 3 }, { kind: 'pyreWarden', count: 3 }, { kind: 'oathHound', count: 3 }] },
      { mobs: [{ kind: 'cinderThrall', count: 5 }, { kind: 'ashguardBulwark', count: 3 }, { kind: 'pyreWarden', count: 2 }] },
    ],
    bossWaves: [
      { mobs: [{ kind: 'cinderThrall', count: 4 }, { kind: 'ashguardBulwark', count: 2 }, { kind: 'oathHound', count: 2 }] },
    ],
    briefing: [
      { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'Every bridge, bell, harvest field, forest root, and quarry chain has led to this single throne.' },
      { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'He carries our lineage’s oldest name—and its heaviest curse. Break his Seals, shatter his Aegis, interrupt the Cataclysm Nova, and end the Siege of the Ashen Crown.' },
    ],
    transmissions: {
      onStart: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'For Vowbridge, Bellgarth, and the First Hearth! Break both Crucible Seals!' },
      onSealMid: { speaker: 'Sorcha Cinderwrath', role: 'Kiln-Scholar', heroId: 'pyromancer', accent: '#ff7a2a', text: 'The sky is turning to volcanic eclipse—break the last Seal and take your Boon!' },
      onBossSpawn: { speaker: 'Malrik, The Ashen Sovereign', role: 'Lord of the Crown', accent: '#ffcf5c', text: 'Eight fragile heroes against the First Fire? Come—let the Crown judge your vows!' },
      onBossPhase: { speaker: 'Malys Gravecall', role: 'Ossuary Keeper', heroId: 'necromancer', accent: '#58c66a', text: 'EMBER ECLIPSE! Unleash every Ultimate and Detonation to stagger him out of Cataclysm Nova!' },
      onVictory: { speaker: 'Iskra Sunbrand', role: 'Sunsworn Templar', heroId: 'templar', accent: '#f2b632', text: 'The Ashen Crown is shattered! Golden dawn breaks across the entire valley—victory is ours!' },
    },
    epilogue: 'As Malrik’s obsidian crown splinters into harmless golden sparks, dawn light pours across Vowbridge, Bellgarth, Harrowmill, Fanewood, and Hewnhollow. The Chronicles are won—and Mythic Relic Hunts await the boldest Oathbound champions.',
    rewards: { xp: 3200, shards: 2000, ore: 340, seals: 10, chestTier: 'mythic' },
    starParSec: 440,
  },
]);

export const CHAPTER_BY_ID: Readonly<Record<string, CampaignChapter>> = Object.freeze(
  Object.fromEntries(CAMPAIGN_CHAPTERS.map((ch) => [ch.id, ch])),
);

export const chapterById = (id: string): CampaignChapter => CHAPTER_BY_ID[id] ?? CAMPAIGN_CHAPTERS[0]!;

export const nextChapterAfter = (id: string): CampaignChapter | null => {
  const cur = CHAPTER_BY_ID[id];
  if (!cur) return CAMPAIGN_CHAPTERS[0] ?? null;
  return CAMPAIGN_CHAPTERS[cur.index] ?? null;
};

export interface ActSummary {
  readonly act: 1 | 2 | 3 | 4 | 5 | 6;
  readonly title: string;
  readonly realmId: CampaignChapter['realmId'];
  readonly realmName: string;
  readonly chapters: readonly CampaignChapter[];
}

export const CAMPAIGN_ACTS: readonly ActSummary[] = Object.freeze(
  ([1, 2, 3, 4, 5, 6] as const).map((act) => {
    const chapters = CAMPAIGN_CHAPTERS.filter((c) => c.act === act);
    const first = chapters[0]!;
    return {
      act,
      title: first.actTitle,
      realmId: first.realmId,
      realmName: first.realmName,
      chapters,
    };
  }),
);
