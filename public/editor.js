import { h, LETTERS, toast } from "/common.js";

const css = `
.qed { display: flex; flex-direction: column; gap: 14px; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 999px; padding: 3px; gap: 3px; }
.seg button { border: 0; background: none; padding: 8px 16px; border-radius: 999px; font-weight: 800; cursor: pointer; font-size: 14px; color: var(--muted); }
.seg button.on { background: var(--accent); color: var(--accent-text); }
.qed .orow { display: flex; gap: 10px; align-items: center; }
.qed .mark { flex: none; width: 38px; height: 38px; border-radius: 10px; border: 1px solid var(--line); background: none; cursor: pointer; font-weight: 800; color: var(--muted); }
.qed .mark.on { background: var(--correct); border-color: var(--correct); color: #fff; }
.qed .multi .mark { border-radius: 50%; }
.qed .hint { font-size: 13px; color: var(--muted); }
.qed .tim { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.qed .tim input[type=number] { width: 90px; }
.switch { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; font-weight: 700; user-select: none; }
.switch input { appearance: none; width: 42px; height: 24px; border-radius: 99px; background: var(--line); position: relative; cursor: pointer; margin: 0; transition: background .15s; }
.switch input::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: var(--text); transition: left .15s; }
.switch input:checked { background: var(--accent); }
.switch input:checked::after { left: 21px; }
`;
document.head.append(h("style", {}, css));

export function sw(label, checked, onchange) {
  const i = h("input", { type: "checkbox", checked, onchange: (e) => onchange(e.target.checked) });
  return h("label", { class: "switch" }, i, label);
}

/** Interactive question editor. q = {text, options[], correct[], multi, timer} */
export function questionEditor(q, { onSave, onCancel, onDelete, saveLabel = "Save question", extra = [] } = {}) {
  const d = { text: q?.text || "", options: q?.options?.length ? [...q.options] : ["", "", "", ""], correct: [...(q?.correct || [])], multi: !!q?.multi, timer: q?.timer || 0 };
  const root = h("div", { class: "qed" });
  let lastTimer = d.timer || 20;

  function draw() {
    const text = h("textarea", { class: "input", rows: 3, placeholder: "Type the question…", value: d.text, oninput: (e) => (d.text = e.target.value) });
    const opts = h("div", { class: "stack" + (d.multi ? " multi" : "") });
    d.options.forEach((o, i) => {
      const on = d.correct.includes(i);
      opts.append(
        h("div", { class: "orow" },
          h("button", { class: "mark" + (on ? " on" : ""), type: "button", title: "Mark as correct", onclick: () => {
            if (d.multi) d.correct = on ? d.correct.filter((x) => x !== i) : [...d.correct, i];
            else d.correct = [i];
            draw();
          } }, on ? "✓" : LETTERS[i]),
          h("input", { class: "input grow", value: o, placeholder: `Answer ${LETTERS[i]}`, oninput: (e) => (d.options[i] = e.target.value) }),
          d.options.length > 2 ? h("button", { class: "btn icon", type: "button", title: "Remove answer", onclick: () => {
            d.options.splice(i, 1);
            d.correct = d.correct.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x));
            draw();
          } }, "✕") : null)
      );
    });
    const timerOn = d.timer > 0;
    root.replaceChildren(
      text,
      h("div", { class: "row wrap" },
        h("div", { class: "seg" },
          h("button", { type: "button", class: d.multi ? "" : "on", onclick: () => { d.multi = false; d.correct = d.correct.slice(0, 1); draw(); } }, "Single answer"),
          h("button", { type: "button", class: d.multi ? "on" : "", onclick: () => { d.multi = true; draw(); } }, "Multiple answers")),
        h("span", { class: "hint" }, d.multi ? "Players select every correct answer — all must match to score." : "Players pick one answer. Tap a letter to mark it correct.")),
      opts,
      d.options.length < 8 ? h("div", {}, h("button", { class: "btn sm", type: "button", onclick: () => { d.options.push(""); draw(); } }, "+ Add answer")) : null,
      h("div", { class: "tim" },
        sw("Countdown timer", timerOn, (v) => { d.timer = v ? lastTimer : 0; draw(); }),
        timerOn ? h("input", { class: "input", type: "number", min: 5, max: 600, value: d.timer, oninput: (e) => (d.timer = lastTimer = Math.max(0, parseInt(e.target.value) || 0)) }) : null,
        timerOn ? h("span", { class: "hint" }, "seconds") : null),
      h("div", { class: "row wrap" },
        h("button", { class: "btn primary", type: "button", onclick: save }, saveLabel),
        onCancel ? h("button", { class: "btn", type: "button", onclick: onCancel }, "Cancel") : null,
        ...extra.map((x) => h("button", { class: "btn", type: "button", onclick: () => x.onclick(collect()) }, x.label)),
        h("span", { class: "grow" }),
        onDelete ? h("button", { class: "btn danger", type: "button", onclick: onDelete }, "Delete") : null)
    );
  }
  function collect() {
    return { ...q, text: d.text.trim(), options: d.options.map((o) => o.trim()), correct: d.correct, multi: d.multi, timer: d.timer };
  }
  async function save() {
    const c = collect();
    if (!c.text) return toast("Add the question text");
    if (c.options.some((o) => !o)) return toast("Fill in or remove empty answers");
    if (!c.correct.length) return toast("Mark the correct answer");
    try {
      await onSave(c);
    } catch (e) {
      toast(e.message);
    }
  }
  draw();
  return root;
}
