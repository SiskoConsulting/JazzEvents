import { $, h, api, plural, scoreEl, applyBrand, brandBar, avatarEl, LETTERS, slugFromPath, toast, confirmBox, connect, countdown, playerUrl } from "/common.js";
import { pinGate, forgetPin } from "/gate.js";
import { questionEditor } from "/editor.js";

const BOOT = window.BOOT || {};
const explicitSlug = slugFromPath();
const slug = explicitSlug || BOOT.quiz?.slug || "";
const app = $("#app");
let PIN, S = null, editing = null, showAll = false, busy = false, stopTimer = () => {}, live;
let lastCardKey = "", lastActionsKey = "", lastListKey = "";

if (!slug) {
  app.replaceChildren(h("div", { class: "gate" }, h("div", { class: "card stack" }, brandBar(BOOT.brand), h("h2", {}, "No active quiz"), h("p", { class: "muted" }, "Set a quiz active in Admin, then reload this page."), h("a", { class: "btn primary", href: "/admin" }, "Open Admin"))));
} else start();

async function start() {
  PIN = await pinGate("host", app);
  layout();
  live = connect({
    slug,
    follow: !explicitSlug,
    role: "host",
    pin: () => PIN,
    onAuthFail: () => (forgetPin("host"), location.reload()),
    onState(state) {
      if (!state) return;
      if (state.quiz.slug !== slug) return location.reload();
      S = state;
      applyBrand(S.brand);
      render();
    },
  });
}

async function act(action, extra = {}) {
  if (busy) return;
  busy = true;
  try {
    const r = await api("/api/host/" + action, { method: "POST", pin: PIN, body: { slug, ...extra } });
    if (r.state) (S = r.state), render();
  } catch (e) {
    if (e.status === 403) return forgetPin("host"), location.reload();
    toast(e.message);
  } finally {
    busy = false;
  }
}

function layout() {
  const links = [["Player link", "/play/" + slug], ["Projector", "/projector/" + slug], ["Leaderboard", "/leaderboard/" + slug]];
  app.replaceChildren(
    h("div", { class: "shell" },
      h("header", { class: "hd", id: "hd" }),
      h("div", { class: "grid" },
        h("div", { class: "stack" },
          h("section", { class: "card", id: "qcard" }),
          h("section", { class: "card" },
            h("div", { class: "spaced" }, h("h2", {}, "On the projector now"), h("a", { class: "btn sm", href: "/projector/" + slug, target: "_blank" }, "↗ Full screen")),
            h("div", { class: "preview" }, h("iframe", { src: "/projector/" + slug, title: "Projector preview", tabindex: "-1" })))),
        h("div", { class: "stack" },
          h("section", { class: "card links" }, h("h2", {}, "Share the room"),
            links.map(([l, p]) => h("div", { class: "lk" },
              h("div", { class: "grow" }, h("div", { class: "label" }, l), h("code", {}, location.host + p)),
              h("button", { class: "btn icon", title: "Copy link", onclick: () => navigator.clipboard.writeText(location.origin + p).then(() => toast("Link copied")) }, "⧉"),
              h("a", { class: "btn icon", title: "Open", href: p, target: "_blank" }, "↗")))),
          h("section", { class: "card ql", id: "qlist" }),
          h("section", { class: "card", id: "players" }))))
  );
}

const stageText = { lobby: "Lobby open", ready: "Question open", question: "Question open — answers open", reveal: "Answer revealed", leaderboard: "Leaderboard showing", ended: "Final results showing" };

function render() {
  if (!S) return;
  const cur = S.questions[S.idx];
  $("#hd").replaceChildren(
    brandBar(S.brand),
    h("div", { class: "ti grow" }, h("span", { class: "label" }, "Host console"), h("span", { class: "t" }, S.quiz.title), h("span", { class: "s" }, `${stageText[S.stage]} · ${plural(S.players, "player")} joined`)),
    h("a", { class: "btn sm", href: "/admin", target: "_blank" }, "Admin"),
    h("button", { class: "btn sm danger", onclick: async () => {
      if (await confirmBox("Reset quiz", "This will reset all scores and players for this quiz - are you sure?")) act("reset");
    } }, "↺ Reset quiz")
  );
  renderCard(cur);
  renderList();
  renderPlayers();
}

