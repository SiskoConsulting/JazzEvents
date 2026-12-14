import { DurableObject } from "cloudflare:workers";
import qrcode from "qrcode-generator";

type Env = { HUB: DurableObjectNamespace; ASSETS: Fetcher };

const DEFAULT_PIN = "691510";
const MAX_ASSET = 1_900_000; // Durable Object SQLite value limit is 2MB
const DEFAULT_BRAND = {
  name: "Live Quiz",
  tagline: "INTERACTIVE",
  logoId: "",
  fontId: "",
  colors: { bg: "#762B69", text: "#F7F1E8", accent: "#0B2B8F", accentText: "#FFFFFF", correct: "#8BC34A" },
  answerColor: "", // "" = base colour (tint of the text colour)
  answerAlpha: 13, // 0–100 % strength of the answer box fill
};
const COLOR_KEYS = ["bg", "text", "accent", "accentText", "correct"] as const;

const PAGES: [RegExp, string][] = [
  [/^\/$/, "player.html"],
  [/^\/play\/([\w-]+)\/?$/, "player.html"],
  [/^\/host\/?$/, "host.html"],
  [/^\/host\/([\w-]+)\/?$/, "host.html"],
  [/^\/admin\/?$/, "admin.html"],
  [/^\/projector\/?$/, "projector.html"],
  [/^\/projector\/([\w-]+)\/?$/, "projector.html"],
  [/^\/leaderboard\/?$/, "leaderboard.html"],
  [/^\/leaderboard\/([\w-]+)\/?$/, "leaderboard.html"],
];

const json = (d: unknown, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const err = (m: string, s = 400) => json({ error: m }, s);
const hub = (env: Env) => env.HUB.get(env.HUB.idFromName("main")) as any;
const uid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);
const safeJson = (d: unknown) => JSON.stringify(d).replace(/</g, "\\u003c");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function cleanBrand(b: any, base: any = DEFAULT_BRAND) {
  const src = b && typeof b === "object" ? b : {};
  const colors: any = {};
  for (const k of COLOR_KEYS) {
    const v = src.colors?.[k];
    colors[k] = typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : base.colors[k];
  }
  const id = (v: any, d: string) => (typeof v === "string" && /^[\w-]*$/.test(v) ? v : d);
  return {
    name: typeof src.name === "string" ? src.name.slice(0, 60) : base.name,
    tagline: typeof src.tagline === "string" ? src.tagline.slice(0, 40) : base.tagline,
    logoId: id(src.logoId, base.logoId),
    fontId: id(src.fontId, base.fontId),
    colors,
    answerColor: typeof src.answerColor === "string" && (src.answerColor === "" || /^#[0-9a-f]{6}$/i.test(src.answerColor)) ? src.answerColor : base.answerColor ?? "",
    answerAlpha: Number.isFinite(+src.answerAlpha) && src.answerAlpha !== "" && src.answerAlpha != null ? Math.max(0, Math.min(100, Math.round(+src.answerAlpha))) : base.answerAlpha ?? 13,
  };
}

export function brandCss(b: any) {
  const c = b.colors;
  const face = b.fontId ? `@font-face{font-family:"BrandFont";src:url("/asset/${b.fontId}");font-display:block}` : "";
  return `${face}:root{--bg:${c.bg};--text:${c.text};--accent:${c.accent};--accent-text:${c.accentText};--correct:${c.correct};--answer:color-mix(in srgb, ${b.answerColor || c.text} ${b.answerAlpha ?? 13}%, transparent);--font:${
    b.fontId ? '"BrandFont",' : ""
  }"Helvetica Neue",Helvetica,Arial,system-ui,sans-serif}`;
}

function qrSvg(text: string) {
  const qr = (qrcode as any)(0, "M");
  qr.addData(text.slice(0, 500));
  qr.make();
  return new Response(qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true }), {
    headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" },
  });
}

