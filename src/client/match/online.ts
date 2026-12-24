// A sitting of play on a match server: two teams of five, with other people in some of the
// seats and the server's bots in the rest, played for an objective or for defeats alone.
//
// The server runs the match. This keeps track of who is in which seat and how the match stands,
// in the same shape the screen reads from a match played here in the browser (`Sitting`).

import { type BoonId, isBoonId } from '../../sim/boons';
import type { ItemId } from '../../sim/itemStore';
import type { CardInfo } from '../../sim/card';
import type { Body, HeroId } from '../../sim/data';
import { EMBER_SHRINE, type HazardSnapshot } from '../../sim/hazards';
import type { MapDef } from '../../sim/map';
import type { ObjectiveEvent, ObjectiveView, RaidEvent, RaidSnapshot } from '../../sim/modes';
import { type BotLevelId, type RoomGame, TEAM_COUNT } from '../../sim/net/arena';
import { OBJECTIVE_LIST, readObjective } from '../../sim/net/objective';
import type { CallHeard, EmoteSeen, NextPlace, RoomLevel, Said, SeatInfo, SeatNote, Standing } from '../../sim/net/protocol';
import type { Plain } from '../../sim/net/state';
import { unpackTally } from '../../sim/tally';
import type { Unit } from '../../sim/types';
import { clone, v3 } from '../../sim/vec';
import type { NetClient, NetWorld, PickAsk } from '../net/client';
import type { BoonOfferView, OathStateView, Seat, SessionConfig, Sitting } from './session';

/** A room code as it is typed: five letters and digits, in capitals. */
export const tidyRoom = (typed: string): string => typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

/** A seat whose unit is looked up afresh each time, because the server's picture replaces units as it goes. */
class OnlineSeat implements Seat {
  readonly bot = null;
  title = -1;
  card: CardInfo | null = null;
  defeats = 0;
  assists = 0;
  falls = 0;
  damage = 0;
  healing = 0;
  shielded = 0;

  constructor(
    private readonly world: NetWorld,
    readonly index: number,
    readonly team: number,
    readonly hero: HeroId,
    readonly body: Body,
    public name: string,
    readonly unitId: number,
    /** True while a person is playing the seat, false while one of the server's bots is. */
    public person: boolean,
    private last: Unit,
  ) {}

  get unit(): Unit {
    const now = this.world.unit(this.unitId);
    if (now) this.last = now;
    return this.last;
  }
}

/** Who is playing on one team of a room. */
export interface TeamLine {
  /** The people on it, by name, in seat order. */
  people: string[];
  /** True while a bot still has a seat on it, or one stands empty, so that one more person can play there. */
  open: boolean;
}

/** A player's name is shown whole. The display shows the first word of a name, so the gaps are made unbreakable. */
const shown = (name: string): string => name.replace(/ /g, ' ');

export class OnlineSession implements Sitting {
  readonly mode = 'online' as const;
  readonly map: MapDef;
  readonly world: NetWorld;
  seats: OnlineSeat[] = [];
  me!: OnlineSeat;
  readonly score: [number, number] = [0, 0];
  ticksLeft = 0;
  /** How many defeats (or points, in an objective mode) win the match, or 0 if the server is not keeping score. */
  target = 0;
  /** The objective being played for, as the server's rules show it. Null in a room played for defeats alone. */
  objective: ObjectiveView | null = null;
  winner: number | null = null;
  /** Seconds until the next match starts, once this one is over. */
  nextIn = 0;
  /** Why the connection ended, once it has. */
  lost: string | null = null;
  /** The title last asked to wear in the room, so that it is sent again only when it changes. */
  titleSent = -1;
  /** The card last shown to the room, so that it is sent again only when it changes. */
  cardSent: CardInfo | null = null;
  /** True while the server says a bot is playing this player's hero for them, as they have sent nothing for a while. */
  private stoodIn = false;
  /** True once the hero has come back to the player from the bot that stood in, until that is told. */
  private handedBack = false;

