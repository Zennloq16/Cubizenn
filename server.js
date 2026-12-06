// server.js — Express + WebSocket signaling server for CubiZenn on Render
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Serve static files from both /public (if present) and the root directory
const publicDir = path.join(__dirname, 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
}
app.use(express.static(__dirname));

// Find the main HTML file regardless of whether it's named index.html or CubePulse.html
function resolveEntryHtml() {
  const candidates = [
    path.join(__dirname, 'public', 'CubePulse.html'),
    path.join(__dirname, 'public', 'index.html'),
    path.join(__dirname, 'CubePulse.html'),
    path.join(__dirname, 'index.html')
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) return filePath;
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
      const filesInPublic = fs.existsSync(publicDir) ? fs.readdirSync(publicDir).join(', ') : 'none';
      res.status(404).send(
        `HTML file not found.\nRepo root files: [${filesInRoot}]\nPublic folder files: [${filesInPublic}]\nPlease upload index.html to your GitHub repo.`
      );
    }
  } catch (err) {
    console.error('Route error:', err);
    res.status(500).send(`Server error: ${err.message}`);
  }
});

// Relay room messages & WebRTC signaling between 1v1 opponents
const rooms = new Map();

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

      for (const client of rooms.get(code)) {
        if (client !== ws && client.readyState === 1) {
          client.send(JSON.stringify(data));
        }
      }
    }
  });

  ws.on('close', () => {
    if (joinedRoom && rooms.has(joinedRoom)) {
      rooms.get(joinedRoom).delete(ws);
      if (rooms.get(joinedRoom).size === 0) {
        rooms.delete(joinedRoom);
      }
    }
  });
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, () => {
  console.log(`CubiZenn server running on port ${PORT}`);
});