async function page(req: Request, env: Env, file: string, slug: string) {
  const boot = await (await hub(env).fetch(new Request("https://hub/internal/boot?slug=" + encodeURIComponent(slug)))).json();
  const res = await env.ASSETS.fetch(new Request(new URL("/" + file, req.url)));
  const b = boot.brand;
  const head =
    (b.fontId ? `<link rel="preload" href="/asset/${b.fontId}" as="font" crossorigin>` : "") +
    `<style id="brand-style">${b.css}</style><script>window.BOOT=${safeJson(boot)}</script>`;
  const title = esc((boot.quiz?.title ? boot.quiz.title + " · " : "") + b.name);
  return new HTMLRewriter()
    .on("head", { element: (e) => void e.append(head, { html: true }) })
    .on("title", { element: (e) => void e.setInnerContent(title, { html: true }) })
    .transform(new Response(res.body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }));
}

export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p.startsWith("/api/") || p === "/ws" || p.startsWith("/asset/")) return hub(env).fetch(req);
    if (p === "/qr.svg") return qrSvg(url.searchParams.get("d") || url.origin);
    for (const [re, file] of PAGES) {
      const m = p.match(re);
      if (m) return page(req, env, file, m[1] || "");
    }
    if (p.endsWith(".html")) return new Response("Not found", { status: 404 });
    const r = await env.ASSETS.fetch(req);
    return r.status === 404 ? new Response("Not found", { status: 404 }) : r;
  },
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, kind TEXT, name TEXT, mime TEXT, size INTEGER, data BLOB, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS bank(id TEXT PRIMARY KEY, text TEXT, options TEXT, correct TEXT, multi INTEGER, timer INTEGER, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS quizzes(id TEXT PRIMARY KEY, slug TEXT UNIQUE, title TEXT, points INTEGER, brand TEXT, live TEXT, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS questions(id TEXT PRIMARY KEY, quiz_id TEXT, pos REAL, text TEXT, options TEXT, correct TEXT, multi INTEGER, timer INTEGER)`,
  `CREATE TABLE IF NOT EXISTS players(quiz_id TEXT, key TEXT, name TEXT, avatar TEXT, score INTEGER DEFAULT 0, joined INTEGER, PRIMARY KEY(quiz_id, key))`,
  `CREATE TABLE IF NOT EXISTS answers(quiz_id TEXT, qid TEXT, key TEXT, choice TEXT, correct INTEGER, at INTEGER, PRIMARY KEY(quiz_id, qid, key))`,
  `CREATE INDEX IF NOT EXISTS q_quiz ON questions(quiz_id, pos)`,
];

const FRESH_LIVE = () => ({ stage: "lobby", idx: 0, deadline: null as number | null, prev: null as string | null, shown: [] as string[], revealed: [] as string[] });

function cleanQ(b: any) {
  const text = String(b?.text ?? "").trim().slice(0, 600);
  const options: string[] = (Array.isArray(b?.options) ? b.options : []).map((o: any) => String(o ?? "").trim().slice(0, 200)).slice(0, 8);
  const multi = !!b?.multi;
  let correct: number[] = [...new Set<number>((Array.isArray(b?.correct) ? b.correct : []).map(Number))].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < options.length
  );
  if (!multi) correct = correct.slice(0, 1);
  const timer = Math.max(0, Math.min(600, parseInt(b?.timer) || 0));
  if (!text) throw new Error("Question text is required");
  if (options.length < 2) throw new Error("Add at least two answers");
  if (options.some((o) => !o)) throw new Error("Answers can't be blank");
  if (!correct.length) throw new Error("Mark the correct answer");
  return { text, options, correct: correct.sort((a, b) => a - b), multi, timer };
}

const qrow = (r: any) =>
  r && { id: r.id, pos: r.pos, text: r.text, options: JSON.parse(r.options), correct: JSON.parse(r.correct), multi: !!r.multi, timer: r.timer || 0 };

export class QuizHub extends DurableObject<Env> {
  sql: SqlStorage;
  timers = new Map<string, any>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const s of SCHEMA) this.sql.exec(s);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  all(q: string, ...a: any[]): any[] {
    return this.sql.exec(q, ...a).toArray();
  }
  get(q: string, ...a: any[]): any {
    return this.all(q, ...a)[0] ?? null;
  }
  run(q: string, ...a: any[]) {
    this.sql.exec(q, ...a);
  }
  kget(k: string) {
    const r = this.get("SELECT v FROM kv WHERE k=?", k);
    return r ? JSON.parse(r.v) : null;
  }
  kset(k: string, v: unknown) {
    this.run("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, JSON.stringify(v));
  }

  // ---------- quizzes ----------
  quizRow(r: any) {
    if (!r) return null;
    const live = r.live ? JSON.parse(r.live) : FRESH_LIVE();
    if (live.stage === "ready") live.stage = "question"; // legacy "Get ready" holding screen no longer exists
    if (live.prev === "ready") live.prev = "question";
    return { ...r, brand: r.brand ? JSON.parse(r.brand) : null, live };
  }
  quizBySlug(s: string) {
    return this.quizRow(this.get("SELECT * FROM quizzes WHERE slug=?", s));
  }
  quizById(id: string) {
    return this.quizRow(this.get("SELECT * FROM quizzes WHERE id=?", id));
  }
  resolve(slug: string) {
    if (slug) return this.quizBySlug(slug);
    const a = this.kget("active");
    if (a) {
      const q = this.quizById(a);
      if (q) return q;
    }
    const rows = this.all("SELECT * FROM quizzes LIMIT 2");
    return rows.length === 1 ? this.quizRow(rows[0]) : null;
  }
  questions(quizId: string) {
    return this.all("SELECT * FROM questions WHERE quiz_id=? ORDER BY pos", quizId).map(qrow);
  }
  saveLive(q: any) {
    this.run("UPDATE quizzes SET live=? WHERE id=?", JSON.stringify(q.live), q.id);
  }
  globalBrand() {
    return cleanBrand(this.kget("brand") || {});
  }
  brand(q: any) {
    const g = this.globalBrand();
    const b = q?.brand ? cleanBrand(q.brand, g) : g;
    return { ...b, css: brandCss(b) };
  }
  pinOk(role: string, pin: any) {
    const admin = this.kget("adminPin") || DEFAULT_PIN;
    const host = this.kget("hostPin") || DEFAULT_PIN;
    if (typeof pin !== "string" || !pin) return false;
    return role === "admin" ? pin === admin : pin === host || pin === admin;
  }

  // ---------- state ----------
  ranked(quizId: string, limit: number) {
    const rows = this.all("SELECT name, avatar, score FROM players WHERE quiz_id=? ORDER BY score DESC, joined ASC LIMIT ?", quizId, limit);
    let rank = 0,
      prev: number | null = null;
    rows.forEach((r, i) => {
      if (r.score !== prev) {
        rank = i + 1;
        prev = r.score;
      }
      r.rank = rank;
    });
    return rows;
  }

  state(q: any, role: string, qs = this.questions(q.id)) {
    const L = q.live;
    const cur = qs[L.idx] || null;
    const players = this.get("SELECT COUNT(*) n FROM players WHERE quiz_id=?", q.id).n;
    // One answer per player per question (enforced by the answers primary key); count only players still in the quiz
    const answered = cur
      ? this.get("SELECT COUNT(*) n FROM answers a JOIN players p ON p.quiz_id=a.quiz_id AND p.key=a.key WHERE a.quiz_id=? AND a.qid=?", q.id, cur.id).n
      : 0;
    const showQ = cur && (L.stage === "question" || L.stage === "reveal" || (L.stage === "leaderboard" && (L.prev === "question" || L.prev === "reveal")));
    let reveal = null;
    if (cur && (L.stage === "reveal" || role === "host")) {
      const counts = cur.options.map(() => 0);
      for (const a of this.all("SELECT choice FROM answers WHERE quiz_id=? AND qid=?", q.id, cur.id))
        for (const i of JSON.parse(a.choice)) if (counts[i] !== undefined) counts[i]++;
      reveal = { correct: L.stage === "reveal" || role === "host" ? cur.correct : [], counts };
      if (L.stage !== "reveal" && role !== "host") reveal = null;
    }
    const s: any = {
      quiz: { id: q.id, slug: q.slug, title: q.title, total: qs.length, points: q.points, active: this.resolve("")?.id === q.id },
      brand: this.brand(q),
      stage: L.stage,
      idx: L.idx,
      deadline: L.deadline,
      now: Date.now(),
      question: showQ ? { id: cur.id, text: cur.text, options: cur.options, multi: cur.multi, timer: cur.timer } : null,
      reveal: L.stage === "reveal" ? reveal : null,
      players,
      answered,
      top: this.ranked(q.id, 50),
      recent: this.all("SELECT name, avatar FROM players WHERE quiz_id=? ORDER BY joined DESC LIMIT 40", q.id),
    };
    if (role === "host") {
      s.questions = qs;
      s.shown = L.shown || [];
      s.revealed = L.revealed || [];
      s.counts = reveal?.counts || null;
      s.roster = this.all(
        `SELECT p.key, p.name, p.avatar, p.score,
          EXISTS(SELECT 1 FROM answers a WHERE a.quiz_id=p.quiz_id AND a.key=p.key AND a.qid=?) answered
         FROM players p WHERE p.quiz_id=? ORDER BY p.score DESC, p.joined ASC`,
        cur?.id || "",
        q.id
      );
    }
    return s;
  }

  me(q: any, key: string, cur: any) {
    if (!key) return null;
    const p = this.get("SELECT name, avatar, score FROM players WHERE quiz_id=? AND key=?", q.id, key);
    if (!p) return null;
    p.rank = this.get("SELECT COUNT(*)+1 r FROM players WHERE quiz_id=? AND score>?", q.id, p.score).r;
    p.answer = null;
    p.correct = null;
    if (cur) {
      const a = this.get("SELECT choice, correct FROM answers WHERE quiz_id=? AND qid=? AND key=?", q.id, cur.id, key);
      if (a) {
        p.answer = JSON.parse(a.choice);
        p.correct = q.live.stage === "reveal" ? !!a.correct : null;
      }
    }
    return p;
  }

  boot(slug: string) {
    const q = this.resolve(slug);
    return { brand: this.brand(q), quiz: q ? { slug: q.slug, title: q.title } : null, explicit: !!slug };
  }

  broadcast(q: any, playersToo = true) {
    const qs = this.questions(q.id);
    const cur = qs[q.live.idx] || null;
    let pub: string | null = null,
      host: string | null = null;
    for (const ws of this.ctx.getWebSockets("q:" + q.id)) {
      const at = (ws.deserializeAttachment() as any) || {};
      try {
        if (at.role === "host") ws.send((host ??= JSON.stringify({ t: "state", state: this.state(q, "host", qs) })));
        else {
          pub ??= JSON.stringify(this.state(q, "screen", qs));
          if (at.role === "player") {
            if (playersToo) ws.send(`{"t":"state","me":${JSON.stringify(this.me(q, at.key, cur))},"state":${pub}}`);
          } else ws.send(`{"t":"state","state":${pub}}`);
        }
      } catch {}
    }
  }
  soon(q: any) {
    if (this.timers.has(q.id)) return;
    this.timers.set(
      q.id,
      setTimeout(() => {
        this.timers.delete(q.id);
        const fresh = this.quizById(q.id);
        if (fresh) this.broadcast(fresh, false);
      }, 300)
    );
  }
  notifyAll(msg: unknown) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(s);
      } catch {}
    }
  }
  refreshAll() {
    for (const r of this.all("SELECT * FROM quizzes")) this.broadcast(this.quizRow(r), true);
  }

  // ---------- websockets ----------
  webSocketMessage() {}
  webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {}
  }
  connect(req: Request, url: URL) {
    if (req.headers.get("Upgrade") !== "websocket") return err("Expected websocket", 426);
    const role = url.searchParams.get("role") || "screen";
    if (role === "host" && !this.pinOk("host", url.searchParams.get("pin"))) return err("PIN required", 403);
    const q = this.resolve(url.searchParams.get("slug") || "");
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [q ? "q:" + q.id : "none"]);
    const key = url.searchParams.get("key") || "";
    server.serializeAttachment({ role, key });
    if (q) {
      const qs = this.questions(q.id);
      const msg: any = { t: "state", state: this.state(q, role === "host" ? "host" : "screen", qs) };
      if (role === "player") msg.me = this.me(q, key, qs[q.live.idx]);
      server.send(JSON.stringify(msg));
    } else server.send(JSON.stringify({ t: "state", state: null, brand: this.brand(null) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- player ----------
  join(q: any, b: any) {
    const key = String(b.key || "");
    if (!/^[\w-]{8,64}$/.test(key)) return err("Invalid session");
    const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 24);
    if (!name) return err("Enter a display name");
    const av = String(b.avatar || "");
    const avatar = av && this.get("SELECT 1 FROM assets WHERE id=? AND kind='avatar'", av) ? av : "";
    this.run(
      `INSERT INTO players(quiz_id,key,name,avatar,score,joined) VALUES(?,?,?,?,0,?)
       ON CONFLICT(quiz_id,key) DO UPDATE SET name=excluded.name, avatar=excluded.avatar`,
      q.id, key, name, avatar, Date.now()
    );
    this.soon(q);
    return json({ ok: true, me: this.me(q, key, this.questions(q.id)[q.live.idx]) });
  }

  answer(q: any, b: any) {
    const L = q.live;
    if (L.stage !== "question") return err("Answers are closed", 409);
    const cur = this.questions(q.id)[L.idx];
    if (!cur || b.qid !== cur.id) return err("That question has closed", 409);
    if (L.deadline && Date.now() > L.deadline + 1500) return err("Time's up", 409);
    const key = String(b.key || "");
    if (!this.get("SELECT 1 FROM players WHERE quiz_id=? AND key=?", q.id, key)) return err("Please join again", 404);
    let choice = [...new Set<number>((Array.isArray(b.choice) ? b.choice : []).map(Number))].filter(
      (i) => Number.isInteger(i) && i >= 0 && i < cur.options.length
    );
    if (!cur.multi) choice = choice.slice(0, 1);
    if (!choice.length) return err("Pick an answer");
    this.run("INSERT OR IGNORE INTO answers(quiz_id,qid,key,choice,correct,at) VALUES(?,?,?,?,NULL,?)", q.id, cur.id, key, JSON.stringify(choice.sort((a, b) => a - b)), Date.now());
    this.soon(q);
    return json({ ok: true, me: this.me(q, key, cur) });
  }

  // ---------- host ----------
  score(q: any, cur: any) {
    const want = JSON.stringify(cur.correct);
    for (const a of this.all("SELECT key, choice FROM answers WHERE quiz_id=? AND qid=?", q.id, cur.id)) {
      const ok = JSON.stringify(JSON.parse(a.choice).sort((x: number, y: number) => x - y)) === want ? 1 : 0;
      this.run("UPDATE answers SET correct=? WHERE quiz_id=? AND qid=? AND key=?", ok, q.id, cur.id, a.key);
    }
    this.run(
      `UPDATE players SET score = ? * (SELECT COUNT(*) FROM answers a WHERE a.quiz_id=players.quiz_id AND a.key=players.key AND a.correct=1) WHERE quiz_id=?`,
      q.points || 1, q.id
    );
  }

  hostAction(q: any, action: string, b: any) {
    const L = q.live;
    L.shown ||= [];
    L.revealed ||= [];
    const qs = this.questions(q.id);
    const cur = qs[L.idx];
    const n = qs.length;
    // Show question i to the audience straight away (answers open). Points are only ever awarded by a reveal.
    const showQ = (i: number) => {
      const qq = qs[i];
      L.idx = i;
      L.stage = "question";
      L.prev = null;
      L.deadline = qq.timer ? Date.now() + qq.timer * 1000 : null;
      if (!L.shown.includes(qq.id)) L.shown.push(qq.id);
    };
    // Show question i with its answer revealed (answers closed, points awarded).
    const revealQ = (i: number) => {
      const qq = qs[i];
      L.idx = i;
      this.score(q, qq);
      L.stage = "reveal";
      L.prev = null;
      L.deadline = null;
      if (!L.shown.includes(qq.id)) L.shown.push(qq.id);
      if (!L.revealed.includes(qq.id)) L.revealed.push(qq.id);
    };
    const idxArg = () => {
      const i = parseInt(b.idx);
      if (!(i >= 0 && i < n)) throw new Error("No such question");
      return i;
    };
    if (!n && !["lobby", "reset", "kick", "leaderboard", "back", "end"].includes(action)) return err("This quiz has no questions");
    switch (action) {
      case "lobby":
        L.stage = "lobby";
        L.deadline = null;
        L.prev = null;
        break;
      // ----- Questions -----
      case "start":
        showQ(0);
        break;
      case "next":
        if (L.stage === "lobby") showQ(0);
        else if (L.idx + 1 >= n) return err("That was the last question");
        else showQ(L.idx + 1);
        break;
      case "goto":
      case "show":
        showQ(action === "show" ? L.idx : idxArg());
        break;
      case "continue": {
        const i = qs.findIndex((x: any) => !L.shown.includes(x.id));
        if (i < 0) return err("Every question has already been shown");
        showQ(i);
        break;
      }
      // ----- Answers -----
      case "reveal":
        revealQ(L.idx);
        break;
      case "answers-start":
        revealQ(0);
        break;
      case "next-answer":
        if (L.stage === "lobby" || L.stage === "ended") revealQ(0);
        else if (L.idx + 1 >= n) return err("That was the last question");
        else revealQ(L.idx + 1);
        break;
      case "goto-answer":
        revealQ(idxArg());
        break;
      case "leaderboard":
        if (L.stage !== "leaderboard") L.prev = L.stage;
        L.stage = "leaderboard";
        break;
      case "back":
        L.stage = L.prev && L.prev !== "leaderboard" ? L.prev : "lobby";
        L.prev = null;
        break;
      case "end":
        L.stage = "ended";
        L.deadline = null;
        break;
      case "reset":
        this.run("DELETE FROM answers WHERE quiz_id=?", q.id);
        this.run("DELETE FROM players WHERE quiz_id=?", q.id);
        q.live = FRESH_LIVE();
        this.saveLive(q);
        this.broadcast(q, true);
        return json({ ok: true, state: this.state(q, "host") });
      case "kick":
        this.run("DELETE FROM answers WHERE quiz_id=? AND key=?", q.id, String(b.key));
        this.run("DELETE FROM players WHERE quiz_id=? AND key=?", q.id, String(b.key));
        break;
      case "edit": {
        const row = this.get("SELECT id FROM questions WHERE id=? AND quiz_id=?", String(b.id), q.id);
        if (!row) return err("Question not found", 404);
        const c = cleanQ(b);
        this.run("UPDATE questions SET text=?, options=?, correct=?, multi=?, timer=? WHERE id=?", c.text, JSON.stringify(c.options), JSON.stringify(c.correct), c.multi ? 1 : 0, c.timer, row.id);
        if (cur && cur.id === row.id && L.stage === "reveal") this.score(q, { ...cur, ...c });
        break;
      }
      default:
        return err("Unknown action", 404);
    }
    q.live = L;
    this.saveLive(q);
    this.broadcast(q, true);
    return json({ ok: true, state: this.state(q, "host") });
  }

  // ---------- admin ----------
  adminData() {
    return {
      brand: this.globalBrand(),
      active: this.kget("active"),
      quizzes: this.all("SELECT * FROM quizzes ORDER BY created DESC").map((r) => {
        const q = this.quizRow(r);
        return {
          id: q.id, slug: q.slug, title: q.title, points: q.points, brand: q.brand, stage: q.live.stage,
          questions: this.get("SELECT COUNT(*) n FROM questions WHERE quiz_id=?", q.id).n,
          players: this.get("SELECT COUNT(*) n FROM players WHERE quiz_id=?", q.id).n,
        };
      }),
      assets: this.all("SELECT id, kind, name, mime, size FROM assets ORDER BY created"),
    };
  }

  async admin(req: Request, path: string, url: URL) {
    const m = req.method;
    const body = m === "POST" || m === "PATCH" ? await req.json().catch(() => ({})) : {};
    let r: RegExpMatchArray | null;

    if (path === "data" && m === "GET") return json(this.adminData());
    if (path === "brand" && m === "POST") {
      this.kset("brand", cleanBrand(body.brand));
      this.refreshAll();
      return json({ ok: true });
    }
    if (path === "pins" && m === "POST") {
      for (const k of ["adminPin", "hostPin"]) {
        const v = String(body[k] ?? "").trim();
        if (v && !/^\d{4,12}$/.test(v)) return err("PINs must be 4–12 digits");
        if (v) this.kset(k, v);
      }
      return json({ ok: true });
    }
    if (path === "asset" && m === "PUT") {
      const kind = url.searchParams.get("kind") || "";
      if (!["logo", "font", "avatar"].includes(kind)) return err("Bad kind");
      const name = (url.searchParams.get("name") || "file").slice(0, 120);
      const data = await req.arrayBuffer();
      if (!data.byteLength) return err("Empty file");
      if (data.byteLength > MAX_ASSET) return err(`${name} is over 1.9 MB`);
      const ext = name.split(".").pop()!.toLowerCase();
      const mime =
        ({ woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" } as any)[ext] ||
        req.headers.get("content-type") || "application/octet-stream";
      if (kind === "font" && !mime.startsWith("font/")) return err("Fonts must be .woff2, .woff, .ttf or .otf");
      if (kind !== "font" && !mime.startsWith("image/")) return err("Images must be PNG, JPG, SVG, GIF or WebP");
      const id = uid();
      this.run("INSERT INTO assets(id,kind,name,mime,size,data,created) VALUES(?,?,?,?,?,?,?)", id, kind, name, mime, data.byteLength, data, Date.now());
      return json({ id, kind, name, mime, size: data.byteLength });
    }
    if ((r = path.match(/^asset\/([\w-]+)$/)) && m === "DELETE") {
      this.run("DELETE FROM assets WHERE id=?", r[1]);
      return json({ ok: true });
    }
    if (path === "quiz" && m === "POST") {
      const title = String(body.title || "").trim().slice(0, 80) || "New quiz";
      const slug =
        (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "quiz") + "-" + Math.random().toString(36).slice(2, 6);
      const id = uid();
      this.run("INSERT INTO quizzes(id,slug,title,points,brand,live,created) VALUES(?,?,?,?,NULL,?,?)", id, slug, title, 1, JSON.stringify(FRESH_LIVE()), Date.now());
      if (this.all("SELECT id FROM quizzes").length === 1) this.notifyAll({ t: "active" });
      return json({ id, slug });
    }
    if ((r = path.match(/^quiz\/([\w-]+)$/))) {
      const q = this.quizById(r[1]);
      if (!q) return err("Quiz not found", 404);
      if (m === "PATCH") {
        const title = body.title !== undefined ? String(body.title).trim().slice(0, 80) || q.title : q.title;
        const points = body.points !== undefined ? Math.max(1, Math.min(1000, parseInt(body.points) || 1)) : q.points;
        const brand = body.brand === undefined ? q.brand : body.brand ? cleanBrand(body.brand, this.globalBrand()) : null;
        this.run("UPDATE quizzes SET title=?, points=?, brand=? WHERE id=?", title, points, brand ? JSON.stringify(brand) : null, q.id);
        this.broadcast(this.quizById(q.id), true);
        return json({ ok: true });
      }
      if (m === "DELETE") {
        if (this.kget("active") === q.id) return err("Set another quiz active before deleting this one", 409);
        for (const t of ["questions", "players", "answers"]) this.run(`DELETE FROM ${t} WHERE quiz_id=?`, q.id);
        this.run("DELETE FROM quizzes WHERE id=?", q.id);
        this.notifyAll({ t: "active" });
        return json({ ok: true });
      }
    }
    if (path === "active" && m === "POST") {
      const id = String(body.id || "");
      if (id && !this.quizById(id)) return err("Quiz not found", 404);
      this.kset("active", id || null);
      this.notifyAll({ t: "active" });
      return json({ ok: true });
    }
    if ((r = path.match(/^quiz\/([\w-]+)\/questions$/))) {
      const q = this.quizById(r[1]);
      if (!q) return err("Quiz not found", 404);
      if (m === "GET") return json(this.questions(q.id));
      if (m === "POST") {
        const list = Array.isArray(body.questions) ? body.questions : [body];
        let pos = (this.get("SELECT MAX(pos) p FROM questions WHERE quiz_id=?", q.id).p ?? -1) + 1;
        const ids: string[] = [];
        for (const item of list) {
          const c = cleanQ(item);
          if (item.id && this.get("SELECT 1 FROM questions WHERE id=? AND quiz_id=?", item.id, q.id)) {
            this.run("UPDATE questions SET text=?, options=?, correct=?, multi=?, timer=? WHERE id=?", c.text, JSON.stringify(c.options), JSON.stringify(c.correct), c.multi ? 1 : 0, c.timer, item.id);
            ids.push(item.id);
          } else {
            const id = uid();
            this.run("INSERT INTO questions(id,quiz_id,pos,text,options,correct,multi,timer) VALUES(?,?,?,?,?,?,?,?)", id, q.id, pos++, c.text, JSON.stringify(c.options), JSON.stringify(c.correct), c.multi ? 1 : 0, c.timer);
            ids.push(id);
          }
        }
        this.broadcast(q, true);
        return json({ ok: true, ids });
      }
    }
    if ((r = path.match(/^quiz\/([\w-]+)\/order$/)) && m === "POST") {
      (body.ids || []).forEach((id: string, i: number) => this.run("UPDATE questions SET pos=? WHERE id=? AND quiz_id=?", i, String(id), r![1]));
      const q = this.quizById(r[1]);
      if (q) this.broadcast(q, true);
      return json({ ok: true });
    }
    if ((r = path.match(/^question\/([\w-]+)$/)) && m === "DELETE") {
      const row = this.get("SELECT quiz_id FROM questions WHERE id=?", r[1]);
      this.run("DELETE FROM questions WHERE id=?", r[1]);
      this.run("DELETE FROM answers WHERE qid=?", r[1]);
      if (row) {
        const q = this.quizById(row.quiz_id);
        const n = this.get("SELECT COUNT(*) n FROM questions WHERE quiz_id=?", q.id).n;
        if (q.live.idx >= n) {
          q.live.idx = Math.max(0, n - 1);
          this.saveLive(q);
        }
        this.broadcast(q, true);
      }
      return json({ ok: true });
    }
    return err("Not found", 404);
  }

  // ---------- router ----------
  async fetch(req: Request) {
    const url = new URL(req.url);
    const p = url.pathname;
    const m = req.method;
    try {
      if (p === "/internal/boot") return json(this.boot(url.searchParams.get("slug") || ""));
      if (p === "/ws") return this.connect(req, url);
      if (p.startsWith("/asset/")) {
        const a = this.get("SELECT mime, data FROM assets WHERE id=?", p.slice(7));
        if (!a) return new Response("Not found", { status: 404 });
        return new Response(a.data, { headers: { "content-type": a.mime, "cache-control": "public, max-age=31536000, immutable" } });
      }
      if (p === "/api/avatars") return json(this.all("SELECT id, name FROM assets WHERE kind='avatar' ORDER BY created"));
      if (p === "/api/pin" && m === "POST") {
        const b: any = await req.json().catch(() => ({}));
        return json({ ok: this.pinOk(b.role, b.pin) });
      }
      if (p === "/api/state") {
        const role = url.searchParams.get("role") || "screen";
        if (role === "host" && !this.pinOk("host", url.searchParams.get("pin") || req.headers.get("x-pin"))) return err("PIN required", 403);
        const q = this.resolve(url.searchParams.get("slug") || "");
        if (!q) return json({ state: null, brand: this.brand(null) });
        const qs = this.questions(q.id);
        const out: any = { state: this.state(q, role === "host" ? "host" : "screen", qs) };
        if (role === "player") out.me = this.me(q, url.searchParams.get("key") || "", qs[q.live.idx]);
        return json(out);
      }
      let r = p.match(/^\/api\/play\/(join|answer)$/);
      if (r && m === "POST") {
        const b: any = await req.json().catch(() => ({}));
        const q = this.resolve(String(b.slug || ""));
        if (!q) return err("No quiz is open right now", 404);
        return r[1] === "join" ? this.join(q, b) : this.answer(q, b);
      }
      r = p.match(/^\/api\/host\/([\w-]+)$/);
      if (r && m === "POST") {
        if (!this.pinOk("host", req.headers.get("x-pin"))) return err("PIN required", 403);
        const b: any = await req.json().catch(() => ({}));
        const q = this.resolve(String(b.slug || ""));
        if (!q) return err("Quiz not found", 404);
        return this.hostAction(q, r[1], b);
      }
      if (p.startsWith("/api/admin/")) {
        if (!this.pinOk("admin", req.headers.get("x-pin"))) return err("PIN required", 403);
        return await this.admin(req, p.slice(11), url);
      }
      return err("Not found", 404);
    } catch (e: any) {
      return err(e?.message || "Server error", 400);
    }
  }
}
