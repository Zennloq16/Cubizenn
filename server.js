// server.js — Express + WebSocket signaling server for CubiZenn on Render
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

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
