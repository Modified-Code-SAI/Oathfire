# Oathfire: Chronicles of the Ashen Crown — AAA Living Design Package

## 1. High Concept & Commercial Positioning
**Oathfire** evolves from an 8-hero arena shooter with a single raid vertical slice into a **complete, ready-to-sell Fantasy Action-RPG & Hero Shooter** featuring:
- **6-Act / 12-Chapter Story Campaign** (*Chronicles of the First Hearth*) spanning all 6 Realms (`Vowbridge`, `Bellgarth`, `Harrowmill`, `Fanewood`, `Hewnhollow`, `The Ashen Crucible`) across **3 Difficulty Tiers** (`Story`, `Heroic`, `Mythic` = 36 star-rated missions + Endless Mythic Hunts), totaling **12–20+ hours** of replayable campaign & buildcraft progression.
- **6 Distinct Story Bosses** culminating in Malrik, The Ashen Sovereign, each with bespoke mechanics, phase mood shifts, voice/herald story transmissions, and unique Trophy Relics.
- **Deep Persistent RPG Progression** (strictly scoped to Campaign / PvE Raid / Gauntlet so 5v5 competitive PvP remains 100% pure):
  - **Account & Hero Leveling (Levels 1–50)** using a calibrated polynomial curve (`120 + 65 * L^1.75`).
  - **12-Node Oath Talent Constellation** (3 Paths: *Flame*, *Stone*, *Wind* × 3 Ranks each) with hyperbolic EHP armor (`armor / (armor + 100)`) and PRD crit procs (`v01-04` exact C-constants).
  - **5-Slot Relic Equipment + 4 Named 2pc/4pc Set Bonuses + Hearth Forge (+0 to +10 Upgrades)** driven by 2-stage hierarchical loot tables with transparent **Soft+Hard Pity** (`Legendary` soft pity @ 6 chests, hard pity @ 10; `Mythic` soft pity @ 14, hard pity @ 20) and duplicate salvage conversion.
- **Dopamine-Hit Combat & Reward Loop**:
  - Live **Style & Combo Rank** (`D → C → B → A → S → SS → OATHBOUND`) scaling XP/Shard multipliers (`1.0× → 2.5×`).
  - **3D In-World Rarity Light-Beam Relic Drops** & **Interactive Runed Reliquary Chest Unsealing Ceremony** with rarity shockwaves, harmonic WebAudio fanfares, stat-delta cards, and 1-click Equip/Salvage.
  - **Diegetic Story Transmissions** (`>= 2.0s` throttled, zero modal pause, subtitles ON by default).

## 2. Core Loops & Pacing Targets
- **Micro Loop (5–20 s):** Aim/cast → Elemental Primer → Oath Detonation / Perfect Oathstep → Style Combo escalation → In-world glowing Shard & Relic drops.
- **Mission Loop (4–12 min):** War Table Briefing → Multi-stage Encounter (Seals / Hold / Escort / Hunt → Mid-Mission Oath Boon Draft → Boss Fight) → 1–3 Star Rating → XP/Level-Up Cascade → Interactive Reliquary Chest Opening → Next Chapter Unlock.
- **Macro Loop (Hours):** Level Heroes (1→50) → Invest Talent Constellation Points → Equip & Set-Match 5 Relic Slots → Salvage & Forge Upgrades (+0→+10) → Push Heroic & Mythic 3-Star Clears → Unlock Mythic Crown Relics & Codex Chronicles.
- **TTK / TTE Anchors:** Trash mobs `1.5–3.0 s`, Elites `10–22 s`, Story Bosses `75–180 s`; first Level-Up inside `2–4 min`, first Forge upgrade inside `6–10 min`, first Set Bonus inside `20–30 min`.

