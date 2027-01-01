export const DUEL_MAX_SCORE = 10000;
export const DUEL_START_SCORE = 3750;
export const DUEL_ROUNDS_TO_WIN = 2;
export const DUEL_MAX_HP = 100;
export const DUEL_MAX_POWER = 100;
export const DUEL_POWER_STEP = 20;
export const DUEL_WIN_POINTS = 100;
export const DUEL_LOSS_POINTS = -50;

export interface DuelPlayer {
  uid: string;
  name: string;
  score: number;
}

export interface DuelMatch {
  id: string;
  self: DuelPlayer;
  opponent: DuelPlayer;
}

export type DuelLeague = 'Bronze' | 'Silver' | 'Gold' | 'Diamond';

export interface Fighter {
  hp: number;
  power: number;
  roundsWon: number;
  /** Power level of the active parry, 0 when not parrying. */
  parry: number;
}

export type FighterIndex = 0 | 1;

export interface DuelState {
  round: number;
  fighters: [Fighter, Fighter];
  winner: FighterIndex | null;
}

// The types below are shared by the app and the Cloud Function that runs the duel.

/** Must match the region the app calls. */
export const DUEL_REGION = 'us-central1';
export const DUEL_PARRY_MS = 5000;
export const DUEL_ROUND_MS = 99000;
export const DUEL_QUESTION_MS = 10000;
export const DUEL_START_DELAY_MS = 3000;
export const DUEL_ANSWER_FEEDBACK_MS = 1000;

export interface DuelStrike {
  sequence: number;
  attacker: FighterIndex;
  /** Power of the strike, and of the parry it ran into (0 if none). */
  power: number;
  parry: number;
}

export interface DuelScoreResult {
  before: number;
  after: number;
  /** Why no league points were given. */
  unrated?: 'daily-limit' | 'no-show';
}

export interface SharedDuel {
  players: DuelPlayer[];
  uids: string[];
  state: DuelState;
  roundEndsAt?: number | null;
  lastStrike?: DuelStrike;
  /** One per player, written when the duel ends. */
  results?: DuelScoreResult[];
}

/** A question as the player receives it: without the correct answer. */
export interface DuelQuestion {
  number: number;
  text: string;
  options: string[];
  expiresAt: number;
}

export type DuelRequest =
  | { action: 'search'; fresh: boolean }
  | { action: 'cancel' }
  | { action: 'ping' | 'strike' | 'parry' | 'leave'; matchId: string }
  | { action: 'answer'; matchId: string; number: number; option: number };

export interface DuelResponse {
  match?: DuelMatch | null;
  state?: DuelState;
  results?: DuelScoreResult[];
  question?: DuelQuestion;
  correct?: boolean;
  serverNow?: number;
}

export function clampDuelScore(score: number | undefined): number {
  return Math.min(DUEL_MAX_SCORE, Math.max(0, score ?? DUEL_START_SCORE));
}

export function getDuelLeague(score: number): DuelLeague {
  if (score <= 2500) return 'Bronze';
  if (score <= 5000) return 'Silver';
  if (score <= 7500) return 'Gold';
  return 'Diamond';
}

export function getDuelLeagueProgress(score: number): { league: DuelLeague; maximum: number; percent: number } {
  const clamped = clampDuelScore(score);
  const league = getDuelLeague(clamped);
  const minimum = league === 'Bronze' ? 0 : league === 'Silver' ? 2500 : league === 'Gold' ? 5000 : 7500;
  const maximum = minimum + 2500;
  return { league, maximum, percent: (clamped - minimum) / (maximum - minimum) * 100 };
}

export function closestOpponent<T extends DuelPlayer>(
  player: DuelPlayer,
  candidates: T[],
): T | undefined {
  const distance = (other: T) => Math.abs(other.score - player.score);
  return candidates
    .filter((other) => other.uid !== player.uid)
    .sort((a, b) => distance(a) - distance(b))[0];
}

function newFighter(roundsWon = 0): Fighter {
  return { hp: DUEL_MAX_HP, power: 0, roundsWon, parry: 0 };
}

