// server.js — Express + WebSocket signaling server for CubiZenn on Render
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Allow mobile browsers (iOS Safari / Android Chrome) to access front camera & microphone
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
  res.setHeader('Feature-Policy', "camera 'self'; microphone 'self'");
  next();
});

// Serve static files from Cubefiles, public, and the root directory
const foldersToServe = [
  path.join(__dirname, 'Cubefiles'),
  path.join(__dirname, 'public'),
  __dirname
];
for (const dir of foldersToServe) {
  if (fs.existsSync(dir)) {
    app.use(express.static(dir));
  }
}

// Find the main HTML file inside Cubefiles/, public/, or root
function resolveEntryHtml() {
  const candidates = [
    path.join(__dirname, 'Cubefiles', 'CubePulse.html'),
    path.join(__dirname, 'Cubefiles', 'index.html'),
    path.join(__dirname, 'Cubefiles', 'CubiZenn.html'),
    path.join(__dirname, 'public', 'CubePulse.html'),
    path.join(__dirname, 'public', 'index.html'),
    path.join(__dirname, 'CubePulse.html'),
    path.join(__dirname, 'index.html')
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) return filePath;
  }

  // Fallback: pick the first .html file inside Cubefiles/ if named something else
  const cubeDir = path.join(__dirname, 'Cubefiles');
  if (fs.existsSync(cubeDir)) {
    const htmlFile = fs.readdirSync(cubeDir).find(f => f.toLowerCase().endsWith('.html'));
    if (htmlFile) return path.join(cubeDir, htmlFile);
  }

  return null;
}

// Use app.use fallback so it works on both Express v4 and Express v5 without wildcard PathError
app.use((req, res) => {
  try {
    const htmlPath = resolveEntryHtml();
    if (htmlPath) {
      const html = fs.readFileSync(htmlPath, 'utf8');
      res.status(200).type('html').send(html);
    } else {
      const filesInRoot = fs.readdirSync(__dirname).join(', ');
      const cubeDir = path.join(__dirname, 'Cubefiles');
      const filesInCube = fs.existsSync(cubeDir) ? fs.readdirSync(cubeDir).join(', ') : 'none';
      res.status(404).send(
        `HTML file not found.\nRepo root files: [${filesInRoot}]\nCubefiles folder: [${filesInCube}]`
      );
    }
  } catch (err) {
    console.error('Route error:', err);
    res.status(500).send(`Server error: ${err.message}`);
  }
});

// Relay room messages & WebRTC signaling between 1v1 opponents
const rooms = new Map();
const roomStats = new Map();

function computeRoomStats(times) {
  if (!times || !times.length) {
    return { count: 0, best: null, worst: null, avg: null, ao5: null };
  }
  const best = Math.min(...times);
  const worst = Math.max(...times);
  const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
  let ao5 = null;
  if (times.length >= 5) {
    const last5 = [...times.slice(-5)].sort((a, b) => a - b);
    const mid3 = last5.slice(1, 4);
    ao5 = Math.round(mid3.reduce((a, b) => a + b, 0) / 3);
  }
  return { count: times.length, best, worst, avg, ao5 };
}

wss.on('connection', (ws) => {
  let joinedRoom = null;

  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const roomRaw = data.room || data.roomCode;
    if (roomRaw) {
      const code = String(roomRaw).toUpperCase();
      if (joinedRoom !== code) {
        if (joinedRoom && rooms.has(joinedRoom)) {
          rooms.get(joinedRoom).delete(ws);
        }
        joinedRoom = code;
        if (!rooms.has(code)) rooms.set(code, new Set());
        rooms.get(code).add(ws);
      }

      if (!roomStats.has(code)) {
        roomStats.set(code, { players: {}, rounds: [] });
      }
      const state = roomStats.get(code);

      if (data.type === 'reset') {
        state.rounds = [];
        for (const key of Object.keys(state.players)) {
          state.players[key].times = [];
          state.players[key].sets = 0;
        }
      } else if (data.type === 'solve' && typeof data.timeMs === 'number' && data.timeMs > 0) {
        const player = String(data.player || 'Player');
        if (!state.players[player]) {
          state.players[player] = { times: [], sets: 0 };
        }
        state.players[player].times.push(data.timeMs);

        // Pair latest solve into open round to compute round winner & set score
        const openRound = state.rounds.find(r => r[player] === undefined);
        if (openRound) {
          openRound[player] = data.timeMs;
          const entries = Object.entries(openRound).filter(([k]) => k !== 'winner');
          if (entries.length >= 2 && !openRound.winner) {
            entries.sort((a, b) => a[1] - b[1]);
            if (entries[0][1] < entries[1][1]) {
              openRound.winner = entries[0][0];
              state.players[openRound.winner].sets += 1;
            }
          }
        } else {
          state.rounds.push({ [player]: data.timeMs, winner: null });
        }
      }

      for (const client of rooms.get(code)) {
        if (client !== ws && client.readyState === 1) {
          client.send(JSON.stringify(data));
        }
      }

      // Broadcast updated results & stats to all clients in the room
      if (data.type === 'solve' || data.type === 'reset' || data.type === 'hello' || data.type === 'camera_facing') {
        const summary = {};
        for (const [name, pData] of Object.entries(state.players)) {
          summary[name] = {
            sets: pData.sets,
            ...computeRoomStats(pData.times)
          };
        }
        const statsPayload = JSON.stringify({
          type: 'stats_update',
          room: code,
          players: summary,
          rounds: state.rounds
        });
        for (const client of rooms.get(code)) {
          if (client.readyState === 1) {
            client.send(statsPayload);
          }
        }
      }
    }
  });

  ws.on('close', () => {
    if (joinedRoom && rooms.has(joinedRoom)) {
      rooms.get(joinedRoom).delete(ws);
      if (rooms.get(joinedRoom).size === 0) {
        rooms.delete(joinedRoom);
        roomStats.delete(joinedRoom);
      }
    }
  });
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, () => {
  console.log(`CubiZenn server running on port ${PORT}`);
});
