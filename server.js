// CubiZenn host: static site + PeerJS signaling (+ optional TURN credentials) in one process.
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { ExpressPeerServer } = require('peer');

const PORT = process.env.PORT || 9000;
const app = express();
app.set('trust proxy', true); // behind Render / Fly / nginx / Cloudflare

// --- the page, with the "use my own signaling server" switch injected ---
const htmlPath = path.join(__dirname, 'public', 'CubePulse.html');
function page() {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const inject = '<script>window.CUBIZENN_PEER_SERVER="same-origin";</script>';
  return html.includes('</head>') ? html.replace('</head>', inject + '</head>') : inject + html;
}
app.get(['/', '/index.html', '/CubePulse.html'], (req, res) => {
  res.set('Cache-Control', 'no-cache').type('html').send(page());
});

// --- optional TURN credentials for players behind strict NATs ---
// Set TURN_URLS="turn:turn.example.com:3478,turns:turn.example.com:5349" TURN_USER=... TURN_PASS=...
app.get('/ice', (req, res) => {
  const urls = (process.env.TURN_URLS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!urls.length) return res.json([]);
  res.set('Cache-Control', 'no-store').json([{ urls, username: process.env.TURN_USER, credential: process.env.TURN_PASS }]);
});

app.get('/healthz', (req, res) => res.send('ok'));

const server = http.createServer(app);
const peerServer = ExpressPeerServer(server, {
  path: '/',
  allow_discovery: false,   // nobody can list room codes
  proxied: true,
  concurrent_limit: 500
});
app.use('/peerjs', peerServer);

peerServer.on('connection', c => console.log('peer connected', c.getId()));
peerServer.on('disconnect', c => console.log('peer left', c.getId()));

server.listen(PORT, () => console.log(`CubiZenn running on http://localhost:${PORT}`));