## 3. Economy, Progression & Balance Math
- **Currencies:**
  - `Ember Shards` (Faucet: kills, mission clears, star milestones, salvage; Hard Sink: Forge upgrades, Talent reforging, Reliquary Keys). Target `S/F ∈ [0.80, 1.05]` through Act V.
  - `Sunfire Ore` (Faucet: elite/boss drops, salvaging Rare+ relics; Hard Sink: +4 to +10 weapon/relic tempering).
  - `Crown Seals` (Faucet: Boss first-clears, 3-Star Act mastery, Heroic/Mythic clears; Hard Sink: Mythic Crown Relic awakening & masterwork tempering).
- **Orthogonal Power Buckets (capped at 4 multiplicative buckets):**
  1. `Power` (additive flat/percent damage from Level + Flame Talents + Relic Power)
  2. `Conditional` (Weakpoint / Stagger / Detonation / Execute bonuses)
  3. `Crit Expectation` (PRD C-constant proc chance × Crit Damage)
  4. `Tempo` (Cooldown Haste + Move Speed, strictly clamped to physical caps)
- **Survivability:** Hyperbolic EHP `mitigation = armor / (armor + 100)` guarantees linear EHP gain per point with zero immortality cliff.
- **Verification Gate:** 10,000-seed headless Monte Carlo economy & pity validator in Vitest verifying `0` NaNs, `p90/p10 <= 2.4`, and exact pity guarantees.

## 4. 6-Act / 12-Chapter Story Campaign Map
| Act | Realm (`mapId`) | Ch | Title | Encounter Type | Story Boss |
| :-: | :--- | :-: | :--- | :--- | :--- |
| **I** | Vowbridge (`vowbridge`) | 1 | The Night the Span Fell | Siege Defense + Boss | Vorn the Bridgebreaker |
| **I** | Vowbridge (`vowbridge`) | 2 | Embers on the River | Seal Breach + Boss | Kaelith, Kiln-Herald |
| **II** | Bellgarth (`bellgarth`) | 3 | Vespers of Ash | Cloister Purge + Boss | Inquisitor Veyl |
| **II** | Bellgarth (`bellgarth`) | 4 | The Shattered Nave | 3-Wave Survival + Boss | Arch-Bellringer Morvath |
| **III** | Harrowmill (`harrowmill`) | 5 | Scorched Furrows | Triple Seal Hunt + Boss | Cinder-Matriarch Ostra |
| **III** | Harrowmill (`harrowmill`) | 6 | The Kiln-Master's Toll | Assault + Boss | Forgemaster Tharn |
| **IV** | Fanewood (`fanewood`) | 7 | Hollow Canopy | Brook Cleansing + Boss | Blightstalker Fenris |
| **IV** | Fanewood (`fanewood`) | 8 | The Elder Bough | Sanctuary Hold + Boss | Sylvan Revenant Caelum |
| **V** | Hewnhollow (`hewnhollow`) | 9 | Chains of the Deep Cut | Quarry Sabotage + Boss | Warden-Captain Drek |
| **V** | Hewnhollow (`hewnhollow`) | 10 | The Quarry Reckoning | Champion Gauntlet + Boss | General Korvath |
| **VI** | Ashen Crucible (`crucible`) | 11 | Gates of the Crucible | Twin Seal Siege + Boss | Kiln-Sentinel Vaelor |
| **VI** | Ashen Crucible (`crucible`) | 12 | Throne of the Ashen Sovereign | 3-Phase Finale | Malrik, The Ashen Sovereign |

