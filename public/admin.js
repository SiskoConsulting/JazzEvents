import { $, h, api, applyBrand, brandBar, brandCss, LETTERS, toast, confirmBox } from "/common.js";
import { pinGate, forgetPin } from "/gate.js";
import { questionEditor, sw } from "/editor.js";

const app = $("#app");
let PIN, D = null, tab = localStorage.getItem("admintab") || "quizzes", selQuiz = null, QS = [], editing = null;
const A = (path, o = {}) => api("/api/admin/" + path, { pin: PIN, ...o }).catch((e) => {
  if (e.status === 403) forgetPin("admin"), location.reload();
  throw e;
});

(async () => {
  PIN = await pinGate("admin", app);
  await load();
})();

async function load() {
  D = await A("data");
  if (!selQuiz || !D.quizzes.find((q) => q.id === selQuiz)) selQuiz = D.active || D.quizzes[0]?.id || null;
  if (selQuiz) QS = await A(`quiz/${selQuiz}/questions`);
  applyBrand({ ...D.brand, css: brandCss(D.brand) });
  render();
}

const TABS = [["quizzes", "Quizzes"], ["questions", "Questions"], ["bank", "Question bank"], ["branding", "Branding"], ["avatars", "Avatars"], ["access", "Access"]];

function render() {
  const body = h("div");
  app.replaceChildren(
    h("div", { class: "shell" },
      h("header", { class: "hd" }, brandBar(D.brand), h("span", { class: "label grow" }, "Admin"),
        D.active ? h("a", { class: "btn sm", href: "/host", target: "_blank" }, "Host console ↗") : null,
        h("button", { class: "btn sm", onclick: () => { forgetPin("admin"); location.reload(); } }, "Lock")),
      h("nav", { class: "tabs" }, TABS.map(([id, l]) => h("button", { class: tab === id ? "on" : "", onclick: () => { tab = id; localStorage.setItem("admintab", id); editing = null; render(); } }, l))),
      body)
  );
  ({ quizzes, questions, bank, branding, avatars, access })[tab](body);
}

/* ---------------- Quizzes ---------------- */
function quizzes(body) {
  const title = h("input", { class: "input grow", placeholder: "New quiz title, e.g. TechOps Festive Quiz" });
  body.append(
    h("form", { class: "row", style: { marginBottom: "20px", maxWidth: "720px" }, onsubmit: async (e) => {
      e.preventDefault();
      const r = await A("quiz", { method: "POST", body: { title: title.value } });
      selQuiz = r.id;
      tab = "questions";
      await load();
    } }, title, h("button", { class: "btn primary" }, "+ Create quiz")),
    D.quizzes.length ? h("div", { class: "qz" }, D.quizzes.map(quizCard)) : h("p", { class: "muted" }, "No quizzes yet — create one above.")
  );
}

function titleEditor(q) {
  const show = () => h("div", { class: "t grow title-edit", title: "Click to rename", tabindex: 0,
    onclick: edit, onkeydown: (e) => e.key === "Enter" && edit() }, q.title, h("span", { class: "pen" }, "✎"));
  const wrap = h("div", { class: "grow" }, show());
  function edit() {
    const input = h("input", { class: "input t", value: q.title, maxlength: 80 });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v && v !== q.title) {
        try {
          await A("quiz/" + q.id, { method: "PATCH", body: { title: v } });
          q.title = v;
          toast("Quiz renamed");
          load();
        } catch (e) { toast(e.message); }
      }
      wrap.replaceChildren(show());
    };
    input.onkeydown = (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); };
    input.onblur = () => finish(true);
    wrap.replaceChildren(input);
    input.focus();
    input.select();
  }
  return wrap;
}

