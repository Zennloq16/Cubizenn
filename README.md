# CubiZenn server (site + 1v1 signaling)

One small Node app that serves `CubePulse.html` **and** the PeerJS signaling server, so your 1v1 rooms
don't depend on the free PeerJS cloud. Players still talk to each other directly (WebRTC); the server only
introduces them.

## Run it
```bash
cd cubizenn-server
npm install
npm start            # http://localhost:9000
```
Open the page on two devices on the same network (use your computer's LAN IP) or deploy it (below),
create a room on one, and join with the code or the invite link on the other.

> Camera and mic need **HTTPS** (browsers only allow them on https:// or localhost). Any of the hosts below give you HTTPS.

## Deploy (pick one)
- **Render / Railway / Fly.io**: create a Node web service from this folder. Build: `npm install`, start: `npm start`.
  They provide HTTPS and set `PORT` for you.
- **A VPS**: run it with `pm2 start server.js` behind nginx or Caddy (HTTPS + WebSocket proxying on `/peerjs`).

## Optional: TURN relay for strict networks
Some mobile carriers / corporate Wi-Fi block direct connections. A TURN server relays the traffic for them.
Run [coturn](https://github.com/coturn/coturn) (or rent a TURN service), then set:
```
TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
TURN_USER=youruser
TURN_PASS=yourpassword
```
The page fetches these from `/ice` automatically. Keep in mind that anything served by `/ice` is visible to players,
so use a dedicated low-privilege TURN account (ideally with a bandwidth quota).

## Updating the page
Replace `public/CubePulse.html` with your new file and restart. The server injects one line so the page
uses this server (`window.CUBIZENN_PEER_SERVER = "same-origin"`).

## Using a different host for signaling
If you host the HTML elsewhere (GitHub Pages, Netlify), run only this server and add this near the top of the page's script:
```js
PeerNet.SERVER = { host: 'your-server.example.com', port: 443, secure: true, path: '/peerjs' };
```