function renderCard(cur) {
  const card = $("#qcard");
  const key = [S.stage, S.idx, cur?.id, cur?.text, cur?.options.join("|"), cur?.correct.join(), cur?.multi, cur?.timer, S.deadline].join("§");
  if (editing === "card") return;
  if (key !== lastCardKey) {
    lastCardKey = key;
    stopTimer();
    if (!cur) {
      card.replaceChildren(h("h2", {}, "No questions yet"), h("p", { class: "muted" }, "Add questions to this quiz in Admin."), actions());
      return;
    }
    const showCounts = S.stage !== "lobby";
    card.replaceChildren(
      h("div", { class: "qhead" }, h("span", { class: "n grow" }, `Question ${S.idx + 1} of ${S.quiz.total}`),
        cur.multi ? h("span", { class: "pill" }, "Multiple") : null, cur.timer ? h("span", { class: "pill" }, cur.timer + "s") : null,
        h("button", { class: "btn sm", onclick: () => { editing = "card"; editCard(cur); } }, "✎ Amend")),
      h("div", { class: "qtext" }, cur.text),
      h("div", { class: "opts", id: "hopts" }, cur.options.map((o, i) =>
        h("div", { class: "opt" + (cur.correct.includes(i) ? " correct" : "") }, h("span", { class: "letter" }, LETTERS[i]), h("span", { class: "txt" }, o), showCounts ? h("span", { class: "count", "data-i": i }, "") : null))),
      h("div", { class: "ansbar" }, h("span", { class: "label" }, "Answered this question"), h("span", { class: "big", id: "ansn" }), h("div", { class: "meter" }, h("i", { id: "ansm" })), h("span", { class: "muted", id: "anss", style: { fontWeight: 700 } }), h("span", { class: "tm", id: "tmr" })),
      h("div", { id: "acts" })
    );
    lastActionsKey = "";
    if (S.stage === "question" && S.deadline) stopTimer = countdown($("#tmr"), S.deadline, live.serverNow);
  }
  // live counters
  const n = S.answered, p = S.players;
  $("#ansn").textContent = `${n} of ${p}`;
  $("#ansm").style.width = (p ? (n / p) * 100 : 0) + "%";
  $("#anss").textContent = S.stage === "question" ? (p - n > 0 ? `${p - n} still to answer` : p ? "Everyone has answered" : "") : S.stage === "reveal" ? "Answers closed" : "";
  if (S.counts) for (const el of card.querySelectorAll("[data-i]")) el.textContent = S.counts[+el.dataset.i] ?? "";
  const ak = [S.stage, S.idx, S.quiz.total, (S.shown || []).length, (S.revealed || []).length, S.answered > 0, S.questions.map((q) => q.id).join()].join("|");
  if (ak !== lastActionsKey) {
    lastActionsKey = ak;
    $("#acts").replaceChildren(actions());
  }
}

let gotoIdx = null;
function actions() {
  const st = S.stage, n = S.quiz.total, none = !n, last = S.idx + 1 >= n;
  const shown = new Set(S.shown || []), revealed = new Set(S.revealed || []);
  const unshown = S.questions.findIndex((q) => !shown.has(q.id));
  const open = st === "question";
  const btn = (label, onclick, { primary, disabled, title } = {}) => h("button", { class: "btn" + (primary ? " primary" : ""), disabled, title, onclick }, label);
  const guard = async (what) =>
    !open || (await confirmBox("Answers are still open", `${S.answered} of ${S.players} players have answered question ${S.idx + 1}. ${what} now?`, what, "Cancel"));

  if (gotoIdx == null || gotoIdx >= n) gotoIdx = Math.min(S.idx, Math.max(0, n - 1));
  const sel = h("select", { class: "input goto", onchange: (e) => (gotoIdx = +e.target.value) },
    S.questions.map((q, i) => h("option", { value: i, selected: i === gotoIdx },
      `${i + 1}${revealed.has(q.id) ? " ✓✓" : shown.has(q.id) ? " ✓" : ""} — ${q.text.length > 60 ? q.text.slice(0, 60) + "…" : q.text}`)));

  return h("div", { class: "ctl" },
    h("div", { class: "panel" },
      h("div", { class: "phead" }, h("span", { class: "label" }, "Questions"), h("span", { class: "muted" }, "Shows the question — answers open")),
      h("div", { class: "actions" },
        st === "lobby"
          ? btn("▶ Start", () => act("start"), { primary: true, disabled: none })
          : btn("Next question →", () => act("next"), { primary: st === "question" || st === "reveal", disabled: none || last }),
        btn("Continue", () => act("continue"), { disabled: none || unshown < 0, title: unshown < 0 ? "Every question has been shown" : `Shows question ${unshown + 1}, the first not yet shown` }),
        btn("Open lobby", () => act("lobby"), { disabled: st === "lobby" })),
      h("div", { class: "actions", style: { marginTop: "10px" } }, sel,
        btn("Show", () => act("goto", { idx: gotoIdx }), { disabled: none }))),
    h("div", { class: "panel answers" },
      h("div", { class: "phead" }, h("span", { class: "label" }, "Answers"), h("span", { class: "muted" }, "Reveals the correct answer to everyone")),
      h("div", { class: "actions" },
        btn("Reveal answer", async () => (await guard("Reveal answer")) && act("reveal"), { disabled: none || st === "reveal" || st === "lobby" || st === "ended" }),
        btn("Next with answer →", async () => (await guard("Move on")) && act("next-answer"), { disabled: none || (last && st !== "lobby" && st !== "ended") }),
        btn("⟲ Answers from Q1", async () => {
          if (await confirmBox("Go back to question 1", "The projector will show question 1 with its answer, ready to work through the answers in order.", "Go to question 1", "Cancel")) act("answers-start");
        }, { disabled: none })),
      h("div", { class: "actions", style: { marginTop: "10px" } },
        st === "leaderboard" ? btn("Back from leaderboard", () => act("back"), { primary: true }) : btn("Push leaderboard", () => act("leaderboard")),
        btn("Final results", async () => (await guard("Show final results")) && act("end"), { disabled: st === "ended" })))
  );
}