function quizCard(q) {
  const isActive = D.active === q.id;
  const open = (p) => window.open(p + q.slug, "_blank");
  return h("div", { class: "card" + (isActive ? " act" : "") },
    h("div", { class: "row" }, titleEditor(q), isActive ? h("span", { class: "pill", style: { color: "var(--correct)" } }, "★ Active quiz") : null),
    h("div", { class: "meta" }, `${q.questions} questions · ${q.players} players · ${q.stage} · /play/${q.slug}`),
    h("div", { class: "row wrap" },
      isActive ? null : h("button", { class: "btn sm primary", onclick: async () => { await A("active", { method: "POST", body: { id: q.id } }); toast("Active quiz set — / and /host now open it"); load(); } }, "☆ Set active"),
      h("button", { class: "btn sm", onclick: () => { selQuiz = q.id; tab = "questions"; load(); } }, "Edit questions"),
      h("button", { class: "btn sm", onclick: () => open("/host/") }, "Host"),
      h("button", { class: "btn sm", onclick: () => open("/projector/") }, "Projector"),
      h("button", { class: "btn sm", onclick: () => open("/leaderboard/") }, "Leaderboard"),
      h("button", { class: "btn sm", onclick: () => navigator.clipboard.writeText(location.origin + "/play/" + q.slug).then(() => toast("Player link copied")) }, "Copy player link"),
      h("span", { class: "grow" }),
      h("button", { class: "btn sm danger", disabled: isActive, title: isActive ? "Set another quiz active first" : "", onclick: async () => {
        if (!(await confirmBox("Delete quiz", `Delete “${q.title}” with its ${q.questions} questions, players and scores? This can't be undone.`, "Delete", "Cancel"))) return;
        try { await A("quiz/" + q.id, { method: "DELETE" }); toast("Quiz deleted"); load(); } catch (e) { toast(e.message); }
      } }, "Delete")));
}

/* ---------------- Questions ---------------- */
function questions(body) {
  if (!D.quizzes.length) return body.append(h("p", { class: "muted" }, "Create a quiz first."));
  const q = D.quizzes.find((x) => x.id === selQuiz);
  const sel = h("select", { class: "input", style: { maxWidth: "420px" }, onchange: async (e) => { selQuiz = e.target.value; editing = null; await load(); } },
    D.quizzes.map((x) => h("option", { value: x.id, selected: x.id === selQuiz }, x.title + (x.id === D.active ? "  ★" : ""))));
  const title = h("input", { class: "input", value: q.title });
  const points = h("input", { class: "input", type: "number", min: 1, max: 1000, value: q.points, style: { width: "110px" } });
  let custom = !!q.brand, qbrand = q.brand ? structuredClone(q.brand) : structuredClone(D.brand);
  const brandBox = h("div");
  const drawBrand = () => brandBox.replaceChildren(custom ? brandEditor(qbrand, () => {}) : h("p", { class: "muted" }, "Uses the global branding."));
  drawBrand();
  const importInput = h("input", { type: "file", accept: ".csv,text/csv", class: "hidden", onchange: (e) => importCsv(e.target.files[0], "quiz") });

  body.append(
    h("div", { class: "row wrap", style: { marginBottom: "18px" } }, sel),
    h("details", { class: "card", style: { marginBottom: "20px" } },
      h("summary", { style: { cursor: "pointer", fontWeight: 800 } }, "Quiz settings & branding"),
      h("div", { class: "stack", style: { marginTop: "16px" } },
        h("div", { class: "row wrap" }, h("label", { class: "field grow" }, h("span", { class: "label" }, "Title"), title), h("label", { class: "field" }, h("span", { class: "label" }, "Points per correct answer"), points)),
        sw("Custom branding for this quiz", custom, (v) => { custom = v; drawBrand(); }),
        brandBox,
        h("div", {}, h("button", { class: "btn primary", onclick: async () => {
          await A("quiz/" + q.id, { method: "PATCH", body: { title: title.value, points: points.value, brand: custom ? qbrand : null } });
          toast("Quiz settings saved");
          load();
        } }, "Save settings")))),
    h("div", { class: "spaced row wrap", style: { justifyContent: "space-between", marginBottom: "6px" } },
      h("h2", { style: { margin: 0 } }, `Questions (${QS.length})`),
      h("div", { class: "row wrap" },
        h("button", { class: "btn sm", onclick: () => bankPicker(q) }, "+ From question bank"),
        h("button", { class: "btn sm", onclick: () => importInput.click() }, "Import CSV"),
        h("a", { class: "btn sm", href: "data:text/csv;charset=utf-8," + encodeURIComponent('Question,Correct,Timer,A,B,C,D\n"Which planet is largest?",C,20,Mars,Venus,Jupiter,Earth\n"Pick the primary colours",A;C,,Red,Green,Blue,Purple\n'), download: "questions-template.csv" }, "CSV template"),
        h("button", { class: "btn sm primary", onclick: () => { editing = "new"; render(); } }, "+ Add question"),
        importInput)),
    h("div", {}, QS.map((x, i) => editing === x.id ? h("div", { class: "edbox" }, editorFor(x, q)) : qRow(x, i, q))),
    editing === "new" ? h("div", { class: "edbox" }, editorFor(null, q)) : null
  );
}

