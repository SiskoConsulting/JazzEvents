export const $ = (s, r = document) => r.querySelector(s);

// Never render empty slots (null/undefined/false) as text like "null"
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const m of ["append", "prepend", "replaceChildren"]) {
    const orig = proto[m];
    proto[m] = function (...nodes) {
      return orig.apply(this, nodes.flat(Infinity).filter((n) => n != null && n !== false));
    };
  }
}

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export async function api(path, { method = "GET", body, pin, raw, headers = {} } = {}) {
  const o = { method, headers: { ...headers } };
  if (pin) o.headers["x-pin"] = pin;
  if (body !== undefined) {
    if (raw) o.body = body;
    else {
      o.headers["content-type"] = "application/json";
      o.body = JSON.stringify(body);
    }
  }
  const r = await fetch(path, o);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(d.error || r.statusText);
    e.status = r.status;
    throw e;
  }
  return d;
}

export function brandCss(b) {
  const c = b.colors;
  const face = b.fontId ? `@font-face{font-family:"BrandFont";src:url("/asset/${b.fontId}");font-display:block}` : "";
  return `${face}:root{--bg:${c.bg};--text:${c.text};--accent:${c.accent};--accent-text:${c.accentText};--correct:${c.correct};--answer:color-mix(in srgb, ${b.answerColor || c.text} ${b.answerAlpha ?? 13}%, transparent);--font:${
    b.fontId ? '"BrandFont",' : ""
  }"Helvetica Neue",Helvetica,Arial,system-ui,sans-serif}`;
}

export function applyBrand(brand) {
  if (!brand) return;
  const css = brand.css || brandCss(brand);
  let st = document.getElementById("brand-style");
  if (!st) document.head.append((st = h("style", { id: "brand-style" })));
  if (st.textContent !== css) st.textContent = css;
}

export function brandBar(brand, ...extra) {
  return h(
    "div",
    { class: "brandbar" },
    brand.logoId ? h("img", { class: "logo", src: "/asset/" + brand.logoId, alt: brand.name }) : h("span", { class: "brandname" }, brand.name),
    brand.tagline ? h("span", { class: "tagline" }, brand.tagline) : null,
    ...extra
  );
}

export function avatarEl(id, name, size = 44) {
  const style = { width: size + "px", height: size + "px", fontSize: Math.round(size * 0.4) + "px" };
  if (id) return h("img", { class: "avatar", src: "/asset/" + id, alt: "", style, loading: "lazy" });
  const ini = (name || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return h("div", { class: "avatar initials", style }, ini);
}

export const LETTERS = "ABCDEFGH";
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** Score with a matching small "POINTS" label, e.g. 12 POINTS */
export const scoreEl = (n, cls = "sc") => h("span", { class: cls }, String(n), h("span", { class: "unit" }, n === 1 ? "POINT" : "POINTS"));
export const slugFromPath = () => decodeURIComponent(location.pathname.split("/")[2] || "");

export function toast(msg, ms = 2600) {
  const t = h("div", { class: "toast" }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

export function confirmBox(title, text, yes = "Yes", no = "No") {
  return new Promise((res) => {
    const close = (v) => {
      back.remove();
      res(v);
    };
    const back = h(
      "div",
      { class: "modal-back", onclick: (e) => e.target === back && close(false) },
      h("div", { class: "modal" }, h("h3", {}, title), h("p", {}, text),
        h("div", { class: "row", style: { justifyContent: "flex-end" } },
          h("button", { class: "btn", onclick: () => close(false) }, no),
          h("button", { class: "btn primary", onclick: () => close(true) }, yes)))
    );
    document.body.append(back);
  });
}

/** Live connection: WebSocket with automatic fallback to HTTP polling (for proxies that block WebSockets). */
export function connect(opts) {
  let ws, pollT, fails = 0, offset = 0;
  const qs = () => new URLSearchParams({ slug: opts.slug || "", role: opts.role, key: opts.key?.() || "", pin: opts.pin?.() || "" });
  const handle = (m) => {
    if (m.t === "state") {
      if (m.state) offset = m.state.now - Date.now();
      opts.onState(m.state, m.me, m.brand);
    } else if (m.t === "active" && (opts.follow || !opts.slug)) location.reload();
  };
  const poll = async () => {
    try {
      handle({ t: "state", ...(await api("/api/state?" + qs())) });
    } catch (e) {
      if (e.status === 403) opts.onAuthFail?.();
    }
  };
  const startPolling = () => {
    if (!pollT) {
      poll();
      pollT = setInterval(poll, 1500);
    }
  };
  const open = () => {
    try {
      ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws?" + qs());
    } catch {
      return startPolling();
    }
    let opened = false;
    const guard = setTimeout(() => !opened && ws.close(), 5000);
    ws.onopen = () => {
      opened = true;
      clearTimeout(guard);
      fails = 0;
      if (pollT) clearInterval(pollT), (pollT = null);
    };
    ws.onmessage = (e) => e.data !== "pong" && handle(JSON.parse(e.data));
    ws.onclose = () => {
      clearTimeout(guard);
      fails++;
      if (fails >= 2) startPolling();
      setTimeout(open, Math.min(15000, 1000 * fails));
    };
  };
  setInterval(() => ws?.readyState === 1 && ws.send("ping"), 25000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && poll());
  open();
  return { refresh: poll, serverNow: () => Date.now() + offset };
}

/** Ticks a countdown element until deadline. Returns stop function. */
export function countdown(el, deadline, serverNow, onEnd) {
  if (!deadline) {
    el.textContent = "";
    return () => {};
  }
  const tick = () => {
    const s = Math.max(0, Math.ceil((deadline - serverNow()) / 1000));
    el.textContent = s;
    el.classList.toggle("low", s <= 5);
    if (s <= 0) {
      clearInterval(t);
      onEnd?.();
    }
  };
  const t = setInterval(tick, 250);
  tick();
  return () => clearInterval(t);
}

export const playerUrl = (slug, active) => location.origin + (active ? "/" : "/play/" + slug);
