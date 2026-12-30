import {
  answerQuestion,
  applyDamage,
  clampDuelScore,
  closestOpponent,
  endParry,
  forfeit,
  getDuelLeague,
  getDuelLeagueProgress,
  newDuel,
  parriedDamage,
  parry,
  seededShuffle,
  strike,
} from './duel.model';

describe('Trivia Duel rules', () => {
  it('starts new players at 3750 without changing an existing zero score', () => {
    expect(clampDuelScore(undefined)).toBe(3750);
    expect(clampDuelScore(0)).toBe(0);
    expect(clampDuelScore(3750 + 100)).toBe(3850);
    expect(clampDuelScore(3750 - 50)).toBe(3700);
  });

  it('calculates progress within the current league', () => {
    expect(getDuelLeagueProgress(3750)).toEqual({ league: 'Silver', maximum: 5000, percent: 50 });
    expect(getDuelLeagueProgress(2500)).toEqual({ league: 'Bronze', maximum: 2500, percent: 100 });
    expect(getDuelLeagueProgress(5001)).toEqual({ league: 'Gold', maximum: 7500, percent: 0.04 });
    expect(getDuelLeagueProgress(10000)).toEqual({ league: 'Diamond', maximum: 10000, percent: 100 });
  });

  it('adds 20% for correct answers and resets power for wrong answers', () => {
    let duel = answerQuestion(newDuel(), 0, false);
    expect(duel.fighters[0].power).toBe(0);
    for (let i = 0; i < 6; i++) duel = answerQuestion(duel, 0, true);
    expect(duel.fighters[0].power).toBe(100);
    duel = answerQuestion(duel, 0, false);
    expect(duel.fighters[0].power).toBe(0);
    duel = answerQuestion(answerQuestion(duel, 1, true), 1, true);
    expect(answerQuestion(duel, 1, false).fighters.map((fighter) => fighter.power)).toEqual([0, 0]);
  });

  it('turns power into damage and spends it', () => {
    const hpAfterStrike = (power: number) => {
      const duel = newDuel();
      duel.fighters[0].power = power;
      const next = strike(duel, 0);
      return [next.fighters[1].hp, next.fighters[0].power];
    };

    expect([20, 40, 60, 80, 100].map(hpAfterStrike)).toEqual([
      [100, 20], [90, 0], [75, 0], [50, 0], [20, 0],
    ]);
  });

  it('lets more of a strike through the further it is above the parry', () => {
    const landed = (parryPower: number) => [40, 60, 80, 100].map((power) => parriedDamage(power, parryPower));

    expect(landed(20)).toEqual([5, 15, 40, 72]);
    expect(landed(40)).toEqual([0, 13, 30, 64]);
    expect(landed(60)).toEqual([0, 0, 25, 48]);
    expect(landed(80)).toEqual([0, 0, 0, 40]);
    expect(landed(100)).toEqual([0, 0, 0, 0]);
  });

  it('parries with at least 20% power and keeps defending until the parry ends', () => {
    const duel = newDuel();
    expect(parry(duel, 1)).toBe(duel);
    duel.fighters[0].power = 100;
    duel.fighters[1].power = 20;

    const parried = parry(duel, 1);
    const struck = strike(parried, 0);
    expect(struck.fighters[1]).toEqual(jasmine.objectContaining({ hp: 28, power: 0, parry: 20 }));
    expect(endParry(struck, 1).fighters[1].parry).toBe(0);
  });

  it('gives a forfeited duel to the other player, unless it is already decided', () => {
    const duel = forfeit(newDuel(), 0);
    expect(duel.winner).toBe(1);
    expect(forfeit(duel, 1)).toBe(duel);
  });

  it('gives both players the same question order for a match', () => {
    const items = Array.from({ length: 20 }, (_, index) => index);
    const order = seededShuffle(items, 'match-1');
    expect(seededShuffle(items, 'match-1')).toEqual(order);
    expect(seededShuffle(items, 'match-2')).not.toEqual(order);
    expect([...order].sort((a, b) => a - b)).toEqual(items);
  });
  it('assigns leagues at their boundaries', () => {
    expect([0, 2500, 2501, 5000, 5001, 7500, 7501, 10000].map(getDuelLeague)).toEqual([
      'Bronze', 'Bronze', 'Silver', 'Silver', 'Gold', 'Gold', 'Diamond', 'Diamond',
    ]);
  });

  it('pairs with the closest score in either direction, never with yourself', () => {
    const me = { uid: 'me', name: 'Me', score: 3000 };
    const higher = { uid: 'higher', name: 'H', score: 3200 };
    const lower = { uid: 'lower', name: 'L', score: 2900 };

    expect(closestOpponent(me, [me, higher, lower])).toBe(lower);
    expect(closestOpponent(me, [higher])).toBe(higher);
    expect(closestOpponent(me, [me])).toBeUndefined();
  });

  it('plays a third round at one win each and then declares the winner', () => {
    let duel = applyDamage(newDuel(), 1, 100);
    duel = applyDamage(duel, 0, 40);
    expect(duel.fighters[0].hp).toBe(60);

    duel = applyDamage(duel, 0, 70);
    expect(duel.round).toBe(3);
    expect(duel.winner).toBeNull();
    expect(duel.fighters.map((f) => [f.hp, f.power, f.roundsWon])).toEqual([[100, 0, 1], [100, 0, 1]]);

    duel = applyDamage(duel, 1, 100);
    expect(duel.winner).toBe(0);
    expect(applyDamage(duel, 0, 100)).toBe(duel);
  });
});
