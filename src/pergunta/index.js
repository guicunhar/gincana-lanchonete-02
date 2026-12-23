const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const QRCode = require("qrcode");
const { Game } = require("./engine");
const questions = require("./questions");

const DATA = process.env.DATA_DIR || path.join(__dirname, "../../data");
const SAVE = path.join(DATA, "jogo.json");
const PUBLIC = path.join(__dirname, "../../public/pergunta");
const GRACE_MS = 1200; // tolerância para o chute que sai do celular no último segundo

// Endereços deste computador na rede, com os mais prováveis de serem o Wi-Fi primeiro.
function lanAddresses() {
  const virtual = /docker|veth|vethernet|wsl|virtualbox|vmware|vmnet|br-|tailscale|zerotier|tun|tap|hamachi/i;
  const rank = ({ name, address }) =>
    (virtual.test(name) ? 10 : 0) + (address.startsWith("192.168.") ? 0 : address.startsWith("10.") ? 1 : 2);
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => list.map((a) => ({ name, ...a })))
    .filter((a) => (a.family === "IPv4" || a.family === 4) && !a.internal && !a.address.startsWith("169.254."))
    .sort((a, b) => rank(a) - rank(b))
    .map((a) => a.address);
}

function setup(app, io, port) {
  const addresses = lanAddresses();
  const domain = process.env.RAILWAY_PUBLIC_DOMAIN;
  const base = domain ? `https://${domain}` : `http://${process.env.IP || addresses[0] || "localhost"}:${port}`;

  // ── estado salvo em disco: se o servidor cair, o jogo continua ──
  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(SAVE, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") console.error("Não consegui ler o jogo salvo, começando do zero:", e.message);
  }
  const game = new Game(saved?.state);
  const pin = process.env.PIN || saved?.pin || String(Math.floor(1000 + Math.random() * 9000));
  function save() {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(SAVE + ".tmp", JSON.stringify({ pin, state: game.s }));
    fs.renameSync(SAVE + ".tmp", SAVE);
  }

  // ── páginas ──
  const page = (file) => (_, res) => res.sendFile(path.join(PUBLIC, file));
  app.get("/", page("jogador.html"));
  app.get("/tv", page("tv.html"));
  app.get("/adm", page("adm.html"));
  app.use("/fontes/bebas", express.static(path.dirname(require.resolve("@fontsource/bebas-neue/package.json")) + "/files"));
  app.use("/fontes/dm", express.static(path.dirname(require.resolve("@fontsource/dm-sans/package.json")) + "/files"));
  app.get("/qr.svg", async (_, res) => {
    res.type("svg").send(await QRCode.toString(base, { type: "svg", margin: 1 }));
  });

  // ── tempo real ──
  const nsp = io.of("/pergunta");
  const isOnline = (id) => [...nsp.sockets.values()].some((s) => s.data.playerId === id);

  function send(socket) {
    const now = Date.now();
    const { role, playerId } = socket.data;
    if (role === "adm") {
      const v = game.adminView(now, isOnline);
      if (v.phase === "lobby") {
        const { questions: list, errors } = questions.load();
        v.file = { count: list.length, errors };
      }
      socket.emit("state", v);
    } else if (role === "tv") {
      socket.emit("state", { ...game.publicView(now, isOnline), url: base });
    } else {
      const p = game.s.players.find((x) => x.id === playerId);
      socket.emit("state", p ? game.playerView(p, now, isOnline) : null);
    }
  }

  let timer;
  function changed() {
    clearTimeout(timer);
    if (game.s.phase === "guess") {
      timer = setTimeout(() => {
        game.closeGuesses();
        changed();
      }, Math.max(0, game.s.deadline - Date.now()) + GRACE_MS);
    }
    save();
    nsp.sockets.forEach(send);
  }

  const playerActions = {
    choosePower: (id, d) => game.choosePower(id, d.power),
    usePower: (id, d) => game.usePower(id, d.power, d.arg),
    openWord: (id, d) => game.openWord(id, d.index, Date.now()),
    guess: (id, d) => game.guess(id, d.text),
  };
  const adminActions = {
    start: () => {
      const { questions: list, errors } = questions.load();
      if (errors.length) throw new Error(errors[0]);
      game.start(list);
    },
    openWord: (d) => game.openWord(null, d.index, Date.now()),
    closeGuesses: () => game.closeGuesses(),
    addTime: () => game.addTime(15000, Date.now()),
    verdict: (d) => game.verdict(d.id, d.ok),
    reveal: () => game.reveal(),
    next: () => game.next(),
    skip: () => game.skipQuestion(),
    adjust: (d) => game.adjust(d.id, d.delta),
    remove: (d) => game.remove(d.id),
    reset: () => game.reset(),
    refresh: () => {},
  };

  nsp.on("connection", (socket) => {
    const auth = socket.handshake.auth || {};
    if (auth.role === "adm") {
      if (String(auth.pin) !== pin) {
        socket.emit("denied");
        return socket.disconnect(true);
      }
      socket.data.role = "adm";
    } else if (auth.role === "tv") socket.data.role = "tv";
    else {
      socket.data.role = "player";
      socket.data.playerId = game.byToken(auth.token)?.id;
    }

    // Toda ação responde { ok } ou { error } com uma mensagem para mostrar na tela.
    const handle = (event, fn) =>
      socket.on(event, (data, cb) => {
        try {
          const extra = fn(data || {});
          changed();
          if (typeof cb === "function") cb({ ok: true, ...extra });
        } catch (e) {
          if (typeof cb === "function") cb({ error: e.message });
        }
      });

    handle("join", ({ name }) => {
      if (socket.data.role !== "player") throw new Error("Ação inválida.");
      const p = game.join(name, isOnline);
      socket.data.playerId = p.id;
      return { token: p.token };
    });
    handle("act", ({ type, ...data }) => {
      const { role, playerId } = socket.data;
      const table = role === "adm" ? adminActions : role === "player" && playerId ? playerActions : {};
      if (!Object.hasOwn(table, type)) throw new Error("Ação inválida.");
      if (role === "adm") table[type](data);
      else table[type](playerId, data);
    });

    socket.on("disconnect", () => nsp.sockets.forEach(send));
    nsp.sockets.forEach(send);
  });

  changed();

  return async function banner() {
    const adm = `${base}/adm?pin=${pin}`;
    const { questions: list, errors } = questions.load();
    console.log("\n🍔 JOGO DA PERGUNTA\n");
    console.log(`   TV (abra neste computador):  http://localhost:${port}/tv`);
    console.log(`   Jogadores:                   ${base}`);
    console.log(`   Apresentador:                ${adm}   (PIN ${pin})\n`);
    console.log(`   ${list.length} pergunta(s) em ${questions.FILE}`);
    errors.forEach((e) => console.log(`   ⚠️  ${e}`));
    if (!domain && addresses.length > 1) {
      console.log(`\n   Se o celular não abrir, tente outro endereço: ${addresses.join(", ")}`);
      console.log("   e fixe com a variável IP (veja o README).");
    }
    console.log("\n   QR do APRESENTADOR (não mostre na TV):\n");
    console.log(await QRCode.toString(adm, { type: "terminal", small: true }));
  };
}

module.exports = { setup, lanAddresses };
