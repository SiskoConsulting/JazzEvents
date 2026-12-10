import { $, h, applyBrand, brandBar, avatarEl, LETTERS, slugFromPath, connect, countdown, playerUrl } from "/common.js";

const BOOT = window.BOOT || {};
const explicitSlug = slugFromPath();
const slug = explicitSlug || BOOT.quiz?.slug || "";
let S = null, stopTimer = () => {}, lastKey = "";

const live = connect({
  slug,
  follow: !explicitSlug,
  role: "screen",
  onState(state, _me, brand) {
    if (state && state.quiz.slug !== slug) return location.reload();
    S = state;
    applyBrand(state?.brand || brand);
    render();
  },
});

const stageLabel = { lobby: "Lobby", ready: "Get ready", question: "Question", reveal: "Answer", leaderboard: "Leaderboard", ended: "Final results" };
const qrImg = (size) => h("img", { src: "/qr.svg?d=" + encodeURIComponent(playerUrl(S.quiz.slug, S.quiz.active)), alt: "QR code", style: { width: size, height: size } });
const shortUrl = () => playerUrl(S.quiz.slug, S.quiz.active).replace(/^https?:\/\//, "").replace(/\/$/, "");

function top() {
  const b = S?.brand || BOOT.brand;
  return h("div", { class: "s-top" }, brandBar(b), S ? h("div", { class: "pills" }, h("span", { class: "pill" }, stageLabel[S.stage] || ""), h("span", { class: "pill" }, `${S.players} player${S.players === 1 ? "" : "s"}`)) : null);
}

function qSize(t) {
  const n = t.length;
  return (n < 70 ? 7.4 : n < 120 ? 6.4 : n < 180 ? 5.4 : n < 260 ? 4.6 : 3.9) + "cqh";
}

function render() {
  const stage = $("#stage");
  // Avoid re-building (and re-animating) when only counters changed
  const key = S ? [S.stage, S.idx, S.question?.id, S.question?.text, S.question?.options?.join("|"), S.reveal ? "r" : "", S.brand.css].join("§") : "none";
  if (key === lastKey && S && ["question", "lobby", "leaderboard", "ended"].includes(S.stage)) return update();
  lastKey = key;
  stopTimer();
  const body = h("div", { class: "s-body" });
  stage.replaceChildren(top(), body);
  if (!S) return body.append(h("div", { class: "standby" }, h("div", { class: "lbl" }, "Stand by"), h("div", { class: "t" }, "The quiz will begin shortly")));
  ({ lobby, ready, question: questionV, reveal: questionV, leaderboard: board, ended: board }[S.stage] || lobby)(body);
}

function update() {
  // Lightweight in-place updates (player counts, answered, wall, leaderboard rows)
  $(".s-top")?.replaceWith(top());
  const ans = $("#answered");
  if (ans) ans.textContent = `${S.answered}/${S.players}`;
  const wall = $("#wall");
  if (wall) drawWall(wall);
  const cnt = $("#pcount");
  if (cnt) cnt.textContent = S.players;
  const lb = $("#lb");
  if (lb) drawBoard(lb, S.stage === "ended");
}

function lobby(body) {
  const wall = h("div", { class: "wall", id: "wall" });
  drawWall(wall);
  body.append(
    h("div", { class: "lobby" },
      h("div", {},
        h("div", { class: "lbl" }, "Join the quiz"),
        h("div", { class: "title" }, S.quiz.title),
        h("div", { class: "join" }, "Scan the code or visit ", h("span", { class: "u" }, shortUrl())),
        h("div", { class: "lbl", style: { marginTop: "4cqh" } }, h("span", { id: "pcount" }, S.players), " joined"),
        wall),
      h("div", { class: "bigqr" }, qrImg("100%")))
  );
}

function drawWall(wall) {
  wall.replaceChildren(...S.recent.slice(0, 30).map((p) => h("div", { class: "chip" }, avatarEl(p.avatar, p.name, Math.round(innerHeight * 0.04)), p.name)));
}

function ready(body) {
  body.append(h("div", { class: "ready" }, h("div", { class: "lbl" }, "Get ready"), h("div", { class: "n" }, `Question ${S.idx + 1}`), h("div", { class: "lbl" }, `of ${S.quiz.total}`)));
  body.append(foot(false));
}

function questionV(body) {
  const q = S.question;
  if (!q) return ready(body);
  const rev = S.stage === "reveal" ? S.reveal : null;
  const total = rev ? rev.counts.reduce((a, b) => a + b, 0) || 1 : 1;
  body.append(
    h("div", { class: "lbl" }, `Question ${S.idx + 1} of ${S.quiz.total}${q.multi ? " · select all that apply" : ""}`),
    h("div", { class: "qtext", style: { fontSize: qSize(q.text) } }, q.text),
    h("div", { class: "opts" },
      q.options.map((o, i) => {
        const ok = rev?.correct.includes(i);
        return h("div", { class: "opt" + (rev ? (ok ? " correct" : " dim") : "") },
          rev ? h("div", { class: "bar", style: { width: (rev.counts[i] / total) * 100 + "%" } }) : null,
          h("span", { class: "letter" }, LETTERS[i]),
          h("span", { class: "txt" }, o),
          rev ? h("span", { class: "count" }, rev.counts[i]) : null);
      })),
    foot(true)
  );
}

function foot(withStats) {
  const timer = h("div", { class: "stat timer" }, h("div", { class: "n" }), h("div", { class: "lbl" }, "Seconds"));
  const info = h("div", { class: "info" });
  if (withStats) {
    info.append(h("div", { class: "stat" }, h("div", { class: "n", id: "answered" }, `${S.answered}/${S.players}`), h("div", { class: "lbl" }, "Answered")));
    if (S.stage === "question" && S.deadline) {
      info.append(timer);
      stopTimer = countdown(timer.firstChild, S.deadline, live.serverNow);
    }
  }
  return h("div", { class: "foot" }, info,
    h("div", { class: "qrbox" }, h("div", { class: "t", style: { textAlign: "right" } }, "Scan to join", h("br"), h("span", { class: "u" }, shortUrl())), qrImg("11cqh")));
}

function board(body) {
  const final = S.stage === "ended";
  const lb = h("div", { id: "lb" });
  drawBoard(lb, final);
  body.append(h("div", { class: "lbl" }, final ? S.quiz.title : "Leaderboard"), h("div", { class: "lbtitle" }, final ? "Final results" : "Live standings"), lb);
}

function drawBoard(lb, final) {
  const rows = S.top;
  if (!rows.length) return lb.replaceChildren(h("div", { class: "lbl" }, "No players yet"));
  const row = (r, i) => h("div", { class: "lbrow", style: { animationDelay: i * 40 + "ms" } }, h("span", { class: "rk" }, r.rank), avatarEl(r.avatar, r.name, Math.round(innerHeight * 0.055)), h("span", { class: "nm" }, r.name), h("span", { class: "sc" }, r.score));
  if (final && rows.length >= 3) {
    const pod = (r, hgt, d) => h("div", { class: "pod", style: { animationDelay: d + "ms" } }, avatarEl(r.avatar, r.name, Math.round(innerHeight * (hgt > 20 ? 0.11 : 0.085))), h("div", { class: "nm" }, r.name), h("div", { class: "blk", style: { height: hgt + "cqh" } }, r.score));
    const rest = rows.slice(3, 9);
    return lb.replaceChildren(
      h("div", { class: "podium" }, pod(rows[1], 16, 300), pod(rows[0], 22, 600), pod(rows[2], 11, 0)),
      h("div", { class: "lbcols" }, rest.map((r, i) => row(r, i)))
    );
  }
  const ten = rows.slice(0, 10);
  lb.replaceChildren(h("div", { class: "lbcols" }, h("div", {}, ten.slice(0, 5).map(row)), h("div", {}, ten.slice(5, 10).map((r, i) => row(r, i + 5)))));
}

if (!BOOT.quiz) render();
else $("#stage").replaceChildren(top());
