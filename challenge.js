(function initializeChallenge() {
  const byId = id => document.getElementById(id);
  const status = byId('challenge-status');
  const form = byId('challenge-form');
  const start = byId('start-challenge');
  const match = byId('challenge-match');
  const board = byId('challenge-board');
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const tokenPattern = /^[0-9a-f]{56}(?:[0-9a-f]{8})?$/i;
  const pieces = { K:'♔', Q:'♕', R:'♖', B:'♗', N:'♘', P:'♙', k:'♚', q:'♛', r:'♜', b:'♝', n:'♞', p:'♟' };
  const names = { k:'king', q:'queen', r:'rook', b:'bishop', n:'knight', p:'pawn' };
  const locationUrl = new URL(location.href);
  const initialId = locationUrl.searchParams.get('challenge') || locationUrl.searchParams.get('match');
  const initialToken = locationUrl.searchParams.get('token');
  let current;
  let busy = false;
  let selected;
  let legal = [];

  if (initialId || initialToken) {
    locationUrl.searchParams.delete('token');
    locationUrl.searchParams.delete('match');
    if (idPattern.test(initialId)) {
      locationUrl.searchParams.set('challenge', initialId);
      locationUrl.hash = 'challenge';
    } else locationUrl.searchParams.delete('challenge');
    history.replaceState({}, '', locationUrl);
  }

  function savedMatches() {
    try {
      const saved = JSON.parse(localStorage.getItem('activeChallenges') || '[]');
      return Array.isArray(saved) ? saved.filter(row => idPattern.test(row?.challengeId) && tokenPattern.test(row?.token)) : [];
    } catch { return []; }
  }

  function remember(id, token, gamertag) {
    try {
      localStorage.setItem('challenge_token_' + id, token);
      const entries = savedMatches().filter(item => item.challengeId !== id);
      localStorage.setItem('activeChallenges', JSON.stringify([{ challengeId: id, token, gamertag }, ...entries]));
    } catch { /* A private link remains usable without local storage. */ }
  }

  async function api(path, { token, body } = {}) {
    const base = await window.portfolioApiReady || window.API_BASE;
    if (!base) throw new Error('Challenge service unavailable.');
    const response = await fetch(base + path, {
      cache: 'no-store',
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      }
    });
    if (!response.ok) throw new Error(response.status === 404 ? 'Match or private link unavailable.' : 'Could not complete the request. Try again.');
    return response.json();
  }

  function drawBoard() {
    const { game, canMove } = current;
    const squares = new Map();
    game.fen_current.split(' ')[0].split('/').forEach((row, index) => {
      let file = 0;
      for (const char of row) {
        if (pieces[char]) squares.set('abcdefgh'[file++] + (8 - index), char);
        else file += Number(char);
      }
    });
    const white = game.challenger_color === 'white';
    const files = white ? 'abcdefgh' : 'hgfedcba';
    const ranks = white ? '87654321' : '12345678';
    board.replaceChildren();
    [...ranks].forEach((rank, y) => [...files].forEach((file, x) => {
      const square = file + rank;
      const piece = squares.get(square);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chess-square';
      button.classList.toggle('dark', (x + y) % 2 === 1);
      button.classList.toggle('legal', legal.some(move => move.to === square));
      button.setAttribute('aria-pressed', String(selected === square));
      button.setAttribute('aria-label', piece ? `${square}, ${piece === piece.toUpperCase() ? 'white' : 'black'} ${names[piece.toLowerCase()]}` : square);
      button.textContent = pieces[piece] || '';
      button.disabled = !canMove;
      button.onclick = async () => {
        if (busy) return;
        busy = true;
        try {
          const candidates = legal.filter(move => move.to === square);
          if (selected && candidates.length) {
            const promotion = byId('challenge-promotion').value;
            await api('/api/games/' + game.id + '/moves', {
              token: current.token, body: { from: selected, to: square, promotion: candidates.find(move => move.promotion === promotion)?.promotion }
            });
            await loadMatch(current.id, current.token);
          } else {
            selected = square;
            const data = await api('/api/games/' + game.id + '/legal?square=' + square, { token: current.token });
            legal = data.moves;
            drawBoard();
            board.querySelectorAll('button')[y * 8 + x]?.focus();
          }
        } catch (error) { status.textContent = error.message; }
        finally { busy = false; }
      };
      board.append(button);
    }));
  }

  async function loadMatch(id, token) {
    status.textContent = 'Loading match…';
    match.hidden = true;
    try {
      const { challenge } = await api('/api/challenges/' + id, { token });
      const { game } = await api('/api/challenges/' + id + '/games/current', { token });
      const { moves } = await api('/api/games/' + game.id, { token });
      const canMove = game.status !== 'finished' && challenge.status !== 'cancelled' &&
        game.fen_current.split(' ')[1] === game.challenger_color[0];
      current = { id, token, game, canMove };
      selected = null;
      legal = [];
      remember(id, token, challenge.gamertag);
      const url = new URL(location.href);
      url.searchParams.set('challenge', id);
      url.hash = 'challenge';
      history.replaceState({}, '', url);
      status.textContent = `Game ${game.game_number} · You ${challenge.player_wins} – ${challenge.jeremy_wins} Jeremy · ${challenge.status === 'completed' ? 'Match complete' : challenge.status === 'cancelled' ? 'Match cancelled' : canMove ? 'Your turn' : 'Waiting for Jeremy'}`;
      byId('challenge-moves').replaceChildren(...moves.map(move => {
        const entry = document.createElement('li');
        entry.textContent = move.san || move.uci;
        return entry;
      }));
      match.hidden = false;
      drawBoard();
    } catch (error) { status.textContent = error.message; }
  }

  start.onclick = () => {
    form.hidden = !form.hidden;
    start.setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) byId('challenge-gamertag').focus();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      const data = await api('/api/challenges', { body: {
        gamertag: byId('challenge-gamertag').value, email: byId('challenge-email').value,
        visitor_id: getOrCreateVisitorId()
      } });
      form.reset();
      form.hidden = true;
      start.setAttribute('aria-expanded', 'false');
      await loadMatch(data.challenge.id, data.token);
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; submit.disabled = false; }
  };
  byId('challenge-copy').onclick = async () => {
    if (!current) return;
    const url = new URL('/', location.origin);
    url.searchParams.set('challenge', current.id);
    url.searchParams.set('token', current.token);
    try {
      await navigator.clipboard.writeText(url);
      byId('challenge-copy').textContent = 'Private link copied';
    } catch { status.textContent = 'Clipboard access is unavailable in this browser.'; }
  };

  const dialog = byId('challenge-dialog');
  function showDialog(title, text) {
    byId('challenge-dialog-title').textContent = title;
    byId('challenge-dialog-content').textContent = text;
    dialog.showModal();
  }
  byId('view-rules').onclick = () => showDialog('Rules', 'Standard chess rules. The first player to win two games wins the match. Colors alternate between games. Draws do not count as wins.');
  byId('view-leaderboard').onclick = async () => {
    showDialog('Leaderboard', 'Loading…');
    try {
      const { leaderboard } = await api('/api/leaderboard');
      byId('challenge-dialog-content').textContent = leaderboard.length ? '' : 'No games recorded.';
      const list = document.createElement('ol');
      for (const entry of leaderboard) {
        const row = document.createElement('li');
        row.textContent = `${entry.gamertag} · ${entry.wins} wins, ${entry.losses} losses, ${entry.draws} draws`;
        list.append(row);
      }
      byId('challenge-dialog-content').append(list);
    } catch (error) { byId('challenge-dialog-content').textContent = error.message; }
  };
  for (const item of savedMatches().slice(0, 4)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.textContent = 'Continue ' + item.gamertag;
    button.onclick = () => {
      void trackPortfolioEvent('click', { kind: 'button', element: 'Continue Match', section: 'challenge' });
      void loadMatch(item.challengeId, item.token);
    };
    byId('challenge-continue').append(button);
  }
  if (idPattern.test(initialId)) {
    let stored;
    try { stored = localStorage.getItem('challenge_token_' + initialId); } catch {}
    const token = tokenPattern.test(initialToken) ? initialToken : stored;
    if (tokenPattern.test(token)) void loadMatch(initialId, token);
    else status.textContent = 'Open the private match link to continue.';
  }
})();