  private readonly byUnit = new Map<number, OnlineSeat>();
  private roster: SeatInfo[];
  private stale = true;
  private standing: Standing | null = null;
  private readonly notes: SeatNote[] = [];
  private readonly heard: CallHeard[] = [];
  private readonly seen: EmoteSeen[] = [];
  private readonly said: Said[] = [];

  constructor(
    /** What the player has asked to play: changed in place when they pick another hero or team in the room. */
    public config: SessionConfig,
    readonly net: NetClient,
  ) {
    this.map = net.map;
    this.world = net.world;
    this.roster = net.roster;
    net.onRoster = (roster) => {
      this.roster = roster;
      this.stale = true;
      // Heard even with the tab put away, when nothing is drawn: the list that hands the hero back comes later.
      const mine = roster.find((s) => s.seat === this.net.seat);
      if (mine?.absent) this.stoodIn = true;
      else if (this.stoodIn && mine) {
        this.stoodIn = false;
        this.handedBack = true;
      }
    };
    net.onStanding = (standing) => this.stand(standing);
    net.onClose = (reason) => (this.lost = reason);
    net.onSeat = (note) => {
      // The seat may be another one now, on the other team.
      this.stale = true;
      this.notes.push(note);
    };
    net.onCall = (call) => {
      if (this.heard.length < 32) this.heard.push(call);
    };
    net.onEmote = (emote) => {
      if (this.seen.length < 32) this.seen.push(emote);
    };
    net.onSaid = (said) => {
      if (this.said.length < 32) this.said.push(said);
    };
    this.seat();
    // The team asked for is the one the server gave, until the player asks for another.
    this.config = { ...config, team: this.me.team };
    if (net.standing) this.stand(net.standing);
    this.read();
  }

  /** The code a friend types to join this room. */
  get room(): string {
    return this.net.room;
  }

  /** What the room is played for. */
  get game(): RoomGame {
    return this.net.game;
  }

  /** True for Co-op Raid rooms where all players share team 0 against The Ashen Sovereign. */
  get coop(): boolean {
    return this.net.coop;
  }

  /** False for a room of people only, where seats nobody plays stand empty. */
  get bots(): boolean {
    return this.net.bots;
  }

  /** How many seats each side has, the empty ones too: 5 in Co-op/5v5, 3 in Crownfall, 1-2 in a duel. */
  get perSide(): number {
    return this.net.coop ? Math.max(1, this.roster.length) : Math.max(1, Math.round(this.roster.length / TEAM_COUNT));
  }

  /** True for free play: the practice yard with friends, where no score is kept and any form can be tried. */
  get freePlay(): boolean {
    return this.net.game === 'freeplay';
  }

  /** What the objective's rules have announced since this was last asked, oldest first, in step with the picture. */
  takeNews(): ObjectiveEvent[] {
    return this.net.drainNews();
  }

  /** High-level Raid announcements received since this was last asked, oldest first. */
  takeRaidNews(): RaidEvent[] {
    return this.net.drainRaidNews();
  }

  raidView(): RaidSnapshot | null {
    return this.net.raidWire?.raid ?? null;
  }

  hazardSnapshot(): HazardSnapshot | null {
    const wire = this.net.raidWire;
    if (!wire) return null;
    const s = wire.shrine;
    const grantedBoon = s?.boonId && isBoonId(s.boonId) ? s.boonId : null;
    return {
      mapId: this.map.id,
      tick: this.world.tick,
      waveCount: (wire.hazardMask >> 4) & 0xf,
      floodActive: (wire.hazardMask & 1) !== 0,
      galeSurgeActive: (wire.hazardMask & 2) !== 0,
      telegraphs: [],
      shrine: {
        status: s ? s.status : 'dormant',
        pos: s ? clone(s.pos) : v3(),
        radius: EMBER_SHRINE.defaultRadius,
        openTick: 0,
        expireTick: 0,
        capturingTeam: s && s.status === 'open' && s.owner >= 0 ? s.owner : null,
        progress: s ? s.progress : 0,
        contested: s ? s.contested : false,
        capturedByTeam: s && s.status === 'captured' && s.owner >= 0 ? s.owner : null,
        grantedBoon,
        spawnIndex: 0,
      },
      activeBoon:
        s && s.status === 'captured' && s.owner >= 0 && grantedBoon
          ? { team: s.owner, boonId: grantedBoon, startTick: 0, untilTick: this.world.tick + 1 }
          : null,
    };
  }

