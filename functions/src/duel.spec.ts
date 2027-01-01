import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { DUEL_QUESTION_MS, DUEL_ROUND_MS, DUEL_START_DELAY_MS, DuelRequest } from '../../src/app/duel/duel.model';
import { ABSENT_MS, DAILY_RATED_DUELS, QUESTIONS, handleDuel } from './duel';

/** Just enough of Firestore. Like the real one, transactions cannot read after writing. */
function fakeDb() {
  const docs = new Map<string, any>();
  let ids = 0;
  const snapshot = (path: string) => ({ ref: docRef(path), data: () => structuredClone(docs.get(path)) });
  const docRef = (path: string): any => ({
    path,
    id: path.split('/').pop(),
    collection: (name: string) => collection(`${path}/${name}`),
    get: async () => snapshot(path),
    delete: async () => void docs.delete(path),
  });
  const query = (path: string, test: (data: any) => boolean): any => ({
    limit: () => query(path, test),
    get: async () => ({
      docs: [...docs.keys()]
        .filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
        .filter((key) => test(docs.get(key)))
        .map(snapshot),
    }),
  });
  const collection = (path: string): any => ({
    doc: (id = `match${++ids}`) => docRef(`${path}/${id}`),
    where: (field: string, operator: string, value: any) =>
      query(path, (data) => (operator === '<' ? data[field] < value : data[field] >= value)),
  });
  const db = {
    collection,
    runTransaction: async (run: (transaction: any) => Promise<unknown>) => {
      const writes: (() => void)[] = [];
      const result = await run({
        get: async (target: any) => {
          assert.equal(writes.length, 0, 'read after write');
          return target.path ? snapshot(target.path) : target.get();
        },
        set: (ref: any, data: any) => writes.push(() => docs.set(ref.path, structuredClone(data))),
        update: (ref: any, data: any) =>
          writes.push(() => docs.set(ref.path, { ...docs.get(ref.path), ...structuredClone(data) })),
      });
      writes.forEach((write) => write());
      return result;
    },
  };
  return { db: db as unknown as Firestore, docs };
}