function qRow(x, i, quiz) {
  const move = async (d) => {
    const ids = QS.map((y) => y.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await A(`quiz/${quiz.id}/order`, { method: "POST", body: { ids } });
    load();
  };
  return h("div", { class: "qrow" },
    h("span", { class: "num" }, i + 1),
    h("div", { class: "grow" },
      h("div", { class: "tx" }, x.text),
      h("div", { class: "an" }, x.options.map((o, k) => [x.correct.includes(k) ? h("b", {}, `${LETTERS[k]}. ${o}`) : `${LETTERS[k]}. ${o}`, k < x.options.length - 1 ? "   ·   " : ""]),
        "   —   ", x.multi ? "Multiple answers" : "Single answer", x.timer ? ` · ${x.timer}s timer` : "")),
    h("div", { class: "tools" },
      h("button", { class: "btn icon", title: "Move up", disabled: i === 0, onclick: () => move(-1) }, "↑"),
      h("button", { class: "btn icon", title: "Move down", disabled: i === QS.length - 1, onclick: () => move(1) }, "↓"),
      h("button", { class: "btn sm", onclick: () => { editing = x.id; render(); } }, "Edit")));
}

function editorFor(x, quiz) {
  return questionEditor(x, {
    onSave: async (c) => {
      await A(`quiz/${quiz.id}/questions`, { method: "POST", body: c });
      editing = null;
      toast("Saved");
      load();
    },
    onCancel: () => { editing = null; render(); },
    onDelete: x ? async () => {
      if (!(await confirmBox("Delete question", "Remove this question from the quiz?", "Delete", "Cancel"))) return;
      await A("question/" + x.id, { method: "DELETE" });
      editing = null;
      load();
    } : null,
    extra: [{ label: "Save to bank", onclick: async (c) => {
      try { await A("bank", { method: "POST", body: { ...c, id: undefined } }); toast("Added to question bank"); D = await A("data"); } catch (e) { toast(e.message); }
    } }],
  });
}

function bankPicker(quiz) {
  if (!D.bank.length) return toast("The question bank is empty");
  const have = new Set(QS.map((x) => x.text.toLowerCase()));
  const chosen = new Set();
  const back = h("div", { class: "modal-back", onclick: (e) => e.target === back && back.remove() },
    h("div", { class: "modal wide" }, h("h3", {}, "Add from question bank"),
      h("div", { class: "pick" }, D.bank.map((b) => h("label", {}, h("input", { type: "checkbox", onchange: (e) => (e.target.checked ? chosen.add(b.id) : chosen.delete(b.id)) }),
        h("span", { class: "grow" }, b.text), have.has(b.text.toLowerCase()) ? h("span", { class: "muted" }, "already in quiz") : null))),
      h("div", { class: "row", style: { justifyContent: "flex-end", marginTop: "16px" } },
        h("button", { class: "btn", onclick: () => back.remove() }, "Cancel"),
        h("button", { class: "btn primary", onclick: async () => {
          await A(`quiz/${quiz.id}/from-bank`, { method: "POST", body: { ids: [...chosen] } });
          back.remove();
          toast(`Added ${chosen.size} question(s)`);
          load();
        } }, "Add selected"))));
  document.body.append(back);
}

function parseCSV(t) {
  const rows = [];
  let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') t[i + 1] === '"' ? ((f += '"'), i++) : (q = false);
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(f), (f = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(f), rows.push(row), (row = []), (f = "");
    } else f += c;
  }
  if (f || row.length) row.push(f), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim()));
}