  oathState(unitId: number): OathStateView {
    const extra = this.net.heroExtra(unitId);
    if (extra) return { meter: extra.oathMeter, lit: extra.oathLit };
    const u = this.world.unit(unitId);
    return { meter: u?.oathMeter ?? 0, lit: u?.oathLit === true };
  }

  boonOffer(): BoonOfferView | null {
    return this.net.getBoonOffer();
  }

  pickBoon(boonId: BoonId): void {
    this.net.sendBoonPick(boonId);
  }

  /** Takes the objective from the picture of the match. The cart is shown where the player's own game stands it. */
  private read(): void {
    const entries = this.world.lists.get(OBJECTIVE_LIST) as Plain[] | undefined;
    this.objective = entries && entries.length > 0 ? readObjective(entries, this.net.cartPose()) : null;
  }

  get over(): boolean {
    return this.winner !== null;
  }

  /** The room plays match after match. Only losing the connection ends the sitting. */
  get spent(): boolean {
    return this.lost !== null;
  }

  seatOf(unitId: number): Seat | undefined {
    return this.byUnit.get(unitId);
  }

  creditTo(unitId: number | null): Seat | undefined {
    if (unitId === null) return undefined;
    const unit = this.world.unit(unitId);
    return this.byUnit.get(unit?.summon ? unit.summon.owner : unitId);
  }

  /** The team the player is on. */
  get team(): number {
    return this.me.team;
  }

  /** What the player has asked to change to that waits until they are at their gate, or null. */
  get waiting(): SeatNote['waiting'] {
    return this.net.waiting;
  }

  /** Asks to play another hero, version or set of forms, or on the other team, without leaving the room. */
  pick(ask: PickAsk): void {
    this.net.pick(ask);
  }

  /** Asks the authoritative match server to buy/upgrade an Item Store item in spawn. */
  buyItem(item: ItemId): void {
    this.net.sendBuyItem(item);
  }

  /** The server's answers to picks since this was last asked, oldest first. */
  takeSeatNotes(): SeatNote[] {
    return this.notes.splice(0);
  }

  /** Team mates' calls since this was last asked, oldest first. */
  takeCalls(): CallHeard[] {
    return this.heard.splice(0);
  }

  /** Everyone else's emotes since this was last asked, oldest first. */
  takeEmotes(): EmoteSeen[] {
    return this.seen.splice(0);
  }

  /** True if the people in this room can chat: a room of friends. */
  get chat(): boolean {
    return this.net.chat;
  }

  /** Says a line of chat to the player's team, or with `all` to everyone in the room. */
  say(line: string, all: boolean): void {
    this.net.say(line, all);
  }

  /** Lines of chat said to the player since this was last asked, their own among them, oldest first. */
  takeSaid(): Said[] {
    return this.said.splice(0);
  }

  /** The seat by its number in the room. */
  seatAt(index: number): Seat | undefined {
    return this.seats.find((s) => s.index === index);
  }

  /** True once, when the player has their hero back from the bot that played it while they were away. */
  takeHandedBack(): boolean {
    const back = this.handedBack;
    this.handedBack = false;
    return back;
  }

  /** Who is playing on each team, as the server last said. */
  teams(): TeamLine[] {
    const lines: TeamLine[] = Array.from({ length: TEAM_COUNT }, () => ({ people: [], open: false }));
    for (const info of this.roster) {
      const line = lines[info.team];
      if (!line) continue;
      // A seat kept for someone whose connection dropped is theirs, not a bot's to give away.
      if (info.away) line.people.push(`${info.name} (reconnecting)`);
      else if (info.bot || info.empty) line.open = true;
      else line.people.push(info.seat === this.net.seat ? 'You' : info.absent ? `${info.name} (away)` : info.name);
    }
    return lines;
  }