describe('duel function', () => {
  let db: Firestore;
  let docs: Map<string, any>;
  let now: number;

  const call = (uid: string, request: DuelRequest) => handleDuel(db, { uid, name: uid }, request, now);
  const pair = async (join = true) => {
    await call('a', { action: 'search', fresh: true });
    const { match } = await call('b', { action: 'search', fresh: true });
    if (join) {
      await call('a', { action: 'ping', matchId: match!.id });
      await call('b', { action: 'ping', matchId: match!.id });
      now += DUEL_START_DELAY_MS;
    }
    return match!.id;
  };
  const act = (uid: string, action: 'ping' | 'strike' | 'parry' | 'leave', matchId: string) =>
    call(uid, { action, matchId });
  /** Answers correctly, using the server's own question order. */
  const answer = async (uid: string, matchId: string, correct = true) => {
    now += 2000;
    const { question } = await act(uid, 'ping', matchId);
    const item = QUESTIONS.find((entry) => entry.question === question!.text)!;
    return call(uid, {
      action: 'answer',
      matchId,
      number: question!.number,
      option: item.answers.options.findIndex((option) => option.correct === correct),
    });
  };
  const charge = async (uid: string, matchId: string, times: number) => {
    for (let i = 0; i < times; i++) await answer(uid, matchId);
  };

  beforeEach(() => {
    ({ db, docs } = fakeDb());
    now = 1_000_000;
  });

  it('pairs two players using names and scores the server reads itself', async () => {
    docs.set('users/a', { displayName: 'Alice', duelScore: 9999 });
    docs.set('duelScores/a', { score: 4200 });
    assert.equal((await call('a', { action: 'search', fresh: true })).match, null);
    const joined = (await call('b', { action: 'search', fresh: true })).match!;
    const own = (await call('a', { action: 'search', fresh: false })).match!;

    assert.equal(own.id, joined.id);
    assert.deepEqual(own.self, { uid: 'a', name: 'Alice', score: 4200 });
    assert.equal(joined.self.score, 3750);
    assert.deepEqual(docs.get(`duelMatches/${own.id}`).uids, ['b', 'a']);
  });

  it('sends questions without answers and charges power only for the server\'s question', async () => {
    const id = await pair();
    const { question } = await act('a', 'ping', id);
    assert.deepEqual(Object.keys(question!).sort(), ['expiresAt', 'number', 'options', 'text']);
    assert.ok(question!.options.every((option) => typeof option === 'string'));

    const first = await answer('a', id);
    assert.equal(first.correct, true);
    assert.equal(first.state!.fighters[1].power, 20);
    assert.equal(first.question!.number, 1);
    // Sending the same question again changes nothing.
    const repeat = await call('a', { action: 'answer', matchId: id, number: 0, option: 0 });
    assert.equal(repeat.state!.fighters[1].power, 20);
    await assert.rejects(call('a', { action: 'answer', matchId: id, number: 1, option: 0 }), /too fast/);
    assert.equal((await answer('a', id, false)).state!.fighters[1].power, 0);
  });

  it('keeps outsiders out', async () => {
    const id = await pair();
    await assert.rejects(act('c', 'leave', id), /not part/);
    await assert.rejects(call('a', { action: 'leave', matchId: '../users' }), /Unknown/);
  });

  it('reduces a strike while a parry lasts, by the server clock', async () => {
    const id = await pair();
    await charge('a', id, 3);
    await charge('b', id, 1);
    await act('b', 'parry', id);
    const struck = await act('a', 'strike', id);
    // b is the first player in the match; 60% against a 20% parry does 60% of 25 HP.
    assert.equal(struck.state!.fighters[0].hp, 85);
    assert.deepEqual(docs.get(`duelMatches/${id}`).lastStrike, { sequence: 1, attacker: 1, power: 60, parry: 20 });

    await charge('a', id, 3);
    now += 5000;
    assert.equal((await act('a', 'strike', id)).state!.fighters[0].hp, 60);
  });

  it('awards points once when a player leaves', async () => {
    const id = await pair();
    const left = await act('a', 'leave', id);
    await act('b', 'leave', id);

    assert.deepEqual(left.results, [{ before: 3750, after: 3850 }, { before: 3750, after: 3700 }]);
    assert.equal(docs.get('duelScores/b').score, 3850);
    assert.equal(docs.get('duelScores/a').score, 3700);
  });

  it('lets the remaining player win when the other goes silent', async () => {
    const id = await pair();
    await act('a', 'ping', id);
    await act('b', 'ping', id);
    now += ABSENT_MS;
    assert.equal((await act('b', 'ping', id)).state!.winner, null);
    now += 1;
    assert.equal((await act('b', 'ping', id)).state!.winner, 0);
    assert.equal(docs.get('duelScores/a').score, 3700);
  });

  it('gives no points if the opponent never joined', async () => {
    const id = await pair(false);
    now += ABSENT_MS + 1;
    const { results } = await act('a', 'ping', id);
    assert.deepEqual(results![0], { before: 3750, after: 3750, unrated: 'no-show' });
    assert.equal(docs.get('duelScores/a'), undefined);
  });

  it('stops awarding points after the daily limit against one opponent', async () => {
    let results;
    for (let i = 0; i <= DAILY_RATED_DUELS; i++) {
      results = (await act('a', 'leave', await pair())).results;
    }
    assert.equal(results![0].unrated, 'daily-limit');
    assert.equal(docs.get('duelScores/b').score, 3750 + DAILY_RATED_DUELS * 100);
  });

  it('expires unanswered questions on the server before accepting an action', async () => {
    const id = await pair();
    await charge('a', id, 1);
    const current = (await act('a', 'ping', id)).question!;
    now = current.expiresAt - 1;
    assert.equal((await act('b', 'ping', id)).state!.fighters[1].power, 20);
    now++;
    const expired = await call('a', { action: 'answer', matchId: id, number: current.number, option: 0 });
    assert.equal(expired.correct, undefined);
    assert.equal(expired.state!.fighters[1].power, 0);
    assert.equal(expired.question!.number, current.number + 1);
    assert.equal(expired.question!.expiresAt, now + DUEL_QUESTION_MS);
  });

  it('does not accept an answer before the question is issued or the round starts', async () => {
    const id = await pair(false);
    await act('a', 'ping', id);
    await act('b', 'ping', id);
    const early = await call('a', { action: 'answer', matchId: id, number: 0, option: 0 });
    assert.equal(early.correct, undefined);
    now += DUEL_START_DELAY_MS;
    const response = await call('a', { action: 'answer', matchId: id, number: 0, option: 0 });
    assert.equal(typeof response.correct, 'boolean');
  });

  it('resolves a round at 99 seconds and starts a new timer', async () => {
    const id = await pair();
    const path = `duelMatches/${id}`;
    const match = docs.get(path);
    match.state.fighters[0].hp = 75;
    now = match.roundEndsAt;
    docs.get(`${path}/server/data`).lastSeen = [now, now];
    match.state.fighters[1].power = 40;
    docs.get(`${path}/server/data`).questionEndsAt = [now + 1, now + 1];
    const result = await act('a', 'strike', id);
    assert.equal(result.state!.round, 2);
    assert.deepEqual(result.state!.fighters.map((fighter) => fighter.roundsWon), [0, 1]);
    assert.equal(result.state!.fighters[0].hp, 100);
    assert.equal(docs.get(path).roundEndsAt, now + DUEL_ROUND_MS);
  });

  it('resets expired power before deciding a timed round', async () => {
    const id = await pair();
    const path = `duelMatches/${id}`;
    const match = docs.get(path);
    match.state.fighters[0].power = 40;
    now = match.roundEndsAt;
    const server = docs.get(`${path}/server/data`);
    server.lastSeen = [now, now];
    server.questionEndsAt = [now, now + 1];
    const result = await act('a', 'ping', id);
    assert.equal(result.state!.round, 2);
    assert.deepEqual(result.state!.fighters.map((fighter) => fighter.roundsWon), [0, 0]);
  });

  it('uses power to break a health tie and plays another round on an exact tie', async () => {
    const id = await pair();
    const path = `duelMatches/${id}`;
    const match = docs.get(path);
    match.state.fighters[0].power = 40;
    now = match.roundEndsAt;
    docs.get(`${path}/server/data`).lastSeen = [now, now];
    docs.get(`${path}/server/data`).questionEndsAt = [now + 1, now + 1];
    let result = await act('a', 'ping', id);
    assert.deepEqual(result.state!.fighters.map((fighter) => fighter.roundsWon), [1, 0]);
    now = docs.get(path).roundEndsAt;
    const server = docs.get(`${path}/server/data`);
    server.lastSeen = [now, now];
    result = await act('a', 'ping', id);
    assert.equal(result.state!.round, 3);
    assert.deepEqual(result.state!.fighters.map((fighter) => fighter.roundsWon), [1, 0]);
    assert.equal(result.state!.winner, null);
  });

  it('settles the duel when the timed round gives a player a second round win', async () => {
    const id = await pair();
    const path = `duelMatches/${id}`;
    const match = docs.get(path);
    match.state.fighters[1].roundsWon = 1;
    match.state.fighters[0].hp = 50;
    now = match.roundEndsAt;
    docs.get(`${path}/server/data`).lastSeen = [now, now];
    const result = await act('a', 'ping', id);
    assert.equal(result.state!.winner, 1);
    assert.equal(result.results![1].after, 3850);
    assert.equal(docs.get(path).roundEndsAt, null);
  });
});
