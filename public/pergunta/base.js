// Peças comuns às três telas.
const $ = (sel) => document.querySelector(sel);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

document.body.insertAdjacentHTML("beforeend",
  '<div id="toast" role="status" hidden></div><div id="offline" hidden>Sem conexão. Tentando voltar…</div>');

let toastTimer;
function toast(text, ms = 3500) {
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), ms);
}

function connect(auth, onState) {
  const socket = io("/pergunta", { auth, reconnectionDelayMax: 2000 });
  socket.on("connect", () => ($("#offline").hidden = true));
  socket.on("disconnect", () => ($("#offline").hidden = false));
  socket.on("connect_error", () => ($("#offline").hidden = false));
  socket.on("state", onState);
  // Ao desbloquear o celular, reconecta na hora em vez de esperar.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !socket.connected && socket.active) socket.disconnect().connect();
  });
  return socket;
}

// Manda uma ação e mostra o erro, se houver.
function act(socket, type, data = {}) {
  return new Promise((resolve) => {
    socket.timeout(5000).emit("act", { type, ...data }, (err, res) => {
      if (err) res = { error: "O servidor não respondeu. Tente de novo." };
      if (res.error) toast(res.error);
      resolve(res);
    });
  });
}

// O servidor manda quanto tempo falta, então o relógio do celular não importa.
const clock = {
  end: null,
  set(remaining) {
    this.end = remaining === null ? null : performance.now() + remaining;
  },
  get seconds() {
    return this.end === null ? null : Math.max(0, Math.ceil((this.end - performance.now()) / 1000));
  },
};

// pickable: as palavras fechadas viram botões.
function wordsHtml(state, pickable) {
  const peeks = state.peeks || {};
  const items = state.words.map((w, i) => {
    if (w !== null) return `<span class="word open">${esc(w)}</span>`;
    const label = i in peeks ? esc(peeks[i]) : state.numbers[i];
    const cls = i in peeks ? "peek" : "";
    return pickable
      ? `<button class="word pickable ${cls}" data-word="${i}" aria-label="Abrir palavra ${state.numbers[i]}">${label}</button>`
      : `<span class="word ${cls}">${label}</span>`;
  });
  const last = items.pop() ?? "";
  return `${items.join("")}<span class="ending">${last}<span class="qmark">?</span></span>`;
}

const ranking = (players) => [...players].sort((a, b) => b.score - a.score);
const nameOf = (state, id) => state.players.find((p) => p.id === id)?.name ?? "";