## 5. Visual Direction, Worldcraft, Lighting & Anti-Flatness Targets
- **Art Style:** Painted Golden-Hour & Volcanic-Dusk Stylized PBR — warm sunlit stone vs. cool slate-violet shadows, crisp hero silhouettes (`1.2–1.65×` rim boost), high-contrast emissive spells & rarity loot beams.
- **Immediate Live Audit Fixes:**
  1. Remove PvP `FIRST TO 50` score bar during Co-op Raid & Campaign; replace with Mission Objective + Combo Rank + Hero Level/XP bar.
  2. Eliminate the 1px red horizontal artifact across doorways (clipping/distance fog fade on ground telegraphs & lava shoreline).
  3. Overhaul Thermal Updraft ribbons into sleek translucent rising amber-ember air threads (zero blown-out white X-blobs).
  4. Transform The Ashen Crucible into an authentic Volcanic Obsidian Cathedral (`quarry_wall` basalt, scorched ash-slate masonry, crimson-dusk volcanic sky, upward lava bounce, denser drifting embers).
  5. Fix Play page 720p overflow and low-contrast bottom-right match summary text via 6-stop feathered directional scrims & backing pills.
- **Worldcraft & Shader Elevations:**
  - Kill naked 90° wall/pillar-to-ground joins with architectural **plinth bases, stone capitals, cornice moldings, contact AO skirts, and wall-foot weathering**.
  - Add **multiplicative Gaussian light pools** (`lightPoolFalloff`) under every brazier, seal, shrine, and loot beam (carrying full mood even on Low quality!).
  - Add **world-space macro-weathering & height-lerp mortar contrast** in `real.ts` to banish cobblestone & brick tiling repetition.
  - Upgrade **haze & aerial perspective** with subtle vertical height-fog pooling in valleys/moats and clean AgX-inspired highlight roll-off + anti-banding dither.
  - Sculpt **rich multi-part gothic cathedral armor, horned crowns, glowing hearths, and distinct visual identities** for all 6 Campaign Bosses + **3D Rarity Light-Beam Relics & Runed Reliquary Chests**.

## 6. UI, Audio & Accessibility Contracts
- **Anti-SaaS Flagship UI:** Live-canvas Title Screen with 6-stop feathered left scrim, subtle floating screen-space embers, 9-slice ornate gold filigree borders, `#0D0A12` tinted off-blacks, `#F2EFE9` warm parchment off-white, `tabular-nums`, and immediate **Continue Campaign / Begin Campaign** CTA.
- **Interactive Screens:** War Table Realm Map (6 connected realms, chapter selection, difficulty, stars, lore briefing), Oath Tree (interactive 3-path constellation), Hearth Forge (5-slot paper-doll equipment + inventory + salvage + +10 temper anvil with visual sparks), and Reliquary Chest Opening Ceremony.
- **Dopamine Audio Suite:** Procedural + Foley layered WebAudio cues for Level-Up Fanfare, Chest Shake/Crack/Rarity Explosion, Combo Rank-Up Ascending Chimes, Forge Anvil Hammer+Quench, and Story Transmission Horn.
- **XAG / Accessibility:** `>= 4.5:1` contrast, colorblind-safe shape markers + rarity labels, subtitles ON by default, Reduced Motion honors zero shockwave/camera shake/chest flash, full keyboard + controller navigation with zero focus traps.