async function importCsv(file, target) {
  if (!file) return;
  const rows = parseCSV(await file.text());
  if (rows[0]?.[0]?.trim().toLowerCase() === "question") rows.shift();
  const have = new Set((target === "bank" ? D.bank : QS).map((x) => x.text.trim().toLowerCase()));
  const out = [], bad = [];
  rows.forEach((r, n) => {
    const [text, corr = "", timer = "", ...opts] = r.map((x) => x.trim());
    const options = opts.filter(Boolean);
    const correct = corr.toUpperCase().split(/[^A-H]+/).filter(Boolean).map((l) => LETTERS.indexOf(l)).filter((i) => i >= 0 && i < options.length);
    if (!text || options.length < 2 || !correct.length) return bad.push(n + 1);
    if (have.has(text.toLowerCase())) return;
    have.add(text.toLowerCase());
    out.push({ text, options, correct, multi: correct.length > 1, timer: parseInt(timer) || 0 });
  });
  if (out.length) await A(target === "bank" ? "bank" : `quiz/${selQuiz}/questions`, { method: "POST", body: { questions: out } });
  toast(`Imported ${out.length} question(s)` + (bad.length ? ` · skipped rows ${bad.join(", ")}` : ""), 5000);
  load();
}

/* ---------------- Bank ---------------- */
function bank(body) {
  const imp = h("input", { type: "file", accept: ".csv,text/csv", class: "hidden", onchange: (e) => importCsv(e.target.files[0], "bank") });
  body.append(
    h("div", { class: "row", style: { justifyContent: "space-between", marginBottom: "6px" } },
      h("h2", { style: { margin: 0 } }, `Question bank (${D.bank.length})`),
      h("div", { class: "row" }, imp, h("button", { class: "btn sm", onclick: () => imp.click() }, "Import CSV"),
        h("button", { class: "btn sm primary", onclick: () => { editing = "new"; render(); } }, "+ New bank question"))),
    h("p", { class: "muted" }, "Reusable questions. Add them to any quiz from the Questions tab."),
    editing === "new" ? h("div", { class: "edbox" }, bankEditor(null)) : null,
    D.bank.map((b, i) => editing === b.id ? h("div", { class: "edbox" }, bankEditor(b)) :
      h("div", { class: "qrow" }, h("span", { class: "num" }, i + 1),
        h("div", { class: "grow" }, h("div", { class: "tx" }, b.text), h("div", { class: "an" }, b.options.map((o, k) => [b.correct.includes(k) ? h("b", {}, `${LETTERS[k]}. ${o}`) : `${LETTERS[k]}. ${o}`, k < b.options.length - 1 ? "   ·   " : ""]))),
        h("div", { class: "tools" },
          selQuiz ? h("button", { class: "btn sm", title: "Add to the selected quiz", onclick: async () => { await A(`quiz/${selQuiz}/from-bank`, { method: "POST", body: { ids: [b.id] } }); toast("Added to " + D.quizzes.find((q) => q.id === selQuiz).title); load(); } }, "+ Quiz") : null,
          h("button", { class: "btn sm", onclick: () => { editing = b.id; render(); } }, "Edit"))))
  );
}

function bankEditor(b) {
  return questionEditor(b, {
    onSave: async (c) => { await A("bank", { method: "POST", body: c }); editing = null; toast("Saved"); load(); },
    onCancel: () => { editing = null; render(); },
    onDelete: b ? async () => { if (await confirmBox("Delete from bank", "Delete this bank question? Quizzes keep their own copies.", "Delete", "Cancel")) { await A("bank/" + b.id, { method: "DELETE" }); editing = null; load(); } } : null,
  });
}

/* ---------------- Branding ---------------- */
async function upload(files, kind) {
  const ids = [];
  for (const f of files) {
    try {
      const r = await A(`asset?kind=${kind}&name=${encodeURIComponent(f.name)}`, { method: "PUT", body: f, raw: true, headers: { "content-type": f.type || "application/octet-stream" } });
      ids.push(r.id);
    } catch (e) {
      toast(e.message, 4000);
    }
  }
  D = await A("data");
  return ids;
}

function dropZone(label, accept, kind, after) {
  const input = h("input", { type: "file", multiple: true, accept, class: "hidden", onchange: async (e) => { const ids = await upload([...e.target.files], kind); after(ids); } });
  const z = h("div", { class: "drop", onclick: () => input.click(),
    ondragover: (e) => { e.preventDefault(); z.classList.add("over"); }, ondragleave: () => z.classList.remove("over"),
    ondrop: async (e) => { e.preventDefault(); z.classList.remove("over"); after(await upload([...e.dataTransfer.files], kind)); } }, label, input);
  return z;
}

