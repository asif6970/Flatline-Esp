const express = require("express");
const crypto = require("crypto");
const { Pool } = require("pg");

const {
  DATABASE_URL, ADMIN_PASSWORD, SMS_SECRET,
  BKASH_NUMBER = "01XXXXXXXXX", NAGAD_NUMBER = "01XXXXXXXXX", PORT = 3000
} = process.env;
if (!DATABASE_URL || !ADMIN_PASSWORD || !SMS_SECRET) {
  console.error("Set DATABASE_URL, ADMIN_PASSWORD and SMS_SECRET");
  process.exit(1);
}
const SLOTS = 60, FEE = 100;
const TIMES = ["3 PM","4 PM","5 PM","6 PM","7 PM","8 PM","9 PM","10 PM","11 PM","12 AM (midnight)"];
const db = new Pool({ connectionString: DATABASE_URL });
const app = express();
app.use(express.json(), express.urlencoded({ extended: false }));

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const wrap = fn => (req, res, next) => fn(req, res).catch(next);

const page = body => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Flatline tournament</title>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Barlow:wght@400;600&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:16px/1.5 Barlow,sans-serif}
main{max-width:560px;margin:auto;padding:20px}
h1,h2{font-family:'Barlow Condensed',sans-serif;text-transform:uppercase;line-height:1;margin:24px 0 8px}
h1{font-size:64px}h2{font-size:30px}
svg{width:100%;height:48px}
label{display:block;margin-top:12px;font-weight:600}
input,select{width:100%;padding:12px;background:#fff;color:#000;border:2px solid #fff;font:inherit}
input:focus,select:focus,button:focus{outline:3px solid #f00}
button{width:100%;margin-top:20px;padding:14px;background:#f00;color:#fff;border:0;font:800 22px 'Barlow Condensed',sans-serif;cursor:pointer}
.row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.pay{border:2px solid #f00;padding:12px}
table{border-collapse:collapse;width:100%}td{border:1px solid #fff;padding:6px;vertical-align:top}
td button{margin:4px 0;padding:6px;font-size:16px}
</style></head><body><main>
<svg viewBox="0 0 400 48" preserveAspectRatio="none" aria-hidden="true"><path d="M0 24H130l12-10 14 28 16-40 16 34 10-12H400" fill="none" stroke="#f00" stroke-width="3"/></svg>
${body}</main></body></html>`;

const message = (title, text) => page(`<h2>${title}</h2><p>${text}</p><p><a style="color:#fff" href="/">Back</a></p>`);

const taken = async () =>
  Number((await db.query("SELECT count(*) FROM teams WHERE status<>'rejected'")).rows[0].count);

// Confirm a team when its transaction ID and method match a received SMS
const match = async () => {
  await db.query(`UPDATE teams t SET status='confirmed' FROM payments p
  WHERE t.trx=p.trx AND t.method=p.method AND p.amount>=${FEE} AND t.status='pending'`);
};

app.get("/", wrap(async (req, res) => {
  const left = SLOTS - await taken();
  const players = [1, 2, 3, 4, 5].map(i => {
    const who = (i === 5 ? "Substitute" : `Player ${i}`) + (i > 2 ? " (optional)" : "");
    const need = i <= 2 ? "required" : "";
    return `<label>${who}</label><div class="row">
<input name="ign${i}" placeholder="In-game name" ${need} maxlength="30">
<input name="uid${i}" placeholder="UID" inputmode="numeric" pattern="[0-9]{6,15}" ${need}></div>`;
  }).join("");
  const times = [1, 2, 3].map(i => `<label>Time choice ${i}<select name="time${i}" required>
<option value="">Select a time</option>${TIMES.map(t => `<option>${t}</option>`).join("")}</select></label>`).join("");
  res.send(page(`<h1>Flatline</h1>
<p>Free Fire squad tournament. Prize pool ৳5,000. Entry ৳${FEE} per team. ${left} of ${SLOTS} slots left.</p>
${left <= 0 ? "<h2>Registration is full</h2>" : `
<div class="pay">Send Money ৳${FEE} first, then fill in the form.<br>
bKash: <b>${esc(BKASH_NUMBER)}</b><br>Nagad: <b>${esc(NAGAD_NUMBER)}</b></div>
<form method="post" action="/register">
<label>Team name<input name="team" required maxlength="30"></label>
<label>Team tag<input name="tag" required maxlength="6" placeholder="Up to 6 characters, e.g. FL"></label>
<label>Leader’s name<input name="leader" required maxlength="40"></label>
<label>Leader’s email<input name="email" type="email" required maxlength="80"></label>
<label>WhatsApp number<input name="phone" required pattern="01[0-9]{9}" inputmode="numeric"></label>
${players}
<h2>Available times</h2><p>Choose 3 different times your team can play (Bangladesh time).</p>
${times}
<h2>Payment</h2>
<label>Paid with<select name="method"><option value="bkash">bKash</option><option value="nagad">Nagad</option></select></label>
<label>Transaction ID<input name="trx" required pattern="[A-Za-z0-9]{6,20}"></label>
<button>Register team</button></form>
<script>
const picks=[...document.querySelectorAll('select[name^="time"]')];
const sync=()=>picks.forEach(s=>[...s.options].forEach(o=>
  o.disabled=o.value!==""&&picks.some(p=>p!==s&&p.value===o.value)));
picks.forEach(s=>s.addEventListener("change",sync));
addEventListener("pageshow",sync);
</script>`}
<h2>Check your status</h2>
<form action="/status"><input name="trx" placeholder="Transaction ID" required><button>Check status</button></form>
<p><a style="color:#fff" href="/login">Admin log in</a></p>`));
}));

app.post("/register", wrap(async (req, res) => {
  const b = req.body;
  const trx = String(b.trx || "").trim().toUpperCase();
  const players = [1, 2, 3, 4, 5].map(i => ({ ign: b[`ign${i}`], uid: b[`uid${i}`] }));
  if (!b.team || !String(b.tag || "").trim() || String(b.tag).length > 6 || !b.leader || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(b.email || "") || !/^01\d{9}$/.test(b.phone) || !/^[A-Z0-9]{6,20}$/.test(trx) ||
      !["bkash", "nagad"].includes(b.method) || players.slice(0, 2).some(p => !p.ign || !p.uid))
    return res.status(400).send(message("Check the form", "Fill in every required field."));

  const times = [b.time1, b.time2, b.time3];
  if (times.some(t => !TIMES.includes(t)) || new Set(times).size !== 3)
    return res.status(400).send(message("Check your times", "Go back and choose 3 different times."));

  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("LOCK TABLE teams IN EXCLUSIVE MODE"); // stops overbooking
    const n = await c.query("SELECT count(*) FROM teams WHERE status<>'rejected'");
    if (Number(n.rows[0].count) >= SLOTS) {
      await c.query("ROLLBACK");
      return res.send(message("Registration is full", "Contact the organiser about your payment."));
    }
    const uids = players.map(p => String(p.uid || "")).filter(Boolean);
    const dup = new Set(uids).size !== uids.length || (await c.query(
      "SELECT 1 FROM teams, jsonb_array_elements(players) p WHERE status<>'rejected' AND p->>'uid' = ANY($1) LIMIT 1",
      [uids])).rows.length;
    if (dup || uids.some(u => !/^[0-9]{6,15}$/.test(u))) {
      await c.query("ROLLBACK");
      return res.send(message("Check player UIDs",
        "A UID is invalid, entered twice or already in another team. Go back and fix it."));
    }
    await c.query("INSERT INTO teams(team,leader,phone,players,method,trx,times,tag,email) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [b.team, b.leader, b.phone, JSON.stringify(players), b.method, trx, times.join(", "), b.tag.trim(), b.email.trim()]);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    if (e.code === "23505")
      return res.send(message("Already used", "That transaction ID is already registered."));
    throw e;
  } finally { c.release(); }
  await match();
  res.redirect("/status?new=1&trx=" + trx);
}));

app.get("/status", wrap(async (req, res) => {
  const r = await db.query("SELECT team,status FROM teams WHERE trx=$1",
    [String(req.query.trx || "").trim().toUpperCase()]);
  if (!r.rows[0]) return res.send(message("Not found", "Check the transaction ID and try again."));
  const { team, status } = r.rows[0];
  const text = { confirmed: "Payment received. Your slot is confirmed.",
    pending: "Waiting for payment check. Look again in a few minutes.",
    rejected: "Payment not accepted. Contact the organiser." }[status];
  const popup = req.query.new ? `<dialog open style="position:fixed;top:25%;background:#fff;color:#000;border:4px solid #f00;max-width:90%">
<h2>Registration successful</h2><p>You will get an email with all the details soon. Your slot is final once payment is checked.</p>
<form method="dialog"><button>OK</button></form></dialog>` : "";
  res.send(message(esc(team), text + "</p>" + popup + "<p>"));
}));

// The SMS key is configured by an administrator, with the original environment
// variable kept as the initial key. Never expose it on a public page.
const getSmsKey = async () => {
  const result = await db.query("SELECT value FROM app_settings WHERE name='sms_api_key'");
  return result.rows[0]?.value || SMS_SECRET;
};
const sameSecret = (a, b) => {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

// Your SMS forwarder app posts here
app.post("/sms", wrap(async (req, res) => {
  if (!sameSecret(req.get("x-api-key") || req.get("x-key") || req.query.key, await getSmsKey()))
    return res.status(401).json({ error: "Invalid API key" });
  const from = String(req.body.from || req.body.sender || "").toLowerCase();
  const text = String(req.body.message || req.body.text || req.body.body || "");
  const method = from === "bkash" ? "bkash" : from === "nagad" ? "nagad" : null;
  const trx = text.match(/(?:TrxID|TxnID)\s*:?\s*([A-Z0-9]{6,20})/i);
  const amount = text.match(/(?:Tk|Amount:?\s*Tk)\.?\s*([\d,]+(?:\.\d+)?)/i);
  if (!method || !/received/i.test(text) || !trx || !amount) {
    // Keep only messages forwarded by an authenticated app for admin review.
    await db.query("INSERT INTO ignored_sms(sender,message) VALUES($1,$2)",
      [from.slice(0, 100), text.slice(0, 4000)]);
    return res.json({ ignored: true });
  }
  await db.query("INSERT INTO payments(trx,method,amount) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
    [trx[1].toUpperCase(), method, Number(amount[1].replace(/,/g, ""))]);
  await match();
  res.json({ ok: true });
}));

const token = crypto.createHmac("sha256", SMS_SECRET).update(ADMIN_PASSWORD).digest("hex");
const cookie = (req, value, age) => `admin=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}` +
  (req.get("x-forwarded-proto") === "https" ? "; Secure" : "");
const admin = (req, res, next) =>
  (req.get("cookie") || "").split("; ").includes("admin=" + token) ? next() : res.redirect("/login");
const loginPage = note => page(`<h2>Admin log in</h2><p>${note}</p><form method="post" action="/login">
<label>Password<input name="password" type="password" required></label><button>Log in</button></form>`);

app.get("/login", (req, res) => res.send(loginPage("")));
app.post("/login", (req, res) => {
  if (req.body.password !== ADMIN_PASSWORD)
    return setTimeout(() => res.status(401).send(loginPage("Wrong password. Try again.")), 1500);
  res.set("Set-Cookie", cookie(req, token, 86400)).redirect("/admin");
});
app.post("/logout", (req, res) => res.set("Set-Cookie", cookie(req, "", 0)).redirect("/login"));

app.get("/admin", admin, wrap(async (req, res) => {
  const { rows } = await db.query("SELECT * FROM teams ORDER BY id");
  const pays = (await db.query("SELECT * FROM payments")).rows;
  const ignored = (await db.query("SELECT id,sender,message,created_at FROM ignored_sms ORDER BY id DESC LIMIT 100")).rows;
  const count = x => rows.filter(t => t.status === x).length;
  const unmatched = pays.filter(p => !rows.some(t => t.trx === p.trx && t.method === p.method));
  res.send(page(`<form method="post" action="/logout"><button>Log out</button></form>
<h2>SMS API key</h2>
<p>Set a strong private key here and paste the same key into your phone app. Changing it immediately disables the previous key. Never put it in the public registration form or share it with players.</p>
<form method="post" action="/admin/sms-key">
<label>New API key (at least 32 characters)<input type="password" name="key" minlength="32" maxlength="200" required autocomplete="new-password"></label>
<label>Admin password<input type="password" name="password" required autocomplete="current-password"></label>
<button>Save SMS API key</button></form>
<p>Phone app: POST to <code>/sms</code> with the <code>x-api-key</code> header and a JSON body containing <code>sender</code> and the full SMS <code>message</code>. Use your website's HTTPS address.</p>
<h2>Summary</h2><p>Confirmed: ${count("confirmed")}<br>Pending: ${count("pending")}<br>Rejected: ${count("rejected")}<br>
Fees from confirmed teams: ৳${count("confirmed") * FEE}</p>
<h2>Ignored SMS messages</h2>
<p>Check the original payment in your bKash or Nagad account before manually confirming a team below. An SMS alone is not proof of payment. Showing the latest 100 ignored messages.</p>
${ignored.length ? ignored.map(s => `<div class="pay"><b>${esc(s.sender || "Unknown sender")}</b> · ${esc(new Date(s.created_at).toISOString())}<br><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(s.message)}</span>
<form method="post" action="/admin/ignored-sms/${s.id}/delete"><button>Delete message</button></form></div>`).join("") : "<p>No ignored messages.</p>"}
<h2>Payments with no team</h2><p>${unmatched.map(p => `${p.method} ${esc(p.trx)}: ৳${p.amount}`).join("<br>") || "None"}</p>
<h2>Teams (${rows.length})</h2><table>${rows.map(t => `<tr><td>
<b>[${esc(t.tag)}] ${esc(t.team)}</b> (${t.status})<br>${esc(t.leader)}, ${esc(t.phone)}<br>${esc(t.email)}<br>${t.method}: ${esc(t.trx)}<br>Times: ${esc(t.times)}<br>
${t.players.filter(p => p.ign).map(p => `${esc(p.ign)}: ${esc(p.uid)}`).join("<br>")}
<form method="post" action="/admin/${t.id}"><button name="status" value="confirmed">Confirm</button>
<button name="status" value="rejected">Reject</button></form></td></tr>`).join("")}</table>`));
}));

app.post("/admin/sms-key", admin, wrap(async (req, res) => {
  // A cross-site HTML form cannot include a correct admin password.
  if (!sameSecret(req.body.password, ADMIN_PASSWORD))
    return res.status(403).send(message("Not saved", "Incorrect admin password."));
  const key = String(req.body.key || "");
  if (!/^[A-Za-z0-9_-]{32,200}$/.test(key))
    return res.status(400).send(message("Not saved", "Use 32 to 200 letters, numbers, underscores or hyphens."));
  await db.query("INSERT INTO app_settings(name,value) VALUES('sms_api_key',$1) ON CONFLICT(name) DO UPDATE SET value=EXCLUDED.value", [key]);
  res.redirect("/admin");
}));

app.post("/admin/ignored-sms/:id/delete", admin, wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(400);
  await db.query("DELETE FROM ignored_sms WHERE id=$1", [id]);
  res.redirect("/admin");
}));

app.post("/admin/:id", admin, wrap(async (req, res) => {
  if (["confirmed", "rejected"].includes(req.body.status))
    await db.query("UPDATE teams SET status=$1 WHERE id=$2", [req.body.status, Number(req.params.id)]);
  res.redirect("/admin");
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send(message("Something went wrong", "Please try again."));
});

db.query(`
CREATE TABLE IF NOT EXISTS app_settings(name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ignored_sms(id SERIAL PRIMARY KEY, sender TEXT NOT NULL,
  message TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS teams(id SERIAL PRIMARY KEY, team TEXT, leader TEXT, phone TEXT,
  players JSONB, method TEXT, trx TEXT UNIQUE, status TEXT DEFAULT 'pending');
CREATE TABLE IF NOT EXISTS payments(trx TEXT PRIMARY KEY, method TEXT, amount NUMERIC);
ALTER TABLE teams ADD COLUMN IF NOT EXISTS times TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS tag TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS email TEXT;
`).then(() => app.listen(PORT, () => console.log("Running on " + PORT)));
