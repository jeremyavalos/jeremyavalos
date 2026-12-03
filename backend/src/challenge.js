const crypto = require('node:crypto');
const { Chess } = require('chess.js');
const { getTurnState } = require('./turn');
const rateLimit = require('express-rate-limit');
const { Router } = require('express');
const csurf = require('csurf');
const db = require('./db');

const validId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
function hashToken(token) {
  const secret = process.env.PLAYER_TOKEN_SECRET || 'dev_secret';
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

function generateToken() {
  return crypto.randomBytes(28).toString('hex');
}

function generateResumeToken(challenge) {
  const secret = process.env.PLAYER_TOKEN_SECRET || 'dev_secret';
  return crypto.createHmac('sha256', secret)
    .update(`resume:${challenge.id}:${challenge.player_token_hash}`)
    .digest('hex');
}

function isValidPlayerToken(challenge, token) {
  if (!challenge || typeof token !== 'string' || token.length > 128) return false;
  const suppliedHash = hashToken(token);
  const stored = Buffer.from(challenge.player_token_hash || '', 'hex');
  if (stored.length === 32 && crypto.timingSafeEqual(Buffer.from(suppliedHash, 'hex'), stored)) return true;
  const expectedResume = Buffer.from(generateResumeToken(challenge));
  const suppliedResume = Buffer.from(String(token));
  return expectedResume.length === suppliedResume.length && crypto.timingSafeEqual(expectedResume, suppliedResume);
}


function registerChallenge(server, { parseVisitorId, getClientIpDetails, isAdminAuthenticated, runMiddleware, escapeHtml, adminAssetVersion }) {
  const app = Router();
  server.use(app);
  const matchRoutes = ['/api/challenges', '/api/games', '/api/admin/challenges', '/admin/open'];
  app.use(matchRoutes, (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(['/api/challenges', '/api/games'], (_req, res, next) => {
    if (process.env.NODE_ENV === 'production' && !process.env.PLAYER_TOKEN_SECRET) {
      return res.status(503).json({ error: 'challenge service unavailable' });
    }
    next();
  });
  app.param('id', (_req, res, next, id) => {
    if (!validId(id)) return res.status(404).json({ error: 'not found' });
    next();
  });

  // Create challenge
  app.post('/api/challenges', rateLimit({ windowMs: 15 * 60000, max: 12, keyGenerator: req => getClientIpDetails(req).ip || req.socket.remoteAddress }), async (req, res) => {
    try {
      const gamertag = typeof req.body?.gamertag === 'string' ? req.body.gamertag.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const visitorId = parseVisitorId(req.body?.visitor_id);
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ error: 'invalid email' });
      if (!gamertag || gamertag.length > 60) return res.status(400).json({ error: 'gamertag required' });
      if (visitorId === false) return res.status(400).json({ error: 'invalid visitor id' });
      const gameType = 'chess';

      const token = generateToken();
      const tokenHash = hashToken(token);
      const createdIp = getClientIpDetails(req).ip;

      // create challenge row
      // transactional creation: challenge + first game (if chess)
      const result = await db.transaction(async (client) => {
        const r = await client.query(`INSERT INTO challenges (gamertag, player_token_hash, game_type, email, created_ip, visitor_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [gamertag, tokenHash, gameType, email || null, createdIp, visitorId]);
        const challenge = r.rows[0];
        let gameRow = null;
        if (gameType === 'chess') {
          const chess = new Chess();
          const fen = chess.fen();
          // determine challenger color for game 1 randomly
          const challengerColor = Math.random() < 0.5 ? 'white' : 'black';
          const g = await client.query(`INSERT INTO games (challenge_id, game_number, fen_start, fen_current, challenger_color) VALUES ($1, $2, $3, $4, $5) RETURNING *`, [challenge.id, 1, fen, fen, challengerColor]);
          gameRow = g.rows[0];
          await client.query(`UPDATE challenges SET current_game_id = $1 WHERE id = $2`, [gameRow.id, challenge.id]);
        }
        return { challenge: challenge, game: gameRow };
      });

      const challenge = result.challenge;
      res.json({
        challenge: { id: challenge.id, gamertag: challenge.gamertag, game_type: challenge.game_type },
        token,
        match_url: `${process.env.PUBLIC_URL || process.env.CORS_ORIGIN || 'https://www.jeremyavalos.xyz'}/?challenge=${challenge.id}&token=${token}`
      });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  // helper to get challenge and verify token
  async function getChallengeAndVerify(id, token) {
    const ch = await db.query('SELECT * FROM challenges WHERE id = $1', [id]);
    if (!ch.rows.length) return null;
    const challenge = ch.rows[0];
    if (!token) return { challenge, authorized: false };
    return { challenge, authorized: isValidPlayerToken(challenge, token) };
  }

  // Get challenge
  app.get('/api/challenges/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const token = req.get('Authorization')?.split(' ')[1];
      const { challenge, authorized } = await getChallengeAndVerify(id, token) || {};
      if (!challenge || (!authorized && !isAdminAuthenticated(req))) return res.status(404).json({ error: 'not found' });
      res.json({ challenge: { id: challenge.id, gamertag: challenge.gamertag, game_type: challenge.game_type, status: challenge.status, player_wins: challenge.player_wins, jeremy_wins: challenge.jeremy_wins, draws: challenge.draws }, authorized });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Get current game for challenge
  app.get('/api/challenges/:id/games/current', async (req, res) => {
    try {
      const { id } = req.params;
      const { challenge, authorized } = await getChallengeAndVerify(id, req.get('Authorization')?.split(' ')[1]) || {};
      if (!challenge || (!authorized && !isAdminAuthenticated(req))) return res.sendStatus(404);
      const currentGameId = challenge.current_game_id;
      if (!currentGameId) return res.status(404).json({ error: 'no game' });
      const g = await db.query('SELECT * FROM games WHERE id = $1', [currentGameId]);
      if (!g.rows.length) return res.status(404).json({ error: 'game not found' });
      res.json({ game: g.rows[0] });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Play a move: server validates with chess.js
  app.post('/api/games/:id/moves', async (req, res) => {
    try {
      const gameId = req.params.id;
      const token = req.get('Authorization')?.split(' ')[1];
      const { from, to, promotion } = req.body || {};
      if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) || (promotion && !/^[qrbn]$/.test(promotion))) return res.status(400).json({ error: 'from and to required' });

      // load game and challenge
      const gq = await db.query('SELECT * FROM games WHERE id = $1', [gameId]);
      if (!gq.rows.length) return res.status(404).json({ error: 'game not found' });
      const game = gq.rows[0];
      const chq = await db.query('SELECT * FROM challenges WHERE id = $1', [game.challenge_id]);
      const challenge = chq.rows[0];

      if (game.status === 'finished') return res.status(409).json({ error: 'game already completed' });

      // determine actor: challenger (with token) or admin (Jeremy)
      const isChallenger = isValidPlayerToken(challenge, token);
      const isAdmin = isAdminAuthenticated(req);
      if (!isChallenger && !isAdmin) return res.status(401).json({ error: 'unauthorized' });

      // If this request is coming from an admin session, require CSRF token
      if (isAdmin) {
        try {
          await runMiddleware(req, res, csurf());
        } catch (e) {
          console.error('admin csrf validation failed', e);
          return res.status(403).json({ error: 'forbidden' });
        }
      }

      // server-side chess validation
      const chess = new Chess(game.fen_start || game.fen_current);
      const prior = await db.query('SELECT from_sq, to_sq, san FROM moves WHERE game_id=$1 ORDER BY move_number', [gameId]);
      try {
        for (const item of prior.rows) {
          const promotion = item.san?.match(/=([QRBN])/)?.[1].toLowerCase();
          chess.move({ from: item.from_sq, to: item.to_sq, promotion });
        }
      } catch {
        chess.load(game.fen_current);
      }
      // Historical positions are the source of truth if an older record has incomplete history.
      if (chess.fen() !== game.fen_current) chess.load(game.fen_current);
      const turn = getTurnState(game.fen_current, game.challenger_color);
      const actorCanMove = isChallenger ? turn.isChallengerTurn : (isAdmin && turn.isJeremyTurn);
      if (!actorCanMove) return res.status(403).json({ error: 'not your turn' });

      const moveObj = { from, to };
      if (promotion) moveObj.promotion = promotion;
      let result;
      try { result = chess.move(moveObj); } catch { return res.status(400).json({ error: 'illegal move' }); }

      const fenAfter = chess.fen();

      // transactional persistence: insert move, update game, possibly update challenge and create next game
      const response = await db.transaction(async (client) => {
        const locked = await client.query('SELECT current_game_id, status FROM challenges WHERE id=$1 FOR UPDATE', [challenge.id]);
        const current = await client.query('SELECT fen_current, status FROM games WHERE id=$1 FOR UPDATE', [gameId]);
        if (locked.rows[0]?.current_game_id !== gameId || ['completed', 'cancelled'].includes(locked.rows[0].status) ||
            current.rows[0]?.fen_current !== game.fen_current || current.rows[0].status === 'finished') return null;
        const mvCountRes = await client.query('SELECT COUNT(*) FROM moves WHERE game_id = $1', [gameId]);
        const moveNumber = Number(mvCountRes.rows[0].count) + 1;
        await client.query(
          `INSERT INTO moves (game_id, move_number, uci, san, from_sq, to_sq, piece, fen_after, player_side) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [gameId, moveNumber, result.from + result.to + (result.promotion || ''), result.san, result.from, result.to, result.piece, fenAfter, result.color === 'w' ? 'white' : 'black']
        );

        // determine game terminal state
        let gameStatus = 'ongoing';
        let gameResult = null;
        let challengerTurnAfterMove = true;
        if (chess.isCheckmate()) {
          gameStatus = 'finished';
          gameResult = chess.turn() === 'w' ? 'black' : 'white';
        } else if (chess.isStalemate() || chess.isDraw() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
          gameStatus = 'finished';
          gameResult = 'draw';
        }

        await client.query('UPDATE games SET fen_current = $1, status = $2, result = $3, ended_at = CASE WHEN $2 = $4 THEN now() ELSE ended_at END WHERE id = $5', [fenAfter, gameStatus, gameResult, 'finished', gameId]);

        // if game finished, update challenge
        if (gameStatus === 'finished') {
          if (gameResult === 'draw') {
            await client.query('UPDATE challenges SET draws = draws + 1, updated_at = now() WHERE id = $1', [challenge.id]);
          } else {
            // determine who won: compare gameResult with challenger_side
            const challengerWon = (gameResult === turn.challengerColor);
            if (challengerWon) {
              await client.query('UPDATE challenges SET player_wins = player_wins + 1, updated_at = now() WHERE id = $1', [challenge.id]);
            } else {
              await client.query('UPDATE challenges SET jeremy_wins = jeremy_wins + 1, updated_at = now() WHERE id = $1', [challenge.id]);
            }

          }
          const c2 = await client.query('SELECT player_wins, jeremy_wins FROM challenges WHERE id = $1 FOR UPDATE', [challenge.id]);
          const counts = c2.rows[0];
          if (counts.player_wins >= 2 || counts.jeremy_wins >= 2) {
            challengerTurnAfterMove = false;
            const winner = counts.player_wins >= 2 ? 'player' : 'jeremy';
            await client.query('UPDATE challenges SET status = $1, winner = $2, updated_at = now() WHERE id = $3', ['completed', winner, challenge.id]);
          } else {
            const nextNumber = game.game_number + 1;
            const nextChallengerColor = turn.challengerColor === 'white' ? 'black' : 'white';
            challengerTurnAfterMove = nextChallengerColor === 'white';
            const fen = new Chess().fen();
            const newG = await client.query('INSERT INTO games (challenge_id, game_number, fen_start, fen_current, challenger_color) VALUES ($1,$2,$3,$4,$5) RETURNING *', [challenge.id, nextNumber, fen, fen, nextChallengerColor]);
            await client.query('UPDATE challenges SET current_game_id = $1, updated_at = now() WHERE id = $2', [newG.rows[0].id, challenge.id]);
          }
        }

        return { move: result, fen: fenAfter, gameStatus, gameResult, challengerTurnAfterMove };
      });

      if (!response) return res.status(409).json({ error: 'match changed, reload before moving' });
      const { challengerTurnAfterMove, ...moveResponse } = response;
      res.json(Object.assign({ ok: true }, moveResponse));
      // Send non-blocking notifications
      (async () => {
        try {
          const fromChallenger = isChallenger;
          const challengerEmail = challenge.email;
          const fromEmail = process.env.CHALLENGE_FROM_EMAIL;
          const resendKey = process.env.RESEND_API_KEY;
          const jeremyEmail = process.env.JEREMY_NOTIFICATION_EMAIL;
          console.info(`EMAIL: challenge email present: ${Boolean(challengerEmail)}`);
          console.info(`EMAIL: RESEND_API_KEY configured: ${Boolean(resendKey)}`);
          console.info(`EMAIL: CHALLENGE_FROM_EMAIL configured: ${Boolean(fromEmail)}`);
          console.info(`EMAIL: JEREMY_NOTIFICATION_EMAIL configured: ${Boolean(jeremyEmail)}`);

          // Helper
          async function sendMail(to, subject, html, requestedLabel) {
            console.info(`EMAIL: ${requestedLabel} notification requested`);
            if (!resendKey || !fromEmail || !to) {
              console.warn('EMAIL: skipped — required recipient or configuration missing');
              return { accepted: false, skipped: true };
            }
            try {
              const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${resendKey}`
                },
                body: JSON.stringify({ from: fromEmail, to: [to], subject, html })
              });
              let result = null;
              try { result = await response.json(); } catch (e) { /* response body is optional */ }
              if (!response.ok) {
                console.error(`EMAIL: Resend rejected request status=${response.status}`);
                return { accepted: false, status: response.status };
              }
              console.info(`EMAIL: Resend accepted message id=${result?.id || 'not-returned'}`);
              return { accepted: true, id: result?.id || null };
            } catch (e) {
              console.error(`EMAIL: send failed ${e?.code || e?.name || 'request-error'}`);
              return { accepted: false };
            }
          }

          if (fromChallenger) {
            // Notify Jeremy of a new move
            if (jeremyEmail) {
              const subject = `${challenge.gamertag} made a move`;
              const html = `<p>${escapeHtml(challenge.gamertag)} made a move.<br/>Chess · Game ${game.game_number} · Best of 3<br/>It's your turn.</p><p><a href="${process.env.BACKEND_PUBLIC_URL || 'https://jeremyavalos-production.up.railway.app'}/admin/open/${challenge.id}">Open Match</a></p>`;
              await sendMail(jeremyEmail, subject, html, 'Jeremy');
            } else {
              console.warn('EMAIL: skipped — JEREMY_NOTIFICATION_EMAIL not configured');
            }
          } else {
            // Admin moved (Jeremy) — notify challenger if email provided
            if (challengerEmail && challengerTurnAfterMove) {
              const resumeToken = generateResumeToken(challenge);
              const matchUrl = `${process.env.PUBLIC_URL || process.env.CORS_ORIGIN || 'https://www.jeremyavalos.xyz'}/?challenge=${encodeURIComponent(challenge.id)}&token=${encodeURIComponent(resumeToken)}`;
              const subject = `Jeremy moved against ${challenge.gamertag} — your turn`;
              const html = `<p>Jeremy responded to ${escapeHtml(challenge.gamertag)}.<br/>Chess · Game ${game.game_number} · Best of 3<br/>It's your turn.</p><p><a href="${matchUrl}">Continue Match</a></p>`;
              await sendMail(challengerEmail, subject, html, 'challenger');
            } else if (!challengerEmail) {
              console.info('EMAIL: skipped — challenger has no email');
            } else {
              console.info('EMAIL: skipped — challenger does not move next');
            }
          }
        } catch (e) {
          console.error('Notification error', e);
        }
      })();
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Return legal moves for a given square (requires authorization: player token or admin)
  app.get('/api/games/:id/legal', async (req, res) => {
    try {
      const gameId = req.params.id;
      const square = req.query.square;
      if (!/^[a-h][1-8]$/.test(square)) return res.status(400).json({ error: 'square required' });

      const token = req.get('Authorization')?.split(' ')[1];

      const gq = await db.query('SELECT * FROM games WHERE id = $1', [gameId]);
      if (!gq.rows.length) return res.status(404).json({ error: 'game not found' });
      const game = gq.rows[0];
      const chq = await db.query('SELECT * FROM challenges WHERE id = $1', [game.challenge_id]);
      const challenge = chq.rows[0];

      const isChallenger = isValidPlayerToken(challenge, token);
      const isAdmin = isAdminAuthenticated(req);
      if (!isChallenger && !isAdmin) return res.status(401).json({ error: 'unauthorized' });

      const turn = getTurnState(game.fen_current, game.challenger_color);
      const actorCanMove = isChallenger ? turn.isChallengerTurn : turn.isJeremyTurn;
      if (!actorCanMove) return res.status(403).json({ error: 'not your turn' });

      const chess = new Chess(game.fen_current);
      const moves = chess.moves({ square, verbose: true }) || [];
      // return concise moves
      const out = moves.map(m => ({ to: m.to, from: m.from, san: m.san, flags: m.flags, promotion: m.promotion || null }));
      res.json({ moves: out });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Leaderboard: public summary
  app.get('/api/leaderboard', async (req, res) => {
    try {
      const q = await db.query(`SELECT gamertag, SUM(player_wins) as wins, SUM(jeremy_wins) as losses, SUM(draws) as draws FROM challenges WHERE game_type='chess' GROUP BY gamertag ORDER BY SUM(player_wins) DESC LIMIT 50`);
      res.json({ leaderboard: q.rows.map(r => ({ gamertag: r.gamertag, wins: Number(r.wins), losses: Number(r.losses), draws: Number(r.draws) })) });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  app.get('/api/stats', async (req, res) => {
    try {
      const totalChallenges = await db.query("SELECT COUNT(*) FROM challenges WHERE game_type='chess'");
      const gamesCompleted = await db.query("SELECT COUNT(*) FROM games WHERE status='finished'");
      const jeremyWins = await db.query("SELECT COALESCE(SUM(jeremy_wins),0) AS v FROM challenges");
      const playerWins = await db.query("SELECT COALESCE(SUM(player_wins),0) AS v FROM challenges");
      const draws = await db.query("SELECT COALESCE(SUM(draws),0) AS v FROM challenges");
      const recent = await db.query("SELECT winner, updated_at FROM challenges WHERE status='completed' AND winner IS NOT NULL ORDER BY updated_at DESC LIMIT 50");
      let streak = { who: null, count: 0 };
      for (const r of recent.rows) {
        if (!streak.who) { streak.who = r.winner; streak.count = 1; }
        else if (r.winner === streak.who) streak.count += 1; else break;
      }
      res.json({ total_challenges: Number(totalChallenges.rows[0].count), games_completed: Number(gamesCompleted.rows[0].count), jeremy_wins: Number(jeremyWins.rows[0].v), challenger_wins: Number(playerWins.rows[0].v), draws: Number(draws.rows[0].v), current_streak: streak });
    } catch (e) {
      console.error('public stats error', e);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Get game details and move history
  app.get('/api/games/:id', async (req, res) => {
    try {
      const id = req.params.id;
      const g = await db.query('SELECT * FROM games WHERE id = $1', [id]);
      if (!g.rows.length) return res.status(404).json({ error: 'game not found' });
      const game = g.rows[0];
      const { authorized } = await getChallengeAndVerify(g.rows[0].challenge_id, req.get('Authorization')?.split(' ')[1]) || {};
      if (!authorized && !isAdminAuthenticated(req)) return res.sendStatus(404);
      const mv = await db.query('SELECT move_number, uci, san, from_sq, to_sq, piece, fen_after, player_side, created_at FROM moves WHERE game_id = $1 ORDER BY move_number', [id]);
      res.json({ game, moves: mv.rows });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Admin challenge list. No private challenger tokens are selected or returned.
  app.get('/api/admin/challenges', async (req, res) => {
    try {
      if (!isAdminAuthenticated(req)) return res.status(403).json({ error: 'forbidden' });
      const q = await db.query(`SELECT c.id, c.gamertag, c.status, c.player_wins, c.jeremy_wins, c.draws, c.winner, c.created_at, c.updated_at, c.game_type,
        (c.email IS NOT NULL AND btrim(c.email) <> '') AS email_enabled,
        g.id AS game_id, g.game_number, g.fen_current, g.challenger_color, g.status AS game_status,
        COALESCE((SELECT MAX(m.created_at) FROM moves m WHERE m.game_id = g.id), g.created_at, c.updated_at) AS last_move_at
        FROM challenges c LEFT JOIN games g ON g.id = c.current_game_id ORDER BY c.updated_at DESC LIMIT 200`);
      const out = q.rows.map(c => {
        const turn = c.game_id ? getTurnState(c.fen_current, c.challenger_color) : null;
        return { id: c.id, gamertag: c.gamertag, game_type: c.game_type, status: c.status, email_enabled: Boolean(c.email_enabled), player_wins: c.player_wins, jeremy_wins: c.jeremy_wins, draws: c.draws, winner: c.winner, created_at: c.created_at, updated_at: c.updated_at, last_move_at: c.last_move_at, admin_turn: c.status !== 'completed' && Boolean(turn?.isJeremyTurn), challenger_turn: c.status !== 'completed' && Boolean(turn?.isChallengerTurn), current_game: c.game_id ? { id: c.game_id, game_number: c.game_number, challenger_color: turn.challengerColor, jeremy_color: turn.jeremyColor, side_to_move: turn.sideToMove, status: c.game_status } : null };
      });
      res.json({ challenges: out });
    } catch (err) {
      console.error('Challenge request failed', err.code || err.name);
      res.status(500).json({ error: 'server error' });
    }
  });

  app.get('/api/admin/challenges/:id/match', async (req, res) => {
    try {
      if (!isAdminAuthenticated(req)) return res.status(403).json({ error: 'forbidden' });
      const ch = await db.query(`SELECT id, gamertag, status, player_wins, jeremy_wins, draws, winner, current_game_id,
        (email IS NOT NULL AND btrim(email) <> '') AS email_enabled
        FROM challenges WHERE id = $1`, [req.params.id]);
      if (!ch.rows.length) return res.status(404).json({ error: 'challenge not found' });
      const challenge = ch.rows[0];
      if (!challenge.current_game_id) return res.status(404).json({ error: 'no active game' });
      const g = await db.query(`SELECT id, game_number, fen_current, challenger_color, status, result, created_at, ended_at
        FROM games WHERE id = $1`, [challenge.current_game_id]);
      if (!g.rows.length) return res.status(404).json({ error: 'game not found' });
      const game = g.rows[0];
      const moves = await db.query(`SELECT move_number, uci, san, from_sq, to_sq, player_side, created_at
        FROM moves WHERE game_id = $1 ORDER BY move_number`, [game.id]);
      const turn = getTurnState(game.fen_current, game.challenger_color);
      res.json({ challenge: { id: challenge.id, gamertag: challenge.gamertag, status: challenge.status, email_enabled: Boolean(challenge.email_enabled), player_wins: challenge.player_wins, jeremy_wins: challenge.jeremy_wins, draws: challenge.draws, winner: challenge.winner }, game: { ...game, challenger_color: turn.challengerColor, jeremy_color: turn.jeremyColor, side_to_move: turn.sideToMove, admin_turn: challenge.status !== 'completed' && turn.isJeremyTurn, challenger_turn: challenge.status !== 'completed' && turn.isChallengerTurn }, moves: moves.rows });
    } catch (err) {
      console.error('admin match error', err);
      res.status(500).json({ error: 'server error' });
    }
  });

  app.get('/admin/open/:id', async (req, res) => {
    if (!isAdminAuthenticated(req)) return res.status(403).send('forbidden');
    const id = req.params.id;
    if (!validId(id)) return res.status(400).send('invalid challenge');
    // redirect admin to public frontend with challenge id (no token) — admin cookie authenticates moves
    // Serve a minimal admin match UI that allows Jeremy to view and play the match without exposing secrets.
    // initialize csurf and expose token to admin UI
    try {
      await runMiddleware(req, res, csurf());
    } catch (e) {}
    const csrfToken = req.csrfToken ? req.csrfToken() : '';
    return res.send(`
      <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="${csrfToken}"><meta name="challenge-id" content="${id}"><title>Admin Match</title><link rel="stylesheet" href="/admin/assets/admin.css?v=${adminAssetVersion}"><script src="/admin/assets/match.js?v=${adminAssetVersion}" defer></script></head>
      <body><div class="shell match-shell"><header><div><div class="eyebrow">PRIVATE / MATCH CONTROL</div><h1>ADMIN MATCH</h1></div><a class="button" href="/admin">← DASHBOARD</a></header><main><section><div id="match-meta" class="state">Loading match…</div><div id="match-error" class="error" hidden></div><div class="match-layout"><div><div id="board" class="board"></div><p id="move-status" class="state">Select a piece to move.</p></div><div><h2>MOVE HISTORY</h2><ol id="history" class="history"></ol></div></div></section></main></div></body></html>
    `);
  });

}

module.exports = { registerChallenge };
