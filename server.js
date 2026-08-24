const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Map to track rooms and their clients: roomHash -> Set of WebSockets
const rooms = new Map();

wss.on('connection', (ws) => {
  let currentRoom = null;
  let clientUsername = null;

  ws.on('message', (messageText) => {
    try {
      const data = JSON.parse(messageText);

      // Handle joining a room
      if (data.type === 'join') {
        const { roomHash, username } = data;
        if (!roomHash || !username) return;

        currentRoom = roomHash;
        clientUsername = username;

        if (!rooms.has(roomHash)) {
          rooms.set(roomHash, new Set());
        }
        rooms.get(roomHash).add(ws);

        // Notify others in the room (except sender)
        broadcastToRoom(roomHash, ws, {
          type: 'system',
          action: 'join',
          username: username,
          timestamp: Date.now()
        });

        // Send a direct verification ack back
        ws.send(JSON.stringify({
          type: 'system',
          action: 'joined',
          timestamp: Date.now()
        }));

        console.log(`User '${username}' joined room '${roomHash.substring(0, 8)}...'`);
      }

      // Handle chat messages (encrypted data relayed)
      else if (data.type === 'chat') {
        if (!currentRoom) return;

        // Relay the encrypted payload: iv, ciphertext, username
        broadcastToRoom(currentRoom, ws, {
          type: 'chat',
          username: clientUsername,
          iv: data.iv,
          ciphertext: data.ciphertext,
          filename: data.filename, // optional file sharing
          filetype: data.filetype, // optional file sharing
          timestamp: Date.now()
        });
      }

      // Handle typing status
      else if (data.type === 'typing') {
        if (!currentRoom) return;
        broadcastToRoom(currentRoom, ws, {
          type: 'typing',
          username: clientUsername,
          isTyping: data.isTyping
        });
      }
    } catch (err) {
      console.error('Error handling message:', err);
    }
  });

  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      const roomClients = rooms.get(currentRoom);
      roomClients.delete(ws);

      if (roomClients.size === 0) {
        rooms.delete(currentRoom);
        console.log(`Room '${currentRoom.substring(0, 8)}...' closed (no users remaining)`);
      } else {
        broadcastToRoom(currentRoom, null, {
          type: 'system',
          action: 'leave',
          username: clientUsername,
          timestamp: Date.now()
        });
      }
    }
    console.log(`User '${clientUsername || 'Unknown'}' disconnected.`);
  });
});

// Helper to broadcast JSON messages to a room
function broadcastToRoom(roomHash, senderWs, payload) {
  const roomClients = rooms.get(roomHash);
  if (!roomClients) return;

  const payloadString = JSON.stringify(payload);
  for (const client of roomClients) {
    // Only send to others, or to all depending on scenario (senderWs is null if we want to send to everyone)
    if (client !== senderWs && client.readyState === WebSocket.OPEN) {
      client.send(payloadString);
    }
  }
}

server.listen(PORT, () => {
  console.log(`================================================`);
  console.log(` CryptIDE Server running on http://localhost:${PORT}`);
  console.log(` WebSocket relay initialized successfully.`);
  console.log(`================================================`);
});
