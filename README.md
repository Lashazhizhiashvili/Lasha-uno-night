# uno-friends

Online card game for friends. Node + Socket.IO server, plain HTML client.

    npm install
    npm start          # http://localhost:3000
    npm test           # game logic tests

Play on the same Wi-Fi: open http://<your-computer-ip>:3000 on each device.
One player creates a room, the others join with the 4-letter code.

Rules: no stacking, wild draw 4 is always allowed, reverse = skip with 2 players.
Draw a card; if it is playable you may play it, otherwise your turn passes.
Say UNO at 2 cards or fewer, or get caught and draw 2.

Structure: server/game.js (pure rules), server/index.js (rooms + sockets), public/index.html (client).