const COLORS = [["bg", "Background"], ["text", "Text"], ["accent", "Buttons / accent"], ["accentText", "Button text"], ["correct", "Correct answer"]];

/** Shared brand editor. Mutates `b` in place and live-previews on this page. */
function brandEditor(b, onChange) {
  const root = h("div");
  const preview = () => { applyBrand({ ...b, css: brandCss(b) }); onChange(b); };
  const draw = () => {
    const fontFaces = D.assets.filter((a) => a.kind === "font").map((a) => `@font-face{font-family:"F_${a.id}";src:url("/asset/${a.id}")}`).join("");
    root.replaceChildren(
      h("style", {}, fontFaces),
      h("div", { class: "two" },
        h("div", { class: "stack" },
          h("div", { class: "row wrap" },
            h("label", { class: "field grow" }, h("span", { class: "label" }, "Brand name"), h("input", { class: "input", value: b.name, oninput: (e) => { b.name = e.target.value; preview(); } })),
            h("label", { class: "field grow" }, h("span", { class: "label" }, "Tagline (beside logo)"), h("input", { class: "input", value: b.tagline, oninput: (e) => { b.tagline = e.target.value; preview(); } }))),
          h("div", { class: "label", style: { marginTop: "18px" } }, "Colours"),
          COLORS.map(([k, l]) => colorRow(k, l)),
          h("div", { class: "label", style: { marginTop: "18px" } }, "Logo"),
          h("div", { class: "tiles" },
            h("div", { class: "tile" + (!b.logoId ? " sel" : ""), onclick: () => { b.logoId = ""; preview(); draw(); } }, h("strong", {}, b.name || "Text"), h("span", { class: "fn" }, "No logo — show name")),
            D.assets.filter((a) => a.kind === "logo").map((a) => assetTile(a, b.logoId === a.id, () => { b.logoId = a.id; preview(); draw(); }, h("img", { src: "/asset/" + a.id, alt: "" }), () => { if (b.logoId === a.id) b.logoId = ""; }))),
          dropZone("Drop logo files here or click to upload (PNG, SVG, JPG — several at once)", "image/*", "logo", (ids) => { if (ids[0]) b.logoId = ids[0]; preview(); draw(); }),
          h("div", { class: "label", style: { marginTop: "18px" } }, "Font"),
          h("div", { class: "tiles" },
            h("div", { class: "tile" + (!b.fontId ? " sel" : ""), onclick: () => { b.fontId = ""; preview(); draw(); } }, h("span", { class: "sample", style: { fontFamily: '"Helvetica Neue",Helvetica,Arial,sans-serif' } }, "Aa Bb"), h("span", { class: "fn" }, "System default")),
            D.assets.filter((a) => a.kind === "font").map((a) => assetTile(a, b.fontId === a.id, () => { b.fontId = a.id; preview(); draw(); }, h("span", { class: "sample", style: { fontFamily: `"F_${a.id}"` } }, "Aa Bb"), () => { if (b.fontId === a.id) b.fontId = ""; }))),
          dropZone("Drop font files here or click to upload (.woff2, .woff, .ttf, .otf — several at once)", ".woff2,.woff,.ttf,.otf", "font", (ids) => { if (ids[0] && !b.fontId) b.fontId = ids[0]; preview(); draw(); })),
        h("div", { class: "stack", style: { position: "sticky", top: "16px" } },
          h("div", { class: "label" }, "Preview"),
          h("div", { class: "sample-q" }, brandBar(b), h("div", { class: "label", style: { marginTop: "18px" } }, "Question 1 of 20"),
            h("div", { class: "qt" }, "Which country produces the most cranberries?"),
            h("div", { class: "opts" }, h("div", { class: "opt" }, h("span", { class: "letter" }, "A"), "Canada"), h("div", { class: "opt correct" }, h("span", { class: "letter" }, "B"), "The USA"), h("div", { class: "opt dim" }, h("span", { class: "letter" }, "C"), "Türkiye"), h("div", { class: "opt picked" }, h("span", { class: "letter" }, "D"), "Algeria")),
            h("div", { class: "row", style: { marginTop: "16px" } }, h("button", { class: "btn primary" }, "Show question to audience"), h("button", { class: "btn" }, "Reveal answer")))))
    );
  };
  function colorRow(k, label) {
    const hex = h("input", { class: "input hex", value: b.colors[k], maxlength: 7 });
    const pick = h("input", { type: "color", value: b.colors[k] });
    const set = (v) => {
      if (!/^#[0-9a-f]{6}$/i.test(v)) return;
      b.colors[k] = v.toUpperCase();
      hex.value = b.colors[k];
      pick.value = v.toLowerCase();
      preview();
    };
    hex.oninput = () => set(hex.value.startsWith("#") ? hex.value : "#" + hex.value);
    pick.oninput = () => set(pick.value);
    return h("div", { class: "crow", style: { marginTop: "8px" } }, h("span", { class: "nm" }, label), pick, hex,
      "EyeDropper" in window ? h("button", { class: "btn icon", title: "Pick a colour from anywhere on screen", onclick: async () => { try { set((await new window.EyeDropper().open()).sRGBHex); } catch {} } }, "🎯 Eyedropper") : null);
  }
  function assetTile(a, selected, onPick, content, onDeleted) {
    return h("div", { class: "tile" + (selected ? " sel" : ""), onclick: onPick, title: a.name }, content, h("span", { class: "fn" }, a.name),
      h("button", { class: "btn icon del", title: "Delete file", onclick: async (e) => {
        e.stopPropagation();
        if (!(await confirmBox("Delete file", `Delete ${a.name}?`, "Delete", "Cancel"))) return;
        await A("asset/" + a.id, { method: "DELETE" });
        onDeleted();
        D = await A("data");
        preview();
        draw();
      } }, "✕"));
  }
  draw();
  return root;
}

function branding(body) {
  const b = structuredClone(D.brand);
  body.append(
    h("p", { class: "muted", style: { marginTop: 0 } }, "Applies to the player, projector, leaderboard, host and admin screens. Changes preview here instantly; Save pushes them live to every open screen."),
    brandEditor(b, () => {}),
    h("div", { class: "row", style: { marginTop: "24px" } },
      h("button", { class: "btn primary", onclick: async () => { await A("brand", { method: "POST", body: { brand: b } }); toast("Branding saved and pushed live"); load(); } }, "Save branding"),
      h("button", { class: "btn", onclick: () => load() }, "Discard changes"))
  );
}

/* ---------------- Avatars ---------------- */
function avatars(body) {
  const list = D.assets.filter((a) => a.kind === "avatar");
  body.append(
    h("p", { class: "muted", style: { marginTop: 0 } }, "Players choose one of these when they join. Square images work best (shown as circles). If none are uploaded, players get initials."),
    dropZone("Drop avatar images here or click to upload — select as many as you like", "image/*", "avatar", () => render()),
    h("div", { class: "avs", style: { marginTop: "18px" } }, list.map((a) => h("div", { class: "tile", title: a.name }, h("img", { src: "/asset/" + a.id, alt: "" }),
      h("button", { class: "btn icon del", onclick: async () => { await A("asset/" + a.id, { method: "DELETE" }); D = await A("data"); render(); } }, "✕"))))
  );
}

/* ---------------- Access ---------------- */
function access(body) {
  const ap = h("input", { class: "input", inputmode: "numeric", placeholder: "Leave blank to keep current" });
  const hp = h("input", { class: "input", inputmode: "numeric", placeholder: "Leave blank to keep current" });
  body.append(
    h("div", { class: "card stack", style: { maxWidth: "560px" } },
      h("p", { class: "muted", style: { margin: 0 } }, "PINs are 4–12 digits. The admin PIN also unlocks the host console. Default for both: 691510."),
      h("label", { class: "field" }, h("span", { class: "label" }, "Admin PIN (/admin)"), ap),
      h("label", { class: "field" }, h("span", { class: "label" }, "Host PIN (/host)"), hp),
      h("div", {}, h("button", { class: "btn primary", onclick: async () => {
        try {
          await A("pins", { method: "POST", body: { adminPin: ap.value, hostPin: hp.value } });
          if (ap.value.trim()) localStorage.setItem("quizpin:admin", (PIN = ap.value.trim()));
          toast("PINs updated");
          ap.value = hp.value = "";
        } catch (e) { toast(e.message); }
      } }, "Save PINs")))
  );
}
