import { $, h, api, applyBrand, brandBar, avatarEl, LETTERS, slugFromPath, toast, connect, countdown } from "/common.js";

const BOOT = window.BOOT || {};
const explicitSlug = slugFromPath();
let slug = explicitSlug || BOOT.quiz?.slug || "";
let S = null, ME = null, avatars = [], chosenAvatar = "", picks = {}, stopTimer = () => {}, sending = false;

const keyName = () => "quizkey:" + (S?.quiz?.slug || slug);
function playerKey() {
  let k = localStorage.getItem(keyName());
  if (!k) localStorage.setItem(keyName(), (k = crypto.randomUUID()));
  return k;
}

const live = connect({
  slug,
  follow: !explicitSlug,
  role: "player",
  key: () => (slug ? playerKey() : ""),
  onState(state, me, brand) {
    if (state && state.quiz.slug !== slug) return location.reload();
    S = state;
    ME = me || null;
    applyBrand(state?.brand || brand);
    render();
  },
});

api("/api/avatars").then((a) => {
  avatars = a;
  if (!ME && S) render();
});

function header() {
  const b = S?.brand || BOOT.brand;
  const top = $("#top");
  top.replaceChildren(
    brandBar(b),
    ME ? h("div", { class: "me" }, h("div", {}, h("div", { class: "nm" }, ME.name), h("div", { class: "pts" }, ME.score + " PTS")), avatarEl(ME.avatar, ME.name, 48)) : null
  );
}

function render() {
  header();
  const main = $("#main");
  stopTimer();
  if (!S) return main.replaceChildren(h("div", { class: "center stack" }, h("div", { class: "label" }, "Stand by"), h("h1", { class: "h1 big" }, "No quiz is open right now"), h("p", { class: "muted" }, "This page will update as soon as the host opens one.")));
  if (!ME) return main.replaceChildren(joinForm());
  const st = S.stage;
  if (st === "lobby") return main.replaceChildren(waiting("You're in!", "Waiting for the host to start " + S.quiz.title + "."));
  if (st === "ready") return main.replaceChildren(waiting(`Question ${S.idx + 1} of ${S.quiz.total}`, "Get ready…"));
  if ((st === "question" || st === "reveal") && S.question) return main.replaceChildren(questionView());
  if (st === "leaderboard" || st === "ended") return main.replaceChildren(standings(st === "ended"));
  main.replaceChildren(waiting("Stand by", ""));
}

function waiting(title, sub) {
  return h("div", { class: "center stack" }, h("div", { style: { display: "grid", placeItems: "center" } }, avatarEl(ME.avatar, ME.name, 96)), h("h1", { class: "h1 big" }, title), sub ? h("p", { class: "muted", style: { fontSize: "18px" } }, sub) : null);
}

function joinForm() {
  const name = h("input", { class: "input", placeholder: "Your display name", maxlength: 24, autocomplete: "nickname", style: { fontSize: "20px", padding: "16px" } });
  if (!chosenAvatar && avatars.length) chosenAvatar = avatars[Math.floor(Math.random() * avatars.length)].id;
  const grid = h("div", { class: "av-grid" });
  const drawGrid = () =>
    grid.replaceChildren(...avatars.map((a) => h("button", { class: "av-pick" + (a.id === chosenAvatar ? " sel" : ""), type: "button", "aria-label": a.name, onclick: () => ((chosenAvatar = a.id), drawGrid()) }, avatarEl(a.id, "", 64))));
  drawGrid();
  const btn = h("button", { class: "btn primary", type: "submit", style: { width: "100%", padding: "16px", fontSize: "18px" } }, "Join quiz");
  return h(
    "form",
    {
      class: "stack",
      onsubmit: async (e) => {
        e.preventDefault();
        if (!name.value.trim()) return name.focus();
        btn.disabled = true;
        try {
          const r = await api("/api/play/join", { method: "POST", body: { slug, key: playerKey(), name: name.value, avatar: chosenAvatar } });
          ME = r.me;
          render();
        } catch (er) {
          toast(er.message);
          btn.disabled = false;
        }
      },
    },
    h("div", { class: "label" }, S.quiz.title),
    h("h1", { class: "h1 big" }, "Join the quiz"),
    name,
    avatars.length ? h("div", { class: "stack" }, h("div", { class: "label" }, "Pick your avatar"), grid) : null,
    btn
  );
}

