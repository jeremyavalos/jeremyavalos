'use strict';

const assert = require('node:assert/strict');
const { createHmac, randomBytes } = require('node:crypto');
const { Chess } = require('chess.js');

assert(process.env.TEST_DATABASE_URL, 'Disposable PostgreSQL required');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.ADMIN_USERNAME = 'challenge-test';
process.env.ADMIN_PASSWORD_HASH = 'local-only';
process.env.PLAYER_TOKEN_SECRET = randomBytes(32).toString('hex');
delete process.env.RESEND_API_KEY;
const db = require('../src/db');
const app = require('../src/index');

(async () => {
  const token = randomBytes(28).toString('hex');
  const hash = createHmac('sha256', process.env.PLAYER_TOKEN_SECRET).update(token).digest('hex');
  const [historical] = (await db.query("INSERT INTO challenges (gamertag, player_token_hash) VALUES ('Historical test match', $1) RETURNING id", [hash])).rows;
  const resumeToken = createHmac('sha256', process.env.PLAYER_TOKEN_SECRET)
    .update(`resume:${historical.id}:${hash}`).digest('hex');
  const chess = new Chess();
  const start = chess.fen();
  chess.move('e4');
  const [game] = (await db.query(`INSERT INTO games (challenge_id, game_number, fen_start, fen_current, challenger_color)
    VALUES ($1, 1, $2, $3, 'white') RETURNING id`, [historical.id, start, chess.fen()])).rows;
  await db.query('UPDATE challenges SET current_game_id=$1 WHERE id=$2', [game.id, historical.id]);
  await db.query(`INSERT INTO moves (game_id, move_number, uci, san, from_sq, to_sq, fen_after, player_side)
    VALUES ($1, 1, 'e2e4', 'e4', 'e2', 'e4', $2, 'white')`, [game.id, chess.fen()]);
  const migration = require('node:fs').readFileSync(require('node:path').join(__dirname, '../migrations/20261203_add_interaction_analytics.sql'), 'utf8');
  await db.query(migration);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (path, headers) => fetch(base + path, { headers });
  const post = (path, body, headers) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  });
  const player = { Authorization: 'Bearer ' + token };
  const historyPath = '/api/games/' + game.id;
  const ids = [historical.id];
  try {
    assert.equal((await get('/api/challenges/' + historical.id)).status, 404);
    assert.equal((await get(historyPath)).status, 404);
    const restored = await (await get('/api/challenges/' + historical.id, { Authorization: 'Bearer ' + resumeToken })).json();
    assert.equal(restored.authorized, true);
    assert.equal(restored.challenge.gamertag, 'Historical test match');
    const current = await (await get('/api/challenges/' + historical.id + '/games/current', player)).json();
    assert.equal(current.game.fen_current, chess.fen());
    assert.deepEqual((await (await get(historyPath, player)).json()).moves.map(move => move.san), ['e4']);
    assert.equal((await post(historyPath + '/moves', { from: 'e7', to: 'e5' }, player)).status, 403);

    const login = await post('/admin/login', { username: 'challenge-test', password: 'local-only' });
    assert.equal(login.status, 200);
    const admin = { Cookie: login.headers.get('set-cookie').split(';')[0] };
    const dashboard = await (await get('/admin', admin)).text();
    admin['X-CSRF-Token'] = dashboard.match(/name="csrf-token" content="([^"]+)"/)[1];
    assert.equal((await get('/api/admin/challenges')).status, 403);
    assert((await (await get('/api/admin/challenges', admin)).json()).challenges.some(entry => entry.id === historical.id));
    assert.match(await (await get('/admin/open/' + historical.id, admin)).text(), /ADMIN MATCH/);
    assert.equal((await post(historyPath + '/moves', { from: 'e7', to: 'e5' }, { Cookie: admin.Cookie })).status, 403);
    assert.equal((await post(historyPath + '/moves', { from: 'e7', to: 'e4' }, admin)).status, 400);
    const simultaneous = await Promise.all([
      post(historyPath + '/moves', { from: 'e7', to: 'e5' }, admin),
      post(historyPath + '/moves', { from: 'e7', to: 'e5' }, admin)
    ]);
    assert.equal(simultaneous.filter(response => response.ok).length, 1);
    assert.deepEqual((await (await get(historyPath, player)).json()).moves.map(move => move.san), ['e4', 'e5']);
    assert.equal((await post(historyPath + '/moves', { from: 'g1', to: 'f3' }, player)).status, 200);

    const created = await post('/api/challenges', { gamertag: 'New test match' });
    assert.equal(created.status, 200);
    const { challenge, token: newToken } = await created.json();
    ids.push(challenge.id);
    assert.match(newToken, /^[0-9a-f]{56}$/);
    assert.equal((await get('/api/challenges/' + challenge.id + '/games/current', { Authorization: 'Bearer ' + newToken })).status, 200);
    console.log('Challenge Me verified: additive migration preserves historical token, board and moves, admin CSRF, turn handling, concurrent move protection and new matches.');
  } finally {
    await db.query('DELETE FROM challenges WHERE id = ANY($1::uuid[])', [ids]);
    await new Promise(resolve => server.close(resolve));
    await db.pool.end();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
