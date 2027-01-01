import { randomUUID } from 'node:crypto';
import { DocumentReference, Firestore, Timestamp, Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import source from '../../src/assets/data/questionsByCampaign1.json';
import {
  DUEL_LOSS_POINTS,
  DUEL_ANSWER_FEEDBACK_MS,
  DUEL_PARRY_MS,
  DUEL_QUESTION_MS,
  DUEL_ROUND_MS,
  DUEL_START_DELAY_MS,
  DUEL_WIN_POINTS,
  DuelMatch,
  DuelPlayer,
  DuelQuestion,
  DuelRequest,
  DuelResponse,
  DuelScoreResult,
  DuelState,
  FighterIndex,
  SharedDuel,
  answerQuestion,
  clampDuelScore,
  closestOpponent,
  endParry,
  forfeit,
  newDuel,
  parry,
  seededShuffle,
  strike,
  timeOutRound,
} from '../../src/app/duel/duel.model';

/** A player who has not been heard from for this long loses the duel. */
export const ABSENT_MS = 30000;
export const MIN_ANSWER_MS = 800;
export const DAILY_RATED_DUELS = 5;
const SEARCH_STALE_MS = 15000;
const MATCH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PAIR_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
const CLEANUP_BATCH = 20;

// Placeholder until the duel has its own question file, which should not ship with the app.
export const QUESTIONS = source.filter(
  (item, index) => source.findIndex((other) => other.question === item.question) === index,
);

export interface Caller {
  uid: string;
  name?: string;
}

interface QueueEntry extends DuelPlayer {
  status: 'waiting' | 'matched';
  lastSeen: number;
  match?: DuelMatch;
}

/** Match data the players cannot read. Times come from the server clock. */
interface ServerData {
  seed: string;
  asked: number[];
  lastAnswer: number[];
  parryUntil: number[];
  lastSeen: number[];
  joined: boolean[];
  questionEndsAt?: (number | null)[];
}

type MatchRequest = Extract<DuelRequest, { matchId: string }>;

export async function handleDuel(
  db: Firestore,
  caller: Caller,
  request: DuelRequest,
  now?: number,
): Promise<DuelResponse> {
  switch (request?.action) {
    case 'search':
      // Cleanup must never break the search.
      if (request.fresh) await deleteOldData(db, now ?? Date.now()).catch((error) => console.warn('Cleanup failed:', error));
      return search(db, caller, request.fresh, now ?? Date.now());
    case 'cancel':
      await db.collection('duelQueue').doc(caller.uid).delete();
      return {};
    case 'ping':
    case 'answer':
    case 'strike':
    case 'parry':
    case 'leave':
      if (typeof request.matchId !== 'string' || !/^\w+$/.test(request.matchId)) break;
      return play(db, caller.uid, request, now);
  }
  throw new HttpsError('invalid-argument', 'Unknown duel request.');
}

function search(db: Firestore, caller: Caller, fresh: boolean, now: number): Promise<DuelResponse> {
  const queue = db.collection('duelQueue');
  const ownRef = queue.doc(caller.uid);
  return db.runTransaction(async (transaction) => {
    const own = (await transaction.get(ownRef)).data() as QueueEntry | undefined;
    // The opponent may have paired with us since the last call.
    if (!fresh && own?.status === 'matched' && own.match) return { match: own.match };

    const profile = (await transaction.get(db.collection('users').doc(caller.uid))).data();
    const score = (await transaction.get(db.collection('duelScores').doc(caller.uid))).data();
    const self: DuelPlayer = {
      uid: caller.uid,
      name: String(profile?.['displayName'] || caller.name || 'Player').slice(0, 40),
      score: clampDuelScore(score?.['score']),
    };
    const waiting = await transaction.get(queue.where('lastSeen', '>=', now - SEARCH_STALE_MS));
    const found = closestOpponent(
      self,
      waiting.docs.map((entry) => entry.data() as QueueEntry).filter((entry) => entry.status === 'waiting'),
    );
    if (!found) {
      transaction.set(ownRef, { ...self, status: 'waiting', lastSeen: now });
      return { match: null };
    }

    const opponent: DuelPlayer = { uid: found.uid, name: found.name, score: found.score };
    const matchRef = db.collection('duelMatches').doc();
    const match: DuelMatch = { id: matchRef.id, self, opponent };
    transaction.set(matchRef, {
      players: [self, opponent],
      uids: [self.uid, opponent.uid],
      state: newDuel(),
      roundEndsAt: null,
      createdAt: Timestamp.fromMillis(now),
    });
    transaction.set(matchRef.collection('server').doc('data'), {
      seed: randomUUID(),
      asked: [0, 0],
      lastAnswer: [0, 0],
      parryUntil: [0, 0],
      lastSeen: [now, now],
      joined: [false, false],
      questionEndsAt: [null, null],
    } satisfies ServerData);
    transaction.set(ownRef, { ...self, status: 'matched', lastSeen: now, match });
    transaction.set(queue.doc(opponent.uid), {
      ...opponent,
      status: 'matched',
      lastSeen: now,
      match: { id: matchRef.id, self: opponent, opponent: self },
    });
    return { match };
  });
}

/** Applies one player's action. Only this code ever changes a duel. */
function play(db: Firestore, uid: string, request: MatchRequest, providedNow?: number): Promise<DuelResponse> {
  const matchRef = db.collection('duelMatches').doc(request.matchId);
  const serverRef = matchRef.collection('server').doc('data');
  return db.runTransaction(async (transaction) => {
    const now = providedNow ?? Date.now();
    const match = (await transaction.get(matchRef)).data() as SharedDuel | undefined;
    const server = (await transaction.get(serverRef)).data() as ServerData | undefined;
    const me = match?.uids?.indexOf(uid) as FighterIndex | -1 | undefined;
    if (!match || !server || me === undefined || me < 0) {
      throw new HttpsError('permission-denied', 'You are not part of this duel.');
    }
    const self = me as FighterIndex;
    const other: FighterIndex = self === 0 ? 1 : 0;
    const order = seededShuffle(QUESTIONS, server.seed);
    const questionEndsAt = server.questionEndsAt ??= [null, null];
    const question = (): DuelQuestion => {
      const number = server.asked[self];
      // Start over when the file runs out.
      const item = order[number % order.length];
      return {
        number,
        text: item.question,
        options: item.answers.options.map((option) => option.label),
        expiresAt: questionEndsAt[self] ?? 0,
      };
    };

    let state: DuelState = match.state;
    let roundEndsAt = match.roundEndsAt ?? null;
    for (const player of [0, 1] as const) {
      if (server.parryUntil[player] <= now) state = endParry(state, player);
    }
    server.lastSeen[self] = now;
    server.joined[self] = true;

    const response: DuelResponse = {};
    let lastStrike = match.lastStrike;
    let noShow = false;
    if (state.winner === null && request.action === 'ping' && now - server.lastSeen[other] > ABSENT_MS) {
      state = forfeit(state, other);
      noShow = !server.joined[other];
    }
    if (state.winner === null && roundEndsAt === null && server.joined.every(Boolean)) {
      roundEndsAt = now + DUEL_START_DELAY_MS + DUEL_ROUND_MS;
    }

    // Apply expirations before any action, including actions from the other player.
    if (state.winner === null && roundEndsAt !== null) {
      const cutoff = Math.min(now, roundEndsAt);
      for (const player of [0, 1] as const) {
        const deadline = questionEndsAt[player];
        if (deadline !== null && deadline <= cutoff) {
          state = answerQuestion(state, player, false);
          server.asked[player]++;
          questionEndsAt[player] = null;
        }
      }
    }
    let roundChanged = false;
    if (state.winner === null && roundEndsAt !== null && now >= roundEndsAt) {
      state = timeOutRound(state);
      roundChanged = true;
      roundEndsAt = state.winner === null ? now + DUEL_ROUND_MS : null;
    }
    const started = roundEndsAt !== null && now >= roundEndsAt - DUEL_ROUND_MS;
    const previousRound = state.round;
    switch (request.action) {
      case 'ping':
        break;
      case 'answer': {
        // A repeated or outdated answer is ignored.
        if (!started || roundChanged || state.winner !== null ||
            questionEndsAt[self] === null || request.number !== server.asked[self]) break;
        // Stops a script from guessing its way to full power.
        if (now - server.lastAnswer[self] < MIN_ANSWER_MS) {
          throw new HttpsError('resource-exhausted', 'Answering too fast.');
        }
        const item = order[request.number % order.length];
        const option = item.answers.options[request.option];
        if (!option) throw new HttpsError('invalid-argument', 'Unknown answer.');
        response.correct = option.correct;
        state = answerQuestion(state, self, option.correct);
        server.asked[self]++;
        server.lastAnswer[self] = now;
        questionEndsAt[self] = now + DUEL_ANSWER_FEEDBACK_MS + DUEL_QUESTION_MS;
        break;
      }
      case 'strike': {
        if (!started || roundChanged) break;
        const power = state.fighters[self].power;
        const targetParry = state.fighters[other].parry;
        const next = strike(state, self);
        if (next !== state) {
          lastStrike = { sequence: (lastStrike?.sequence ?? 0) + 1, attacker: self, power, parry: targetParry };
          state = next;
        }
        break;
      }
      case 'parry': {
        if (!started || roundChanged) break;
        const next = parry(state, self);
        if (next !== state) server.parryUntil[self] = now + DUEL_PARRY_MS;
        state = next;
        break;
      }
      case 'leave':
        state = forfeit(state, self);
        break;
    }

    if (state.round !== previousRound) roundEndsAt = now + DUEL_ROUND_MS;
    if (state.winner !== null) roundEndsAt = null;
    if (state.winner === null && roundEndsAt !== null && questionEndsAt[self] === null) {
      questionEndsAt[self] = Math.max(now, roundEndsAt - DUEL_ROUND_MS) + DUEL_QUESTION_MS;
    }

    let results = match.results;
    // Reads must all happen before the first write, so settle before saving.
    if (match.state.winner === null && state.winner !== null) {
      results = await settle(db, transaction, match.uids, state.winner, noShow, now);
    }
    if (state !== match.state || roundEndsAt !== (match.roundEndsAt ?? null)) {
      transaction.update(matchRef, {
        state,
        roundEndsAt,
        ...(lastStrike ? { lastStrike } : {}),
        ...(results ? { results } : {}),
      });
    }
    transaction.set(serverRef, server);

    return { ...response, state, question: question(), serverNow: now, ...(results ? { results } : {}) };
  });
}

/** Awards the league points, once per duel. */
async function settle(
  db: Firestore,
  transaction: Transaction,
  uids: string[],
  winner: FighterIndex,
  noShow: boolean,
  now: number,
): Promise<DuelScoreResult[]> {
  const day = new Date(now).toISOString().slice(0, 10);
  const pairRef = db.collection('duelPairs').doc(`${[...uids].sort().join('_')}_${day}`);
  const scoreRefs: DocumentReference[] = uids.map((uid) => db.collection('duelScores').doc(uid));
  const count: number = (await transaction.get(pairRef)).data()?.['count'] ?? 0;
  const scores: number[] = [];
  for (const ref of scoreRefs) {
    scores.push(clampDuelScore((await transaction.get(ref)).data()?.['score']));
  }

  const unrated = noShow ? 'no-show' : count >= DAILY_RATED_DUELS ? 'daily-limit' : undefined;
  if (!unrated) transaction.set(pairRef, { count: count + 1, createdAt: Timestamp.fromMillis(now) });
  return scores.map((before, player) => {
    if (unrated) return { before, after: before, unrated };
    const after = clampDuelScore(before + (player === winner ? DUEL_WIN_POINTS : DUEL_LOSS_POINTS));
    transaction.set(scoreRefs[player], { score: after });
    return { before, after };
  });
}

async function deleteOldData(db: Firestore, now: number): Promise<void> {
  const expired = (name: string, age: number) =>
    db.collection(name).where('createdAt', '<', Timestamp.fromMillis(now - age)).limit(CLEANUP_BATCH).get();
  const matches = await expired('duelMatches', MATCH_RETENTION_MS);
  const pairs = await expired('duelPairs', PAIR_RETENTION_MS);
  await Promise.all([
    ...matches.docs.map(async (match) => {
      await match.ref.collection('server').doc('data').delete();
      await match.ref.delete();
    }),
    ...pairs.docs.map((pair) => pair.ref.delete()),
  ]);
}
