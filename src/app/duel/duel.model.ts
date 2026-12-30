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
}

export type FighterIndex = 0 | 1;

export interface DuelState {
  round: number;
  fighters: [Fighter, Fighter];
  winner: FighterIndex | null;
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
  return { hp: DUEL_MAX_HP, power: 0, roundsWon };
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

  const step = correct ? DUEL_POWER_STEP : -DUEL_POWER_STEP;
  const power = Math.min(DUEL_MAX_POWER, Math.max(0, state.fighters[player].power + step));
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

/** A strike uses up all of the attacker's power. */
export function strike(state: DuelState, attacker: FighterIndex): DuelState {
  const damage = strikeDamage(state.fighters[attacker].power);
  if (state.winner !== null || damage === 0) return state;

  const fighters: [Fighter, Fighter] = [
    { ...state.fighters[0] },
    { ...state.fighters[1] },
  ];
  fighters[attacker].power = 0;
  return applyDamage({ ...state, fighters }, attacker === 0 ? 1 : 0, damage);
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
  fighters[roundWinner].roundsWon++;
  if (fighters[roundWinner].roundsWon === DUEL_ROUNDS_TO_WIN) {
    return { ...state, fighters, winner: roundWinner };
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