  /** Leaves the room on purpose: the seat goes to a bot at once. */
  leave(): void {
    if (this.lost === null) this.lost = 'You left the match.';
    this.net.leave();
  }

  /** True if the connection dropped rather than being closed on purpose: the seat is kept, to be taken back with the key. */
  get dropped(): boolean {
    return this.net.dropped;
  }

  /** Where the room's next match is played, if not here: what someone in it picked, or Quick play's next map. */
  get next(): NextPlace | null {
    return this.standing?.next ?? null;
  }

  /** Where the room went once it moved on to its next match: the game is to come back to it there. Null otherwise. */
  get moveTo(): NextPlace | null {
    return this.net.moveTo;
  }

  /** True if the player can pick what the room plays next: a room of friends. */
  get picksNext(): boolean {
    return this.net.picksNext;
  }

  /** Asks for the room's next match to be played for `game`, on `map` for an objective mode. */
  askNext(game: RoomGame, map: string | null): void {
    this.net.askNext(game, map);
  }

  /** How well the room's bots play, and who set it. Null in a room without bots. */
  get roomLevel(): RoomLevel | null {
    return this.net.roomLevel;
  }

  /** True if the player can set how well the room's bots play: a room of friends with bots. */
  get setsLevel(): boolean {
    return this.net.setsLevel;
  }

  /** Asks for the room's bots to play as well as `level` says, from now on. */
  askLevel(level: BotLevelId): void {
    this.net.askLevel(level);
  }

  /**
   * Call once a frame. Keeps the clock, and takes up any change in who sits where.
   * Returns true when a seat has changed hands or changed its name, so that bodies and name tags are gone over again.
   */
  sync(): boolean {
    this.read();
    const s = this.standing;
    if (s) {
      const now = this.net.stats.serverTick;
      this.ticksLeft = Math.max(0, s.endsAt - now);
      this.nextIn = s.nextAt === null ? 0 : Math.max(0, (s.nextAt - now) / s.tickRate);
    }
    return this.stale ? this.seat() : false;
  }

  /**
   * Fits the seats to the server's list. A seat whose new hero has not come into view yet keeps
   * who it had, and is tried again next frame: the list arrives a moment before the picture does.
   */
  private seat(): boolean {
    const { world } = this;
    let changed = false;
    let waiting = false;
    const next: OnlineSeat[] = [];
    for (const info of this.roster) {
      // A seat standing empty in a room without bots has no hero in the match to show.
      if (info.empty) continue;
      const had = this.seats.find((x) => x.index === info.seat);
      if (had && had.unitId === info.unit && had.hero === info.hero && had.body === info.body) {
        // The same hero carries on. Only who is playing it may have changed: a bot takes over where a person left.
        const name = shown(info.name);
        if (had.name !== name || had.person === info.bot) changed = true;
        had.name = name;
        had.person = !info.bot;
        had.title = info.title ?? -1;
        had.card = info.card ?? null;
        next.push(had);
        continue;
      }
      const unit = world.unit(info.unit);
      if (!unit) {
        waiting = true;
        if (had) next.push(had);
        continue;
      }
      const seat = new OnlineSeat(world, info.seat, info.team, info.hero, info.body, shown(info.name), info.unit, !info.bot, unit);
      seat.title = info.title ?? -1;
      seat.card = info.card ?? null;
      next.push(seat);
      changed = true;
    }
    if (next.length !== this.seats.length) changed = true;
    this.seats = next;
    this.byUnit.clear();
    for (const s of next) this.byUnit.set(s.unitId, s);
    const me = next.find((x) => x.index === this.net.seat);
    if (me) this.me = me;
    this.stale = waiting;
    this.tally();
    return changed;
  }

  private stand(standing: Standing): void {
    this.standing = standing;
    this.score[0] = standing.score[0];
    this.score[1] = standing.score[1];
    this.target = standing.target;
    this.winner = standing.winner;
    this.tally();
  }

  private tally(): void {
    const tallies = this.standing?.tallies;
    if (!tallies) return;
    for (const s of this.seats) {
      const t = tallies[s.index];
      if (t) unpackTally(s, t);
    }
  }
}
