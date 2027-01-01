const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase/app');
const {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  setDoc,
  terminate,
} = require('firebase/firestore');

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) throw new Error('Run this test with the Firestore emulator.');

const projectId = 'demo-triviahero';
const [hostname, port] = host.split(':');
const apps = [];
const databases = [];

function client(name, uid) {
  const app = initializeApp({ projectId, apiKey: 'emulator-only' }, name);
  const database = getFirestore(app);
  connectFirestoreEmulator(database, hostname, Number(port), uid
    ? { mockUserToken: { sub: uid, user_id: uid } }
    : {});
  apps.push(app);
  databases.push(database);
  return database;
}

async function seed(path, fields) {
  const url = `http://${host}/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) throw new Error(`Could not seed ${path}: ${await response.text()}`);
}

async function denied(operation) {
  await assert.rejects(operation, (error) => error.code === 'permission-denied');
}

async function main() {
  await seed('duelMatches/match', {
    uids: { arrayValue: { values: [{ stringValue: 'alice' }, { stringValue: 'bob' }] } },
  });
  await seed('duelMatches/match/server/data', { secret: { stringValue: 'private' } });
  await seed('duelScores/alice', { score: { integerValue: '3750' } });
  await seed('duelQueue/alice', { status: { stringValue: 'waiting' } });
  await seed('duelPairs/pair', { count: { integerValue: '1' } });
  await seed('users/alice', { name: { stringValue: 'Alice' } });
  await seed('users/alice/nested/example', { value: { stringValue: 'visible' } });

  const alice = client('alice', 'alice');
  const outsider = client('outsider', 'outsider');
  const guest = client('guest');

  assert.equal((await getDoc(doc(alice, 'duelMatches/match'))).exists(), true);
  await denied(getDoc(doc(outsider, 'duelMatches/match')));
  await denied(getDoc(doc(guest, 'duelMatches/match')));
  await denied(setDoc(doc(alice, 'duelMatches/match'), { uids: ['alice'] }));
  assert.equal((await getDoc(doc(alice, 'duelScores/alice'))).exists(), true);
  await denied(getDoc(doc(outsider, 'duelScores/alice')));
  await denied(setDoc(doc(alice, 'duelScores/alice'), { score: 10000 }));

  for (const path of ['duelMatches/match/server/data', 'duelQueue/alice', 'duelPairs/pair']) {
    await denied(getDoc(doc(alice, path)));
    await denied(setDoc(doc(alice, path), { value: 'changed' }));
  }

  assert.equal((await getDoc(doc(guest, 'users/alice'))).exists(), true);
  assert.equal((await getDoc(doc(guest, 'users/alice/nested/example'))).exists(), true);
  await denied(setDoc(doc(guest, 'users/alice'), { name: 'Guest' }));
  await setDoc(doc(outsider, 'users/alice'), { name: 'Authenticated' });
  await setDoc(doc(outsider, 'users/alice/nested/example'), { value: 'Authenticated' });
  console.log('Firestore duel rules: all checks passed.');
}

main()
  .finally(async () => {
    await Promise.all(databases.map((database) => terminate(database)));
    await Promise.all(apps.map((app) => deleteApp(app)));
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
