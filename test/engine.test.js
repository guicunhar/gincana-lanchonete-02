const test = require("node:test");
const assert = require("node:assert");
const { Game, PICK_BEFORE } = require("../src/pergunta/engine");
const { parse } = require("../src/pergunta/questions");

const Q = { words: ["Cite", "bela", "linda", "cor"], answers: ["Amarelo", "Amarela"] };
function setup(n = 3, total = 15) {
  const g = new Game(null, () => 0);
  const p = Array.from({ length: n }, (_, i) => g.join("P" + i));
  g.start(Array.from({ length: total }, () => Q));
  return { g, p };
}
const open = (g, i = 0) => {
  if (g.s.phase === "powerup") g.next();
  g.openWord(null, i, 0);
};

test("pontos por ordem de envio e pergunta acaba na rodada do acerto", () => {
  const { g, p } = setup();
  open(g);
  g.guess(p[2].id, "AMARÉLO!");
  g.guess(p[0].id, "azul");
  g.guess(p[1].id, "amarelinho");
  assert.equal(g.s.phase, "review");
  g.verdict(p[1].id, true);
  g.reveal();
  assert.deepEqual(p.map((x) => x.score), [0, 9, 10]);
  assert.equal(g.s.phase, "questionEnd");
});

test("sem acerto segue a rodada, rodízio anda, e acaba com tudo aberto", () => {
  const { g, p } = setup();
  const pickers = [];
  for (let i = 0; i < 4; i++) {
    if (g.s.phase === "powerup" || g.s.phase === "roundEnd") g.next();
    pickers.push(g.s.picker);
    assert.throws(() => g.openWord(p.find((x) => x.id !== g.s.picker).id, i, 0));
    g.openWord(g.s.picker, i, 0);
    g.closeGuesses();
    g.reveal();
  }
  assert.deepEqual(pickers, [p[0], p[1], p[2], p[0]].map((x) => x.id));
  assert.equal(g.s.phase, "questionEnd");
  g.next();
  assert.equal(g.s.picker, p[1].id);
});

test("power ups antes das perguntas 1, 5 e 10, sem repetir", () => {
  const { g, p } = setup(1);
  const all = ["letra", "acabou", "extra", "roubar", "dobro"];
  const seen = [];
  while (g.s.phase !== "finished") {
    if (g.s.phase === "powerup") {
      seen.push(g.s.qi + 1);
      if (seen.length > 1) assert.throws(() => g.choosePower(p[0].id, all[0]));
      g.choosePower(p[0].id, all[seen.length - 1]);
    }
    g.skipQuestion();
    g.next();
  }
  assert.deepEqual(seen, PICK_BEFORE);
  assert.equal(p[0].inv.length, 3);
});

test("acertei e acabou corta quem enviou depois", () => {
  const { g, p } = setup();
  p[1].inv.push("acabou");
  open(g);
  g.usePower(p[1].id, "acabou");
  p.forEach((x) => g.guess(x.id, "amarelo"));
  g.reveal();
  assert.deepEqual(p.map((x) => x.score), [10, 9, 0]);
});

test("dobro: vale 2x, errou está fora, e só antes do primeiro chute", () => {
  const { g, p } = setup();
  p.forEach((x) => x.inv.push("dobro"));
  open(g);
  g.usePower(p[0].id, "dobro");
  p.forEach((x) => g.guess(x.id, "azul"));
  g.reveal();
  g.next();
  assert.throws(() => g.usePower(p[1].id, "dobro"), /primeiro chute/);
  g.openWord(null, 1, 0);
  assert.throws(() => g.guess(p[0].id, "amarelo"), /fora/);
  g.skipQuestion();
  g.next();
  g.openWord(null, 0, 0);
  g.usePower(p[1].id, "dobro");
  g.guess(p[1].id, "amarelo");
  g.closeGuesses();
  g.reveal();
  assert.equal(p[1].score, 20);
});

test("última pergunta vale o dobro", () => {
  const { g, p } = setup(2, 1);
  open(g);
  p.forEach((x) => g.guess(x.id, "amarelo"));
  g.reveal();
  assert.deepEqual(p.map((x) => x.score), [20, 18]);
});

test("roubar: tira de um, dá ao outro, um power up por pergunta", () => {
  const { g, p } = setup();
  g.next();
  p[0].inv.push("roubar");
  assert.throws(() => g.usePower(p[0].id, "roubar", p[1].id), /não tem/);
  assert.deepEqual(p[0].inv, ["roubar"]);
  p[1].inv.push("letra");
  g.usePower(p[0].id, "roubar", p[1].id);
  assert.deepEqual([p[0].inv, p[1].inv], [["letra"], []]);
  assert.throws(() => g.usePower(p[0].id, "letra"), /um power up/);
});

test("telas não vazam pergunta nem resposta", () => {
  const { g, p } = setup();
  g.next();
  p[0].inv.push("extra");
  p[1].inv.push("letra");
  g.usePower(p[0].id, "extra", 3);
  g.usePower(p[1].id, "letra");
  open(g);
  g.guess(p[2].id, "amarelo");
  assert.deepEqual(g.playerView(p[0], 0).peeks, { 3: "cor" });
  assert.equal(g.playerView(p[1], 0).me.letter, "A");
  const others = JSON.stringify([g.publicView(0), g.playerView(p[1], 0)]);
  assert.doesNotMatch(others, /"cor"|amarel|token/i);
  assert.doesNotMatch(JSON.stringify(g.playerView(p[0], 0)), /amarel|token/i);
});

test("volta ao jogo pelo nome só se o lugar estiver vago", () => {
  const { g, p } = setup();
  assert.equal(g.join("p1").id, p[1].id);
  assert.throws(() => g.join("P1", () => true), /em uso/);
});

test("remover quem está na vez passa a vez", () => {
  const { g, p } = setup();
  g.next();
  g.remove(p[0].id);
  assert.equal(g.s.picker, p[1].id);
});

test("artigos e preposições já começam abertos e não ganham número", () => {
  const g = new Game();
  g.join("Ana");
  g.start([{ words: ["Qual", "é", "a", "cor", "do", "sol,"], answers: ["Amarelo"] }]);
  g.next();
  let v = g.publicView(0);
  assert.deepEqual(v.words, ["Qual", "é", "a", null, "do", null]);
  assert.deepEqual(v.numbers, [null, null, null, 1, null, 2]);
  assert.throws(() => g.openWord(null, 0, 0), /aberta/);
  g.openWord(null, 3, 0);
  g.closeGuesses();
  g.reveal();
  assert.equal(g.s.phase, "roundEnd");
  g.next();
  g.openWord(null, 5, 0);
  g.closeGuesses();
  g.reveal();
  assert.equal(g.s.phase, "questionEnd");
});

test("arquivo de perguntas", () => {
  const r = parse("\uFEFF# oi\r\nQual é a cor do sol ? | Amarelo ; Amarela\r\n\r\nsem resposta\r\n");
  assert.deepEqual(r.questions, [{ words: ["Qual", "é", "a", "cor", "do", "sol"], answers: ["Amarelo", "Amarela"] }]);
  assert.match(r.errors[0], /Linha 4/);
});
