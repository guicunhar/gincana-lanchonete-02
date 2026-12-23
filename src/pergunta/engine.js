// Regras do Jogo da Pergunta. Não conhece rede nem relógio: quem chama informa a hora.
const crypto = require("crypto");

const GUESS_MS = 30000;
const PICK_BEFORE = [1, 5, 10]; // perguntas que começam com escolha de power up
const POWERS = {
  letra: { icon: "🔤", name: "Primeira letra", desc: "Mostra só para você a primeira letra da resposta." },
  acabou: { icon: "🛑", name: "Acertei e acabou", desc: "Se o seu próximo chute estiver certo, quem enviar depois de você não pontua. Se errar, perdeu o power up." },
  extra: { icon: "👀", name: "Palavra extra", desc: "Abre uma palavra da pergunta só para você." },
  roubar: { icon: "🦝", name: "Roubar", desc: "Rouba um power up ainda não usado de outro jogador, por sorteio. Só dá para usar o roubado na próxima pergunta." },
  dobro: { icon: "✌️", name: "Dobro ou nada", desc: "Seu acerto vale o dobro, mas você só tem um chute nesta pergunta. Errou, está fora dela." },
};

const fail = (msg) => {
  throw new Error(msg);
};

function normalize(text) {
  return String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Palavras que já começam abertas (sem acento). "Quem", "quantos", "onde" e "quando"
// ficam de fora de propósito: entregam o tipo da resposta.
const STOPWORDS = new Set(
  `a o as os um uma uns umas
   de do da dos das em no na nos nas num numa por pelo pela pelos pelas para pra pro com sem ao aos
   e ou mas que qual quais se como
   foi era sao ser seu sua seus suas esse essa esses essas este esta nesse nessa neste nesta desse dessa deste desta`.split(/\s+/)
);
function openFromStart(words) {
  const open = words.map((_, i) => i).filter((i) => STOPWORDS.has(normalize(words[i])));
  return open.length < words.length ? open : [];
}

const newId = (bytes) => crypto.randomBytes(bytes).toString("hex");
const freshQ = () => ({ power: null, double: false, endArmed: false, out: false, guessed: false, letter: null, peeks: [] });

class Game {
  constructor(saved, random = Math.random) {
    this.random = random;
    this.s = saved || {
      phase: "lobby", // lobby | powerup | pick | guess | review | roundEnd | questionEnd | finished
      players: [],
      questions: [],
      qi: -1,
      round: 0,
      revealed: [],
      turn: 0,
      picker: null,
      guesses: {},
      seq: 0,
      deadline: null,
      result: null,
      events: [],
      eventSeq: 0,
    };
  }

  // ── consultas ─────────────────────────────
  get question() {
    return this.s.questions[this.s.qi];
  }
  get isLast() {
    return this.s.questions.length > 0 && this.s.qi === this.s.questions.length - 1;
  }
  player(id) {
    return this.s.players.find((p) => p.id === id) || fail("Jogador não encontrado.");
  }
  byToken(token) {
    return token ? this.s.players.find((p) => p.token === token) : undefined;
  }
  need(...phases) {
    if (!phases.includes(this.s.phase)) fail("Isso não pode ser feito agora.");
  }
  event(text) {
    this.s.events.push({ id: ++this.s.eventSeq, text });
    this.s.events = this.s.events.slice(-5);
  }

  // ── jogadores ─────────────────────────────
  join(name, isOnline = () => false) {
    name = String(name || "").trim().replace(/\s+/g, " ").slice(0, 16);
    if (!name) fail("Digite seu nome.");
    const same = this.s.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (same) {
      // Trocou de celular ou limpou o navegador: retoma o lugar se ele estiver vago.
      if (isOnline(same.id)) fail("Esse nome já está em uso.");
      return same;
    }
    if (this.s.phase === "finished") fail("O jogo já terminou.");
    if (this.s.players.length >= 20) fail("O jogo está cheio.");
    const p = {
      id: newId(4), token: newId(16), name, score: 0,
      chosen: [], inv: [], mustPick: this.s.phase === "powerup", q: freshQ(),
    };
    this.s.players.push(p);
    return p;
  }

  remove(id) {
    const i = this.s.players.indexOf(this.player(id));
    this.s.players.splice(i, 1);
    delete this.s.guesses[id];
    if (i < this.s.turn) this.s.turn--;
    if (this.s.phase === "pick" && this.s.picker === id) this.s.picker = this.nextPicker();
    if (this.s.phase === "powerup") this.checkPicks();
    if (this.s.phase === "guess") this.checkAllSent();
  }

  adjust(id, delta) {
    delta = Math.trunc(Number(delta));
    if (!delta || Math.abs(delta) > 1000) fail("Valor inválido.");
    const p = this.player(id);
    p.score += delta;
    this.event(`Correção: ${p.name} ${delta > 0 ? "+" : "−"}${Math.abs(delta)}`);
  }

  // ── andamento ─────────────────────────────
  start(questions) {
    this.need("lobby");
    if (!questions.length) fail("Nenhuma pergunta em perguntas.txt.");
    if (!this.s.players.length) fail("Ninguém entrou ainda.");
    this.s.questions = questions;
    this.beginQuestion();
  }

  reset() {
    const players = this.s.players.map((p) => ({ ...p, score: 0, chosen: [], inv: [], mustPick: false, q: freshQ() }));
    this.s = { ...new Game().s, players, eventSeq: this.s.eventSeq };
  }

  beginQuestion() {
    const s = this.s;
    s.guesses = {};
    s.result = null;
    s.deadline = null;
    if (s.qi + 1 >= s.questions.length) {
      s.phase = "finished";
      return;
    }
    s.qi++;
    s.round = 0;
    s.revealed = openFromStart(this.question.words);
    s.players.forEach((p) => (p.q = freshQ()));
    if (PICK_BEFORE.includes(s.qi + 1)) {
      s.phase = "powerup";
      s.players.forEach((p) => (p.mustPick = true));
    } else this.startRound();
  }

  choosePower(id, power) {
    this.need("powerup");
    const p = this.player(id);
    if (!p.mustPick) fail("Você já escolheu.");
    if (!Object.hasOwn(POWERS, power) || p.chosen.includes(power)) fail("Escolha outro power up.");
    p.chosen.push(power);
    p.inv.push(power);
    p.mustPick = false;
    this.checkPicks();
  }
  checkPicks() {
    if (this.s.players.length && this.s.players.every((p) => !p.mustPick)) this.startRound();
  }

  nextPicker() {
    const { players } = this.s;
    for (let k = 0; k < players.length; k++) {
      const i = (this.s.turn + k) % players.length;
      if (!players[i].q.out) {
        this.s.turn = i + 1;
        return players[i].id;
      }
    }
    return null;
  }

  startRound() {
    const s = this.s;
    s.players.forEach((p) => (p.mustPick = false));
    s.round++;
    s.guesses = {};
    s.result = null;
    s.picker = this.nextPicker();
    s.phase = "pick";
  }

  // by = id do jogador, ou null quando é o apresentador
  openWord(by, index, now) {
    this.need("pick");
    if (by !== null && by !== this.s.picker) fail("Não é a sua vez de escolher.");
    this.checkHidden(index);
    this.s.revealed.push(index);
    this.s.phase = "guess";
    this.s.deadline = now + GUESS_MS;
  }
  checkHidden(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.question.words.length) fail("Número inválido.");
    if (this.s.revealed.includes(index)) fail("Essa palavra já está aberta.");
  }

  guess(id, text) {
    this.need("guess");
    const p = this.player(id);
    if (p.q.out) fail("Você está fora desta pergunta.");
    if (this.s.guesses[id]) fail("Você já chutou nesta rodada.");
    text = String(text || "").trim().slice(0, 80);
    if (!text) fail("Digite uma resposta.");
    const n = normalize(text);
    const auto = !!n && this.question.answers.some((a) => normalize(a) === n);
    this.s.guesses[id] = { text, seq: ++this.s.seq, ok: auto ? true : null, auto };
    p.q.guessed = true;
    this.checkAllSent();
  }
  checkAllSent() {
    if (this.s.players.every((p) => p.q.out || this.s.guesses[p.id])) this.closeGuesses();
  }
  closeGuesses() {
    this.need("guess");
    this.s.phase = "review";
    this.s.deadline = null;
  }
  addTime(ms, now) {
    this.need("guess");
    this.s.deadline = Math.max(this.s.deadline, now) + ms;
  }

  verdict(id, ok) {
    this.need("guess", "review");
    const g = this.s.guesses[id] || fail("Chute não encontrado.");
    g.ok = !!ok;
  }

  // Chute sem ✅ conta como errado.
  reveal() {
    this.need("review");
    const s = this.s;
    const winners = [];
    const late = [];
    const wrong = [];
    let endedBy = null;
    const sent = Object.entries(s.guesses).sort((a, b) => a[1].seq - b[1].seq);
    for (const [id, g] of sent) {
      const p = this.player(id);
      const row = { id, name: p.name, text: g.text, double: p.q.double };
      if (!g.ok) {
        if (p.q.double) p.q.out = true;
        p.q.endArmed = false;
        wrong.push(row);
      } else if (endedBy) {
        late.push(row);
      } else {
        const base = Math.max(1, 10 - winners.length);
        row.points = base * (p.q.double ? 2 : 1) * (this.isLast ? 2 : 1);
        p.score += row.points;
        winners.push(row);
        if (p.q.endArmed) endedBy = p.name;
      }
    }
    s.result = { winners, late, wrong, endedBy };
    const over = winners.length || s.revealed.length === this.question.words.length || s.players.every((p) => p.q.out);
    s.phase = over ? "questionEnd" : "roundEnd";
  }

  next() {
    this.need("roundEnd", "questionEnd", "powerup");
    if (this.s.phase === "questionEnd") this.beginQuestion();
    else this.startRound();
  }

  skipQuestion() {
    this.need("pick", "guess", "review", "roundEnd");
    this.s.deadline = null;
    this.s.result = { winners: [], late: [], wrong: [], endedBy: null, skipped: true };
    this.s.phase = "questionEnd";
  }

  // ── power ups ─────────────────────────────
  usePower(id, power, arg) {
    this.need("pick", "guess");
    const p = this.player(id);
    if (!p.inv.includes(power)) fail("Você não tem esse power up.");
    if (p.q.power) fail("Só um power up por pergunta.");

    // Valida e aplica; só depois gasta.
    let target;
    if (power === "letra") {
      p.q.letter = [...this.question.answers[0]][0].toUpperCase();
    } else if (power === "extra") {
      this.checkHidden(arg);
      p.q.peeks.push(arg);
    } else if (power === "acabou") {
      if (this.s.guesses[id]) fail("Você já chutou. Use na próxima rodada.");
      p.q.endArmed = true;
    } else if (power === "dobro") {
      if (p.q.guessed) fail("Só vale antes do seu primeiro chute na pergunta.");
      p.q.double = true;
    } else if (power === "roubar") {
      target = this.player(arg);
      if (target === p) fail("Escolha outro jogador.");
      if (!target.inv.length) fail(`${target.name} não tem power ups.`);
    }
    p.inv.splice(p.inv.indexOf(power), 1);
    p.q.power = power;

    if (power === "roubar") {
      const [loot] = target.inv.splice(Math.floor(this.random() * target.inv.length), 1);
      p.inv.push(loot);
      this.event(`🦝 ${p.name} roubou um power up de ${target.name}!`);
    } else if (power === "acabou") {
      // Fica em segredo até o resultado.
    } else this.event(`${POWERS[power].icon} ${p.name} usou ${POWERS[power].name}`);
  }

  // ── o que cada tela pode ver ──────────────
  publicView(now, isOnline = () => true) {
    const s = this.s;
    const q = s.phase === "lobby" || s.phase === "finished" ? null : this.question;
    const over = s.phase === "questionEnd";
    // Numera só as palavras que começaram fechadas; o número não muda durante a pergunta.
    const free = q ? new Set(openFromStart(q.words)) : null;
    let n = 0;
    return {
      phase: s.phase,
      number: s.qi + 1,
      total: s.questions.length,
      round: s.round,
      last: this.isLast,
      words: q && s.phase !== "powerup" ? q.words.map((w, i) => (over || s.revealed.includes(i) ? w : null)) : [],
      numbers: q ? q.words.map((_, i) => (free.has(i) ? null : ++n)) : [],
      answer: over ? q.answers[0] : null,
      picker: s.phase === "pick" ? s.picker : null,
      remaining: s.phase === "guess" ? Math.max(0, s.deadline - now) : null,
      result: s.phase === "roundEnd" || over ? s.result : null,
      events: s.events,
      powers: POWERS,
      players: s.players.map((p) => ({
        id: p.id, name: p.name, score: p.score, online: isOnline(p.id),
        sent: !!s.guesses[p.id], out: p.q.out, double: p.q.double,
        powers: p.inv.length, mustPick: p.mustPick,
      })),
    };
  }

  playerView(p, now, isOnline) {
    const v = this.publicView(now, isOnline);
    v.peeks = {};
    if (v.words.length) p.q.peeks.forEach((i) => (v.peeks[i] = this.question.words[i]));
    v.me = {
      id: p.id, name: p.name, score: p.score, inv: p.inv, chosen: p.chosen, mustPick: p.mustPick,
      used: p.q.power, double: p.q.double, endArmed: p.q.endArmed, out: p.q.out, guessed: p.q.guessed,
      letter: p.q.letter, guess: this.s.guesses[p.id]?.text ?? null,
    };
    return v;
  }

  adminView(now, isOnline) {
    const v = this.publicView(now, isOnline);
    const s = this.s;
    if (this.question && s.phase !== "finished") {
      v.secret = { question: this.question.words.join(" ") + "?", answers: this.question.answers };
    }
    v.guesses = Object.entries(s.guesses)
      .sort((a, b) => a[1].seq - b[1].seq)
      .map(([id, g]) => ({ id, name: this.player(id).name, ...g }));
    return v;
  }
}

module.exports = { Game, POWERS, PICK_BEFORE, GUESS_MS, normalize };
