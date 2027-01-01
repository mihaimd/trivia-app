import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { DUEL_REGION, DuelRequest } from '../../src/app/duel/duel.model';
import { handleDuel } from './duel';

initializeApp();

export const duel = onCall({ region: DUEL_REGION, maxInstances: 10 }, (request) => {
  const auth = request.auth;
  if (!auth || auth.token.firebase.sign_in_provider === 'anonymous') {
    throw new HttpsError('unauthenticated', 'Sign in to play duels.');
  }
  return handleDuel(getFirestore(), { uid: auth.uid, name: auth.token['name'] }, request.data as DuelRequest);
});
