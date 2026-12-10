# Live Quiz — Cloudflare Workers

A self-hosted live quiz with a player view, host console, projector view, leaderboard and admin panel. It runs on Cloudflare Workers and Durable Objects, and makes no third-party or AI calls at runtime.

| URL | What it shows |
|---|---|
| `/` | Player join screen for the **active** quiz |
| `/play/<slug>` | Player join screen for a specific quiz |
| `/host` | Host console for the active quiz (PIN) |
| `/projector` | 16:9 projector view of the active quiz (share this into the webinar) |
| `/leaderboard` | Standalone responsive leaderboard (`?n=20` shows the top 20, max 50) |
| `/admin` | Admin panel (PIN). The default PIN for admin and host is **691510** |

Every view also takes `/<slug>` to pin it to a specific quiz.

---

## 1. Register the domain on Cloudflare

1. Cloudflare dashboard → **Domain Registration → Register Domains**, then buy the domain (for example `yourquiz.co.uk`).
2. It lands in your account with DNS already on Cloudflare. Nothing else is needed.

## 2. Put the code on GitHub

```bash
cd live-quiz
git init && git add . && git commit -m "Live quiz"
gh repo create live-quiz --private --source . --push     # or create the repo on github.com and push
```

## 3. Connect Cloudflare to the repo (auto-deploy)

1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository**.
2. Authorise GitHub and pick the `live-quiz` repo.
3. Settings:
   - Project name: `jazzevents` (it must match `name` in `wrangler.jsonc`)
   - Build command: *(leave empty)*
   - Deploy command: `npx wrangler deploy`
   - Root directory: `/`
4. **Save and Deploy.** Every push to `main` redeploys automatically. Quiz data is kept between deploys.

> Durable Objects with SQLite storage run on the Workers Free plan. For an event with 300 players, the **Workers Paid plan ($5/month)** gives comfortable headroom on request limits.

## 4. Attach your domain

Worker → **Settings → Domains & Routes → Add → Custom domain** → enter `quiz.yourdomain.com` (or the bare domain). Cloudflare creates the DNS record and certificate.

Optional: turn off the `*.workers.dev` URL in the same place so only your own domain serves the app.

## 5. First-time setup

1. Open `/admin` and enter PIN 691510.
2. **Access** tab: change both PINs.
3. **Branding**: upload the logo, fonts and colours (hex code, picker or eyedropper), then **Save**.
4. **Branding → Player avatars**: upload the images players can choose from.
5. **Quizzes**: create a quiz, then use **Edit questions → Import CSV** with `seed/techops-xmas-quiz.csv`.
6. (Optional) the two backup questions are in `seed/techops-xmas-backup.csv` — import them into the quiz with **Import CSV** if needed.
7. **Quizzes**: click **Set active**. `/`, `/host`, `/projector` and `/leaderboard` now follow that quiz.

CSV format: `Question,Correct,Timer,A,B,C,D…`. Correct is a letter (`B`), or several letters for multiple-answer questions (`A;C`). Timer is in seconds, or blank for no timer.

## Getting past corporate web filters

New domains are often blocked as "Newly Registered Domain" for roughly 30 days. Do this as soon as the domain is live:

- Submit it for categorisation (Business, or Games/Entertainment) at:
  - Zscaler: https://sitereview.zscaler.com
  - Palo Alto: https://urlfiltering.paloaltonetworks.com
  - Broadcom/Symantec: https://sitereview.bluecoat.com
  - Fortinet: https://www.fortiguard.com/faq/wfratingsubmit
  - Cisco Talos: https://talosintelligence.com/reputation_center
- Give the client's IT the exact hostname to allowlist.
- Fallback: add a second custom domain on an established domain (for example `quiz.eventessentials.net`) to the same Worker. Both hostnames serve the same live data.

If a proxy strips WebSockets, players fall back to polling every 1.5 seconds without anyone noticing.

## Local development

```bash
npm install
npx wrangler dev        # http://localhost:8787
```

## How it fits together

- `src/index.ts`: the Worker routes pages, injects the branding server-side (so there is no flash of the old colours), generates QR codes, and forwards all API and WebSocket traffic to a single Durable Object `QuizHub`.
- `QuizHub` holds everything in its built-in SQLite: branding, PINs, quizzes, questions, players, answers and uploaded files (each up to 1.9 MB).
- `public/` holds plain HTML and JS with no build step: `player`, `host`, `projector`, `leaderboard`, `admin`.
