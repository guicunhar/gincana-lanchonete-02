const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const banner = require("./pergunta").setup(app, io, PORT);
app.use(express.static(path.join(__dirname, "../public")));

server.on("error", (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.error(`A porta ${PORT} já está em uso. O jogo já está aberto em outra janela?`);
  process.exit(1);
});
server.listen(PORT, banner);