## 7. QA & Continuous Verification Loop (Loops 1–55 Verified)
- Every milestone passes: `npm run typecheck`, full Vitest suite (`279/279` files, `2,831+` tests including Campaign Economy/Pity/Bounties/Deeds/Loadouts/Session/Layout), `npm run build` (`dist/` production bundle), **9-sitting production CI Smoke parity across all 8 heroes & 6 realms**, and **live GPU WebGL2 headless screenshot inspection** with `CONSOLE_ERRORS: []`, `PAGE_ERRORS: []`.
- **Shipped & Visually Audited Pillars (Loops 1–20):**
  - **Progression & Replayability:** 6-Act / 12-Chapter Campaign, 6 Sculpted Smooth-PBR Boss Archetypes, Boss Rush mode, Defeat & Tactical Retry Ceremony, Rotating Oath Bounties, Endless Mythic+ (`+1..+20`), 8-Hero Mastery Hall, 12-Deed Oath Triumphs Wall (`Claim All Ready`), 3-Slot Buildcraft Loadout Armory (instant Relic + Talent swaps on Forge & War Table), Reliquary 1-Click Salvage + Live Pity Guarantee Tracker, JSON Save Backup/Restore, and Per-Account Save Scoping.
  - **Worldcraft, 3D Sculpture & Bespoke GLSL Shaders:** Smooth dark-fantasy PBR sculptures across all 6 Story Bosses and all 4 Vanguard Enemy types, Crucible molten basalt fissures, feathered GLSL Crucible anchor rings (Boon Dais/Seals/Throne/Vents), grounded Runic Boss Ground Aura (Molten -> Stagger Gold), Volumetric GLSL Phase 3 Eclipse Crown Flames, Volumetric Boss Solar Beam, Clockwise Sweep Oath Seal Ring + Feathered Volumetric Seal Beacon, Tiered Seal Astrolabe Altars, Sculpted Gothic Reliquary Coffers + Parabolic Loot Fountain + 26m Golden Boss Ascension Pillar, 4-Piece Sacred Order Hero Ground Halo + 1st-Person Weapon Relic Rim Lighting, and Realm-Specific Hearth Sconces & Atmospheric Motes across all 6 Realms (Low-Tier Mood Survival certified).
  - **Anti-SaaS Kinetic UI, Combat Feel & Audio:** Title Screen Campaign Journey Ribbon (`★ Sovereign Victor · Saga % · Asc ★N`), Live 3D Menu Stage Sacred Relic Order GLSL Pedestal Halo + Celestial Sovereign Crown Halo & Bokeh Embers, Bespoke Campaign Chapter Loading Screen Dossiers, Contextual Boss Oath Boon Drafts, Illustrated Hero Portraits & Glowing Boss Sigils across Live Transmissions (including Immediate Boss Final Words on defeat), War Table Briefings & Expanded Bestiary Lore Drawers, Heroes Page Chronicles Mastery Strip (+2% Power / +25 HP per Mastery Rank), Company Hero Mastery Hall 16-Trophy Progression (`Rank 5 Veteran · Gilded` & `Rank 10 Oathbound · Mythic` Reliquary Claims + `Claim All Trophies` + `playHeroMasteryClaim` Fanfare), Career Page Unified Saga/Ascension/Gold-Par/Mythic-Rating Record, War Table Dynamic Conquest Road, Daily Rotating Sovereign Pact Contract with Consecutive-Day Streak Escalation (`contractStreak`: `+40% XP`, `+50% + 10%/streak` Shards up to `+110%`, and automatic **MYTHIC Reliquary Upgrade** at Streak `>= 3`), **Sovereign Weekly Vault** (3 escalating Monday-rolling weekly seals at 3/6/10 clears with Mythic+ M+5/M+10 Reliquary tier upgrades, `+10%/key` material scaling up to `+100%`, integrated into `Claim All Ready`, Campaign nav badge & Victory Ceremony), Per-Chapter Mythic+ Key Records & Aggregate Mythic Rating (`Eternal Oathbound`), Speedrun Par Medals (`★ GOLD / SILVER / BRONZE`), Dedicated Boss Rush Speedrun Personal Best Splits (`bestBossRushSec` / `⚡ Rush PB` isolated from Full Chapter PB across War Table, Bestiary & Victory Ceremony), & Combat Power Readiness Meter (`DOMINANT`/`READY`/`CHALLENGING`/`PERILOUS`), Hearth Forge Bulk `Max → +N` Tempering with `★ Masterwork +10` Golden Aura & Cathedral Anvil Chord, Relic Rarity Ascension Transmutation (`ascendRelicRarity`: Common → Mythic preserving Temper & Sacred Order + `playAscendRelic` chime), Inline Emerald/Coral Per-Stat Diff Comparisons, Clickable Sacred Order Vault Filters & `▲ Upgrades` Toggle, Sacred Order Attunement Reforging (`220S/30O/1C`), Relic Favorite Lock Protection, Vault Sorting & `[C|U|R]` Auto-Salvage Threshold Selector, Reliquary `Unseal All (N)` Burst Ceremony with Inline Stat Diffs, Live Sacred Order Set Synergy Previews (`Activates 2/4` / `Completes 4/4 AWAKENED`), Inline Favorite-Lock Protection, `Equip All Upgrades` & `Salvage Downgrades`, Connected Star-Constellation Oath Talent Tree with Live Stat Strip, 3-Slot Buildcraft Loadout Armory, 16-Deed Endgame Triumph Ledger (`Forge Sovereign`, `Mythic Regalia`, `Crucible Blitz`, `Eternal Paragon`), Bestiary Endgame Mastery Filters (`Needs 3★ / Needs Gold Par / Needs M+20`), Replayable Chapter 12 Grand 6-Act Saga Finale Plaque, Infinite Sovereign Ascension Paragon Ranks (`★1+` past Lv 50), Full War Table/Forge Keyboard Hotkeys & Reduced-Motion Compliance, Tactical Pause Loadout Dossier with Live Par Pace Medal, Boss Rush PB Parity & Active Drafted Oath Boons (`✦ Pyre Haste`, etc. mirrored on live HUD buff strip), 14m Golden Stagger-Break Shockwave Pillar & Weapon Relic Burst Flare, Live In-Combat Speedrun Split Clock & Par/PB Pace HUD (`0:04 / PB 0:36 · ⚡ PB PACE`), 360° Overhauled 8 Bespoke Smooth-PBR Sculpted 3D Boss Archetypes across all 6 Realms (including Malrik's Double Eclipse Crown, Obsidian Wing-Spires, Parrying Aegis, Embercleaver & Sigil Mantle; Caelum's Exposed Glowing Living Heartwood, Weeping-Moss Cathedral Skirt, Sculpted Shoulder Knot-Boughs & Organic Ironbark Bough-Mantles; Vaelor's Winged Sanctum Pauldrons, Stabilizer-Vane Chassis & Cross-Fluke Solar Halberd; Vorn/Drek's Waist Tassets, Knuckle-Spiked Gauntlets & 3-Panel Gilded Warlord Mantle; Fenris's Hunched Muscular Dire-Wolf Ribcage, Armored Cinderbound Barding, Snarling Mandible & Bone-Shackled Rend Claws) + Dual-Core Volumetric Boss Solar Lance with Chest Origin Ignition Orb + Signature Per-Boss Elemental Phase II/III VFX (`magmaRing` & `solarBeam` tinted to each Boss's `accentHex`) + Clean On-Screen Boss Waypoint Suppression (zero Boss HP bar overlap) + 16-Seg Gothic Cathedral Ember Shrines + Reusable Cached-World `RaidOverlay.clear()` Fix, Intro Veil Menu Guard & Unified Career Arena/Campaign Copy, Codex Archive Campaign Seal Sync + Illustrated Hero Portraits + `Mark All Read`, Dynamic Living 1st-Person Viewmodel Sacred Order Breathing Rim Glow & Combat Proc Flares (`pulseRelicAura` + `playOrderProc`), Boss Arrival/Phase/Phoenix Resurrection Flame Pillars, 14.5m Oath Seal Purification Pillar, 3D-Projected Crit/Weakpoint/Execute/Order-Proc Combat Popups, Live Mythic+ Affix HUD Chips, Boss `EXECUTE <35%` Pulsing HP Readout, 2.05s Boss Victory Celebration with 26m Golden Ascension Pillar + `0.26×` Slow-Mo + Sequential 3-Star Victory Ceremony & Milestone Ribbons, Dedicated WebAudio Cues, and full multi-viewport certification (`720p` / `1080p` / Steam Deck `1280×800`, 279/279 Vitest suites / 2,832+ tests, 9/9 Production `dist/` CI Sittings + Lowest Quality PASS).