function questionView() {
  const q = S.question, rev = S.stage === "reveal" ? S.reveal : null;
  const locked = !!ME.answer || !!rev;
  const sel = (picks[q.id] ||= new Set());
  const timerEl = h("div", { class: "timer" });
  const opts = h("div", { class: "opts" });
  const submit = h("button", { class: "btn primary", style: { width: "100%", padding: "16px", fontSize: "18px", marginTop: "16px" } }, "Lock in answer");

  async function send(choice) {
    if (sending) return;
    sending = true;
    try {
      const r = await api("/api/play/answer", { method: "POST", body: { slug, key: playerKey(), qid: q.id, choice } });
      ME = r.me;
      render();
    } catch (er) {
      toast(er.message);
      if (er.status === 404) live.refresh();
    } finally {
      sending = false;
    }
  }
  q.options.forEach((o, i) => {
    const mine = ME.answer?.includes(i);
    let cls = "opt";
    if (rev) cls += rev.correct.includes(i) ? " correct" : mine ? " picked dim" : " dim";
    else if (mine || (!locked && sel.has(i))) cls += " picked";
    else if (locked) cls += " dim";
    opts.append(
      h("button", {
        class: cls,
        disabled: locked,
        onclick: () => {
          if (q.multi) {
            sel.has(i) ? sel.delete(i) : sel.add(i);
            render();
          } else send([i]);
        },
      }, h("span", { class: "letter" }, LETTERS[i]), h("span", { class: "txt" }, o))
    );
  });
  if (q.multi && !locked) {
    submit.disabled = !sel.size;
    submit.onclick = () => send([...sel]);
  }
  const status = rev
    ? h("div", { class: "result", style: { marginTop: "22px" } }, ME.correct ? "Correct! 🎉" : ME.answer ? "Not this time" : "No answer given")
    : ME.answer
    ? h("p", { class: "muted", style: { fontWeight: 700, marginTop: "18px" } }, "Answer locked in — wait for the reveal.")
    : q.multi
    ? h("div", {}, h("p", { class: "muted", style: { fontWeight: 700, margin: "16px 0 0" } }, "Select all that apply"), submit)
    : null;
  if (!rev && S.deadline) stopTimer = countdown(timerEl, S.deadline, live.serverNow, () => !ME.answer && toast("Time's up"));
  return h("div", {},
    h("div", { class: "row" }, h("div", { class: "label grow" }, `Question ${S.idx + 1} of ${S.quiz.total}`), timerEl),
    h("div", { class: "qtext" }, q.text),
    opts,
    status
  );
}

function standings(final) {
  const rows = S.top.slice(0, 5);
  return h("div", { class: "stack" },
    h("div", { class: "label" }, final ? "Final results" : "Leaderboard"),
    h("h1", { class: "h1 big" }, `You're #${ME.rank}`),
    h("p", { class: "muted", style: { fontSize: "18px", marginTop: "4px" } }, `${ME.score} point${ME.score === 1 ? "" : "s"} · ${S.players} players`),
    h("div", { style: { marginTop: "18px" } }, rows.map((r) => h("div", { class: "lb-row" + (r.name === ME.name && r.score === ME.score ? " mine" : "") }, h("span", { class: "rk" }, r.rank), avatarEl(r.avatar, r.name, 36), h("span", {}, r.name), h("span", { class: "sc" }, r.score))))
  );
}

header();