function editCard(cur) {
  stopTimer();
  $("#qcard").replaceChildren(
    h("div", { class: "qhead", style: { marginBottom: "12px" } }, h("span", { class: "n grow" }, `Amend question ${S.idx + 1}`), S.stage === "question" || S.stage === "reveal" ? h("span", { class: "pill" }, "Live — changes show immediately") : null),
    questionEditor(cur, {
      saveLabel: "Save changes",
      onSave: async (q) => {
        await api("/api/host/edit", { method: "POST", pin: PIN, body: { slug, ...q } });
        editing = null;
        lastCardKey = "";
        toast("Question updated");
        live.refresh();
      },
      onCancel: () => { editing = null; lastCardKey = ""; render(); },
    })
  );
}

function renderList() {
  const box = $("#qlist");
  const key = [showAll, S.idx, S.questions.map((q) => q.id + q.text).join()].join("§");
  if (editing && editing !== "card") return;
  if (key === lastListKey) return;
  lastListKey = key;
  const item = (q, i) =>
    h("div", { class: "qi" + (i === S.idx ? " cur" : ""), title: i === S.idx ? "" : "Jump to this question", onclick: async () => {
      if (i === S.idx) return;
      if (await confirmBox("Show question " + (i + 1), "This question will go straight to the projector and players’ phones with answers open.", "Show it", "Cancel")) act("goto", { idx: i });
    } },
      h("span", { class: "num" }, i + 1 + "."),
      h("span", { class: "tx" }, q.text.length > 140 && i !== S.idx ? q.text.slice(0, 140) + "…" : q.text),
      h("span", { class: "tg" }, (q.multi ? "MULTI " : "") + (q.timer ? q.timer + "s" : "")));
  const list = showAll ? S.questions.map(item) : S.questions[S.idx] ? [item(S.questions[S.idx], S.idx)] : [];
  box.replaceChildren(
    h("div", { class: "spaced" }, h("h2", {}, "Questions ", h("span", { class: "muted" }, `(${S.questions.length})`)),
      h("button", { class: "btn sm", onclick: () => { showAll = !showAll; renderList(); } }, showAll ? "Show current ▴" : "Show all ▾")),
    h("div", { class: "scroll" }, list)
  );
  if (showAll) box.querySelector(".qi.cur")?.scrollIntoView({ block: "nearest" });
}

function renderPlayers() {
  const box = $("#players");
  const answering = S.stage === "question" || S.stage === "reveal";
  box.replaceChildren(
    h("div", { class: "spaced" }, h("h2", {}, "Active Players"), h("span", { class: "muted", style: { fontWeight: 800 } }, plural(S.players, "player"))),
    h("div", { class: "pl" },
      S.roster.length ? S.roster.map((p) =>
        h("div", { class: "p" },
          avatarEl(p.avatar, p.name, 28),
          h("span", { class: "grow", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, p.name),
          answering ? h("span", { class: "ok", title: p.answered ? "Answered" : "Not answered" }, p.answered ? "✓" : "·") : null,
          scoreEl(p.score),
          h("button", { class: "btn icon x", title: "Remove player", onclick: async () => {
            if (await confirmBox("Remove player", `Remove “${p.name}” and their answers from this quiz?`, "Remove", "Cancel")) act("kick", { key: p.key });
          } }, "✕"))) : h("p", { class: "muted" }, "Nobody has joined yet."))
  );
}
