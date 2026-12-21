const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const rooms = new Map();
const token = (n) => crypto.randomBytes(n).toString('hex').toUpperCase();
const send = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

function handle(d) {
  let { action, code, pid } = d;

  if (action === 'create') {
    if (rooms.size >= 200) throw Error('Limite de salas atingido');
    let c;
    do { c = token(3); } while (rooms.has(c));
    let id = token(16);
    rooms.set(c, {
      host: id,
      players: { [id]: String(d.name || 'Host').slice(0, 30) },
      songs: [],
      round: 0,
      match: 0,
      votes: {},
      status: 'lobby',
      winner: null,
      advancing: [],
      lastWinner: null,
      lastPair: null
    });
    return { code: c, pid: id };
  }

  let r = rooms.get(String(code).toUpperCase());
  if (!r) throw Error('Sala não encontrada');

  if (action === 'join') {
    if (r.status !== 'lobby') throw Error('Torneio já iniciado');
    if (Object.keys(r.players).length >= 30) throw Error('Sala cheia');
    let id = token(16);
    r.players[id] = String(d.name || 'Jogador').slice(0, 30);
    return { code, pid: id };
  }

  if (!r.players[pid]) throw Error('Jogador inválido');

  if (action === 'start') {
    if (pid !== r.host || r.status !== 'lobby') throw Error('Ação não permitida');
    let s = d.songs;
    if (!Array.isArray(s) || s.length !== 128 || s.some(x => typeof x !== 'string' || !x.trim() || x.length > 160) || new Set(s.map(x => x.trim().toLowerCase())).size !== 128)
      throw Error('Insira 128 músicas diferentes');
    s = s.slice();
    for (let i = s.length - 1; i > 0; i--) {
      let j = crypto.randomInt(i + 1);
      [s[i], s[j]] = [s[j], s[i]];
    }
    r.songs = s;
    r.status = 'playing';
    r.lastWinner = null;
    r.lastPair = null;
  }
  else if (action === 'vote') {
    if (r.status !== 'playing' || d.round !== r.round || d.match !== r.match) throw Error('Confronto mudou');
    if (![0, 1].includes(d.choice)) throw Error('Voto inválido');
    r.votes[pid] = d.choice;
  }
  else if (action === 'next') {
    if (pid !== r.host || r.status !== 'playing') throw Error('Ação não permitida');
    if (d.round !== r.round || d.match !== r.match) throw Error('Confronto mudou');
    let v = Object.values(r.votes);
    if (!v.length) throw Error('Aguarde pelo menos um voto');
    let a = v.filter(x => x === 0).length, b = v.length - a;
    let w = a === b ? crypto.randomInt(2) : a > b ? 0 : 1;

    // Save info about the just-finished match before advancing
    let prevPair = r.songs.slice(2 * r.match, 2 * r.match + 2);
    let winnerSong = prevPair[w];
    r.lastWinner = winnerSong;
    r.lastPair = prevPair;

    r.advancing.push(winnerSong);
    r.votes = {};
    r.match++;
    if (2 * r.match >= r.songs.length) {
      r.songs = r.advancing;
      r.advancing = [];
      r.round++;
      r.match = 0;
      if (r.songs.length === 1) {
        r.status = 'finished';
        r.winner = r.songs[0];
      }
    }
  }
  else if (action !== 'state') throw Error('Ação inválida');

  return {
    code,
    pid,
    host: pid === r.host,
    players: Object.values(r.players),
    status: r.status,
    round: r.round,
    match: r.match,
    winner: r.winner,
    voted: pid in r.votes,
    count: Object.keys(r.votes).length,
    total: Object.keys(r.players).length,
    pair: r.songs.slice(2 * r.match, 2 * r.match + 2),
    lastWinner: r.lastWinner,
    lastPair: r.lastPair
  };
}

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url.split('?')[0] === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  }
  if (req.method !== 'POST' || req.url !== '/') return send(res, 404, { error: 'Não encontrado' });
  let body = '';
  req.on('data', c => {
    body += c;
    if (body.length > 100000) req.destroy();
  });
  req.on('end', () => {
    try {
      send(res, 200, handle(JSON.parse(body)));
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  });
}).listen(process.env.PORT || 3000, '0.0.0.0');
