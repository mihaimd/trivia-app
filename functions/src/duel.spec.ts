import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { DuelRequest } from '../../src/app/duel/duel.model';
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
  const pair = async () => {
    await call('a', { action: 'search', fresh: true });
    const { match } = await call('b', { action: 'search', fresh: true });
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
    assert.deepEqual(Object.keys(question!).sort(), ['number', 'options', 'text']);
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
    const id = await pair();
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
});