export function newDuel(): DuelState {
  return { round: 1, fighters: [newFighter(), newFighter()], winner: null };
}

export function answerQuestion(
  state: DuelState,
  player: FighterIndex,
  correct: boolean,
): DuelState {
  if (state.winner !== null) return state;

  const power = correct ? Math.min(DUEL_MAX_POWER, state.fighters[player].power + DUEL_POWER_STEP) : 0;
  if (power === state.fighters[player].power) return state;

  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  fighters[player].power = power;
  return { ...state, fighters };
}

export function strikeDamage(power: number): number {
  if (power >= 100) return 80;
  if (power >= 80) return 50;
  if (power >= 60) return 25;
  if (power >= 40) return 10;
  return 0;
}

/**
 * A parry blocks strikes of its own power or weaker. The further a strike is
 * above the parry, the more of its damage gets through.
 */
export function parriedDamage(strikePower: number, parryPower: number): number {
  const damage = strikeDamage(strikePower);
  if (parryPower <= 0) return damage;

  const gap = strikePower - parryPower;
  const effectiveness = gap >= 80 ? 0.9 : gap >= 60 ? 0.8 : gap >= 40 ? 0.6 : gap > 0 ? 0.5 : 0;
  return Math.round(damage * effectiveness);
}

/** A strike uses up all of the attacker's power. */
export function strike(state: DuelState, attacker: FighterIndex): DuelState {
  const power = state.fighters[attacker].power;
  if (state.winner !== null || strikeDamage(power) === 0) return state;

  const target: FighterIndex = attacker === 0 ? 1 : 0;
  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  fighters[attacker].power = 0;
  return applyDamage({ ...state, fighters }, target, parriedDamage(power, fighters[target].parry));
}

/** A parry uses up all of the player's power. */
export function parry(state: DuelState, player: FighterIndex): DuelState {
  const { power, parry: active } = state.fighters[player];
  if (state.winner !== null || active > 0 || power < DUEL_POWER_STEP) return state;

  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  fighters[player].power = 0;
  fighters[player].parry = power;
  return { ...state, fighters };
}

export function endParry(state: DuelState, player: FighterIndex): DuelState {
  if (state.fighters[player].parry === 0) return state;

  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  fighters[player].parry = 0;
  return { ...state, fighters };
}

export function forfeit(state: DuelState, leaver: FighterIndex): DuelState {
  if (state.winner !== null) return state;
  return { ...state, winner: leaver === 0 ? 1 : 0 };
}

/** The same seed gives both players the same question order. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  let value = 2166136261;
  for (const char of seed) {
    value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  }
  const random = () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** HP never regenerates within a round; reaching 0 loses that round. */
export function applyDamage(
  state: DuelState,
  target: FighterIndex,
  damage: number,
): DuelState {
  if (state.winner !== null || damage <= 0) return state;

  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  fighters[target].hp = Math.max(0, fighters[target].hp - damage);
  if (fighters[target].hp > 0) return { ...state, fighters };

  const roundWinner: FighterIndex = target === 0 ? 1 : 0;
  return finishRound({ ...state, fighters }, roundWinner);
}

/** Resolves a timed-out round by health, then power; a tie awards no round. */
export function timeOutRound(state: DuelState): DuelState {
  if (state.winner !== null) return state;
  const [first, second] = state.fighters;
  const difference = first.hp - second.hp || first.power - second.power;
  return finishRound(state, difference === 0 ? null : difference > 0 ? 0 : 1);
}

function finishRound(state: DuelState, roundWinner: FighterIndex | null): DuelState {
  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  if (roundWinner !== null) {
    fighters[roundWinner].roundsWon++;
    if (fighters[roundWinner].roundsWon === DUEL_ROUNDS_TO_WIN) {
      return { ...state, fighters, winner: roundWinner };
    }
  }
  return {
    round: state.round + 1,
    fighters: [
      newFighter(fighters[0].roundsWon),
      newFighter(fighters[1].roundsWon),
    ],
    winner: null,
  };
}
