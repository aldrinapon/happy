// Happy 24/7 bot — Supabase Edge Function "happy-bot".
// Runs Happy in the cloud so it keeps working when no browser is open:
//   /telegram  Telegram webhook: chat with Happy from your phone (owner only, paired with /pair <hub key>)
//   /tick      called every 5 minutes by pg_cron: answers hub messages, deadline alerts, morning/evening briefings
//   /setup     connects the Telegram webhook (needs x-hub-key)
//   /status    shows what is configured (needs x-hub-key)
// Secrets (Supabase Dashboard > Edge Functions > Secrets):
//   TELEGRAM_BOT_TOKEN  from @BotFather
//   ANTHROPIC_API_KEY   Claude key (HAPPY_MODEL optional, default claude-haiku-5-5)
// Memory and projects are shared with the Happy web app through hub_state / hub_messages.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const db = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TG = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const AKEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODELS = [Deno.env.get("HAPPY_MODEL") ?? "claude-haiku-5-5", "claude-haiku-4-5", "claude-sonnet-4-5"];
const TZ = "Asia/Manila";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wait = (p: Promise<unknown>) => { try { (globalThis as any).EdgeRuntime?.waitUntil(p); } catch { /* ignore */ } return p; };

/* ---------------- shared state ---------------- */
async function hubKey(): Promise<string> {
  const { data } = await db.from("hub_secret").select("key").limit(1).maybeSingle();
  return data?.key ?? "";
}
async function getState(app: string): Promise<any> {
  const { data } = await db.from("hub_state").select("data").eq("app", app).maybeSingle();
  return data?.data ?? {};
}
async function setState(app: string, data: unknown) {
  await db.from("hub_state").upsert({ app, data, updated_at: new Date().toISOString() });
}
async function post(to_app: string, kind: string, body: string, project?: string | null) {
  await db.from("hub_messages").insert({ from_app: "happy", to_app, kind, body, project: project ?? null });
}
function manila(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute) };
}
const nice = () => new Date().toLocaleString("en-PH", { timeZone: TZ, dateStyle: "full", timeStyle: "short" });

/* ---------------- Telegram ---------------- */
async function tg(method: string, payload: unknown) {
  if (!TG) return null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${TG}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      if (r.status === 429) { await sleep(((j?.parameters?.retry_after ?? 2) as number) * 1000); continue; }
      console.error("telegram", method, r.status, JSON.stringify(j)); return null;
    } catch (e) { console.error("telegram net", e); await sleep(800); }
  }
  return null;
}
async function say(chat: number | string | undefined, text: string) {
  if (!chat || !text) return;
  const t = text.trim();
  for (let i = 0; i < t.length; i += 3900) await tg("sendMessage", { chat_id: chat, text: t.slice(i, i + 3900), disable_web_page_preview: true });
}

/* ---------------- Claude brain (same tools as the web app) ---------------- */
const TOOLS = [
  { name: "remember", description: "Save or update one fact. One key = one fact (single source of truth): an existing key is REPLACED, never duplicated. core=true for small facts always needed (about the user, business, numbers, dates); core=false for other notes looked up only when needed.", input_schema: { type: "object", properties: { key: { type: "string" }, value: { type: "string" }, core: { type: "boolean" } }, required: ["key", "value", "core"] } },
  { name: "forget", description: "Delete a fact by key.", input_schema: { type: "object", properties: { key: { type: "string" } }, required: ["key"] } },
  { name: "recall", description: "Search Happy's notes and the full hub message history.", input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "get_project", description: "Get full details of one project (subtasks, worklog, notes, link).", input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "send_to_app", description: "Send a message or update to one of the user's apps through the hub. to_app: marcus (project tracker), lu (voice assistant), miya (money tracker), all.", input_schema: { type: "object", properties: { to_app: { type: "string", enum: ["marcus", "lu", "miya", "all"] }, kind: { type: "string", enum: ["chat", "task", "project_update", "reminder"] }, project: { type: "string" }, body: { type: "string" } }, required: ["to_app", "kind", "body"] } },
];
class BotErr extends Error { constructor(public kind: string, msg: string) { super(msg); } }

async function context() {
  const [brain, marcus, full, msgs] = await Promise.all([
    getState("happy"), getState("marcus"), getState("marcus_projects"),
    db.from("hub_messages").select("created_at,from_app,to_app,kind,project,body").order("id", { ascending: false }).limit(8),
  ]);
  return { brain: { core: brain.core ?? {}, notes: brain.notes ?? {} }, projects: marcus.projects ?? [], full: full.projects ?? [], recent: msgs.data ?? [] };
}
function system(ctx: any, lang: string, channel: string) {
  return `You are Happy, the 24/7 central brain and memory of the user's apps and projects: MARCUS (project tracker), Lu (voice assistant), MIYA (money tracker), plus client and dev projects. You run in the cloud and talk with the user on ${channel}.
${lang === "en" ? "Always answer in natural English." : "Answer in natural Taglish (English if the user writes in English)."} Keep it short and clear, plain text (no markdown tables), emojis sparingly.
MEMORY RULE: every fact has one key (single source of truth). Use CORE first; if it is not enough, use recall or get_project before answering. Never invent data. When something new or changed is said, remember it with the same key. When the user asks you to tell/update another app, use send_to_app.
Now: ${nice()} (Manila).
CORE: ${JSON.stringify(Object.fromEntries(Object.entries(ctx.brain.core).map(([k, v]: any) => [k, v.v])))}
NOTE KEYS: ${JSON.stringify(Object.keys(ctx.brain.notes))}
PROJECTS: ${JSON.stringify(ctx.projects.map((p: any) => ({ name: p.name, status: p.status, progress: p.progress, due: p.due, next: (p.open_steps ?? []).slice(0, 2) })))}
RECENT HUB: ${JSON.stringify(ctx.recent.map((m: any) => ({ at: m.created_at, from: m.from_app, to: m.to_app, project: m.project, body: String(m.body ?? "").slice(0, 200) })))}`;
}
async function runTool(name: string, inp: any, ctx: any): Promise<string> {
  if (name === "remember") {
    const k = String(inp.key).trim().toLowerCase(); delete ctx.brain.core[k]; delete ctx.brain.notes[k];
    (inp.core ? ctx.brain.core : ctx.brain.notes)[k] = { v: String(inp.value), t: Date.now() };
    await setState("happy", { core: ctx.brain.core, notes: ctx.brain.notes, updated: new Date().toISOString() }); return "Saved: " + k;
  }
  if (name === "forget") {
    const k = String(inp.key).trim().toLowerCase(); const had = k in ctx.brain.core || k in ctx.brain.notes;
    delete ctx.brain.core[k]; delete ctx.brain.notes[k];
    if (had) await setState("happy", { core: ctx.brain.core, notes: ctx.brain.notes, updated: new Date().toISOString() });
    return had ? "Deleted." : "No such key.";
  }
  if (name === "recall") {
    const q = String(inp.query).toLowerCase().replace(/[%_,()]/g, " ").trim();
    const notes = Object.entries(ctx.brain.notes).filter(([k, v]: any) => k.includes(q) || String(v.v).toLowerCase().includes(q)).slice(0, 10).map(([k, v]: any) => `${k}: ${v.v}`);
    const { data } = await db.from("hub_messages").select("created_at,from_app,project,body").ilike("body", `%${q}%`).order("id", { ascending: false }).limit(12);
    return JSON.stringify({ notes, history: (data ?? []).map((m: any) => ({ at: m.created_at, from: m.from_app, project: m.project, body: String(m.body ?? "").slice(0, 300) })) });
  }
  if (name === "get_project") {
    const q = String(inp.name).toLowerCase();
    const p = ctx.full.find((x: any) => String(x.name ?? "").toLowerCase().includes(q)) ?? ctx.projects.find((x: any) => String(x.name ?? "").toLowerCase().includes(q));
    if (!p) return "No such project."; const c = { ...p }; if (c.worklog) c.worklog = c.worklog.slice(-8); return JSON.stringify(c).slice(0, 6000);
  }
  if (name === "send_to_app") { await post(inp.to_app, inp.kind, String(inp.body), inp.project); return "Sent to " + inp.to_app + "."; }
  return "Unknown tool";
}
const clean = (c: any[]) => (Array.isArray(c) ? c : []).filter((b) => b && (b.type === "tool_use" || (b.type === "text" && b.text?.trim()))).map((b) => b.type === "text" ? { type: "text", text: b.text } : { type: "tool_use", id: b.id, name: b.name, input: b.input ?? {} });

async function claudeOnce(model: string, sys: string, messages: unknown[], tools: boolean) {
  let r: Response;
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": AKEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 900, system: sys, messages, ...(tools ? { tools: TOOLS } : {}), thinking: { type: "disabled" } }),
    });
  } catch (e) { throw new BotErr("network", String(e)); }
  if (r.ok) return r.json();
  const t = await r.text(); let j: any = {}; try { j = JSON.parse(t); } catch { /* */ }
  const et = j?.error?.type ?? "", em = String(j?.error?.message ?? t);
  if (r.status === 401 || et === "authentication_error") throw new BotErr("auth", em);
  if (r.status === 404 || et === "not_found_error" || (/model/i.test(em) && /not found|invalid|does not exist/i.test(em))) throw new BotErr("model", em);
  if (r.status === 429 || r.status >= 500 || et === "overloaded_error") throw new BotErr("busy", em);
  if (/credit balance|billing/i.test(em)) throw new BotErr("credit", em);
  if (/thinking/i.test(em)) throw new BotErr("thinking", em);
  throw new BotErr("bad", em);
}
async function claude(sys: string, messages: any[], tools = true) {
  let last: any;
  for (const model of MODELS) {
    for (let a = 0; a < 4; a++) {
      try { return await claudeOnce(model, sys, messages, tools); }
      catch (e: any) {
        last = e; console.error("claude", model, e.kind, e.message?.slice(0, 200));
        if (e.kind === "busy" || e.kind === "network") { if (a < 3) { await sleep([1500, 4000, 9000][a]); continue; } break; }
        if (e.kind === "thinking") { messages = messages.map((m) => m.role === "assistant" && Array.isArray(m.content) ? { ...m, content: clean(m.content) } : m); if (a < 1) continue; throw e; }
        if (e.kind === "model") break;
        throw e;
      }
    }
  }
  throw last ?? new BotErr("bad", "unknown");
}
function friendly(e: any, lang: string) {
  const en = lang === "en";
  const M: Record<string, string> = {
    auth: en ? "My Claude API key was rejected. Please update ANTHROPIC_API_KEY in Supabase secrets." : "Hindi tinanggap ang Claude API key ko. Pakipalitan ang ANTHROPIC_API_KEY sa Supabase secrets.",
    credit: en ? "The Anthropic account is out of credits (Console → Billing)." : "Ubos na ang credits ng Anthropic account (Console → Billing).",
    busy: en ? "Claude is busy right now — I retried a few times. Try again in a bit." : "Busy si Claude ngayon — ilang beses akong sumubok. Subukan ulit maya-maya.",
    network: en ? "I couldn't reach Claude. I'll be fine in a moment — try again." : "Hindi ko maabot si Claude. Subukan ulit sandali.",
    model: en ? "The Claude model isn't available. Set HAPPY_MODEL in Supabase secrets." : "Hindi available ang Claude model. I-set ang HAPPY_MODEL sa Supabase secrets.",
  };
  return M[e?.kind] ?? ((en ? "Something went wrong: " : "May problema: ") + String(e?.message ?? e).slice(0, 140));
}
async function think(userText: string, history: any[], lang: string, channel: string): Promise<string> {
  if (!AKEY) return lang === "en" ? "I'm online, but no Claude key is set yet (ANTHROPIC_API_KEY in Supabase secrets)." : "Online ako, pero wala pang Claude key (ANTHROPIC_API_KEY sa Supabase secrets).";
  const ctx = await context(); const sys = system(ctx, lang, channel);
  const msgs: any[] = [...history, { role: "user", content: userText }]; let out = "";
  for (let step = 0; step < 6; step++) {
    const res: any = await claude(sys, msgs);
    const content = Array.isArray(res?.content) ? res.content : [];
    const said = content.filter((b: any) => b.type === "text").map((b: any) => b.text).join(" ").trim(); if (said) out = said;
    const uses = content.filter((b: any) => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !uses.length) break;
    msgs.push({ role: "assistant", content: clean(content) });
    const results = [];
    for (const u of uses) { let r: string; try { r = String(await runTool(u.name, u.input ?? {}, ctx)); } catch (e) { r = "Error: " + (e as Error).message; } results.push({ type: "tool_result", tool_use_id: u.id, content: r || "ok" }); }
    msgs.push({ role: "user", content: results });
  }
  return out || (lang === "en" ? "Done." : "Tapos na.");
}

/* ---------------- briefings & alerts ---------------- */
function daysLeft(due: string, today: string) { return Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000); }
async function briefing(kind: "am" | "pm", lang: string) {
  const ctx = await context(); const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { data: day } = await db.from("hub_messages").select("created_at,from_app,to_app,project,body").gte("created_at", since).order("id", { ascending: false }).limit(40);
  const facts = JSON.stringify({ projects: ctx.projects.map((p: any) => ({ name: p.name, status: p.status, progress: p.progress, due: p.due, next: (p.open_steps ?? []).slice(0, 2) })), last24h: (day ?? []).map((m: any) => `${m.from_app}→${m.to_app}${m.project ? " [" + m.project + "]" : ""}: ${String(m.body ?? "").slice(0, 160)}`) });
  const ask = kind === "am"
    ? (lang === "en" ? "Write my short MORNING BRIEFING for Telegram: greeting, top 3 priorities today, deadlines in the next 7 days, what changed in the last 24h. Max ~12 lines, plain text." : "Gawin ang maikling MORNING BRIEFING ko para sa Telegram: bati, top 3 na priority ngayong araw, mga deadline sa susunod na 7 araw, ano ang nagbago sa nakaraang 24 oras. Hanggang ~12 linya, plain text, Taglish.")
    : (lang === "en" ? "Write my short EVENING WRAP-UP for Telegram: what got done today, what is still open, what to start with tomorrow. Max ~10 lines, plain text." : "Gawin ang maikling EVENING WRAP-UP ko para sa Telegram: ano ang natapos ngayon, ano ang bukas pa, ano ang uunahin bukas. Hanggang ~10 linya, plain text, Taglish.");
  if (AKEY) {
    try { const r: any = await claude(system(ctx, lang, "Telegram"), [{ role: "user", content: ask + "\nDATA: " + facts }], false); const t = (r.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim(); if (t) return t; }
    catch (e) { console.error("briefing", e); }
  }
  const open = ctx.projects.filter((p: any) => !/complete|done/i.test(p.status ?? ""));
  return (kind === "am" ? "☀️ Morning briefing\n" : "🌙 Evening wrap-up\n") + open.slice(0, 8).map((p: any) => `• ${p.name} — ${p.status} ${p.progress ?? 0}%${p.due ? " · due " + p.due : ""}`).join("\n") + `\n${(day ?? []).length} hub update(s) in the last 24h.`;
}

/* ---------------- the 5-minute tick ---------------- */
async function tick() {
  const st = await getState("happy_bot"); const lang = st.lang ?? "fil"; const owner = st.owner_chat; const now = manila();
  st.lastTick = new Date().toISOString();
  // 1) new hub messages
  const { data: newest } = await db.from("hub_messages").select("id").order("id", { ascending: false }).limit(1);
  const maxId = newest?.[0]?.id ?? 0;
  if (st.lastId == null) st.lastId = maxId; // first run: start from now, no flood
  else if (maxId > st.lastId) {
    const { data: fresh } = await db.from("hub_messages").select("*").gt("id", st.lastId).order("id", { ascending: true }).limit(40);
    st.lastId = maxId; const digest: string[] = [];
    for (const m of fresh ?? []) {
      if (m.from_app === "happy") continue;
      const forMe = m.to_app === "happy" || (m.to_app === "all" && ["task", "chat", "reminder"].includes(m.kind));
      if (forMe && AKEY) {
        try {
          const reply = await think(`[Hub message from ${m.from_app}${m.project ? " about " + m.project : ""}, kind ${m.kind}] ${m.body}\nHandle it: reply to that app with send_to_app if a reply is needed, and save anything worth remembering. Then give me (the owner) a one-line summary of what you did.`, [], lang, "the hub (automatic)");
          digest.push(`🤖 ${m.from_app}: ${String(m.body).slice(0, 90)}\n   → ${reply.slice(0, 300)}`);
        } catch (e) { digest.push(`⚠️ ${m.from_app}: ${String(m.body).slice(0, 90)} (${friendly(e, lang)})`); }
      } else if (m.from_app !== "github") digest.push(`• ${m.from_app}→${m.to_app}${m.project ? " [" + m.project + "]" : ""}: ${String(m.body).slice(0, 120)}`);
    }
    if (owner && digest.length) await say(owner, (lang === "en" ? "🔔 Hub updates\n" : "🔔 Bagong updates sa hub\n") + digest.slice(0, 8).join("\n") + (digest.length > 8 ? `\n…+${digest.length - 8} more` : ""));
  }
  // 2) deadline alerts (08:00–21:00 Manila, once a day per project)
  if (owner && now.hour >= 8 && now.hour < 21) {
    const marcus = await getState("marcus"); st.alerted = st.alerted ?? {};
    const due = (marcus.projects ?? []).filter((p: any) => p.due && !/complete|done/i.test(p.status ?? "")).map((p: any) => ({ p, d: daysLeft(p.due, now.date) })).filter((x: any) => x.d <= 2 && st.alerted[x.p.name] !== now.date);
    if (due.length) {
      const lines = due.map(({ p, d }: any) => `⏰ ${p.name}: ${d < 0 ? (lang === "en" ? `OVERDUE by ${-d} day(s)` : `LAMPAS na ng ${-d} araw`) : d === 0 ? (lang === "en" ? "due TODAY" : "deadline NGAYON") : (lang === "en" ? `due in ${d} day(s)` : `${d} araw na lang`)} · ${p.progress ?? 0}%${(p.open_steps ?? [])[0] ? " · next: " + p.open_steps[0] : ""}`);
      await say(owner, (lang === "en" ? "Deadline alert\n" : "Paalala sa deadline\n") + lines.join("\n"));
      due.forEach(({ p }: any) => (st.alerted[p.name] = now.date));
    }
  }
  // 3) briefings: 07:30 and 20:30 Manila
  const mins = now.hour * 60 + now.minute;
  if (owner && mins >= 7 * 60 + 30 && mins < 12 * 60 && st.lastBriefAM !== now.date) { st.lastBriefAM = now.date; const b = await briefing("am", lang); await say(owner, b); await post("all", "brief", b); }
  if (owner && mins >= 20 * 60 + 30 && st.lastBriefPM !== now.date) { st.lastBriefPM = now.date; const b = await briefing("pm", lang); await say(owner, b); await post("all", "brief", b); }
  await setState("happy_bot", st);
}

/* ---------------- Telegram webhook ---------------- */
async function onTelegram(update: any) {
  const msg = update?.message ?? update?.edited_message; if (!msg?.chat?.id) return;
  const chat = msg.chat.id; const text = String(msg.text ?? msg.caption ?? "").trim();
  const st = await getState("happy_bot"); const lang = st.lang ?? "fil";
  if (!st.owner_chat) {
    const m = text.match(/^\/pair\s+(\S+)/i);
    if (m && m[1] === (await hubKey())) { st.owner_chat = chat; st.owner_name = msg.from?.first_name ?? ""; await setState("happy_bot", st); await say(chat, "✅ Paired! Ako na si Happy mo — 24/7 na ako. I-type lang ang kahit ano, o /help."); }
    else await say(chat, "🔒 Private si Happy. Para i-pair: /pair <hub key>");
    return;
  }
  if (chat !== st.owner_chat) return; // ignore everyone else
  if (!text) { await say(chat, lang === "en" ? "I can read text messages for now." : "Text messages pa lang ang kaya ko sa ngayon."); return; }
  const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*/, "");
  if (cmd === "/start" || cmd === "/help") { await say(chat, (lang === "en" ? "I'm Happy, running 24/7.\n" : "Ako si Happy, gising 24/7.\n") + "/brief — briefing ngayon\n/status — projects ngayon\n/lang en | fil — wika\n/reset — bagong usapan\nO i-type lang ang tanong o utos mo."); return; }
  if (cmd === "/lang") { st.lang = /en/i.test(text) ? "en" : "fil"; await setState("happy_bot", st); await say(chat, st.lang === "en" ? "Okay, English from now on." : "Sige, Taglish na tayo."); return; }
  if (cmd === "/reset") { st.tg_history = []; await setState("happy_bot", st); await say(chat, "🧹 OK, bagong usapan."); return; }
  if (cmd === "/brief") { await tg("sendChatAction", { chat_id: chat, action: "typing" }); await say(chat, await briefing(manila().hour < 15 ? "am" : "pm", lang)); return; }
  if (cmd === "/status") {
    const marcus = await getState("marcus");
    await say(chat, (marcus.projects ?? []).map((p: any) => `${/complete|done/i.test(p.status ?? "") ? "✅" : "🟠"} ${p.name} — ${p.status} ${p.progress ?? 0}%${p.due ? " · due " + p.due : ""}`).join("\n") || "Walang projects."); return;
  }
  await tg("sendChatAction", { chat_id: chat, action: "typing" });
  const history = (Array.isArray(st.tg_history) ? st.tg_history : []).slice(-12);
  let reply: string;
  try { reply = await think(text, history, lang, "Telegram"); history.push({ role: "user", content: text }, { role: "assistant", content: reply }); }
  catch (e) { reply = friendly(e, lang); if ((e as any)?.kind === "thinking") history.length = 0; }
  const st2 = await getState("happy_bot"); st2.tg_history = history.slice(-12); await setState("happy_bot", st2);
  await say(chat, reply);
}

/* ---------------- router ---------------- */
Deno.serve(async (req) => {
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    if (route === "telegram") {
      if (req.headers.get("x-telegram-bot-api-secret-token") !== (await hubKey())) return json({ ok: false }, 401);
      const update = await req.json().catch(() => ({}));
      wait(onTelegram(update).catch((e) => console.error("onTelegram", e)));
      return json({ ok: true });
    }
    const key = req.headers.get("x-hub-key") ?? "";
    if (!key || key !== (await hubKey())) return json({ error: "unauthorized" }, 401);
    if (route === "tick") { wait(tick().catch((e) => console.error("tick", e))); return json({ ok: true }); }
    if (route === "setup") {
      if (!TG) return json({ ok: false, error: "TELEGRAM_BOT_TOKEN secret is missing" }, 400);
      const me = await tg("getMe", {});
      const hook = await tg("setWebhook", { url: `${SB_URL}/functions/v1/happy-bot/telegram`, secret_token: key, allowed_updates: ["message", "edited_message"], drop_pending_updates: true });
      await tg("setMyCommands", { commands: [{ command: "brief", description: "Briefing ngayon" }, { command: "status", description: "Projects ngayon" }, { command: "lang", description: "en o fil" }, { command: "reset", description: "Bagong usapan" }, { command: "help", description: "Tulong" }] });
      return json({ ok: !!hook?.ok, bot: me?.result?.username ?? null });
    }
    if (route === "status") { const st = await getState("happy_bot"); return json({ telegram: !!TG, claude: !!AKEY, paired: !!st.owner_chat, lastTick: st.lastTick ?? null, lastBriefAM: st.lastBriefAM ?? null, lastBriefPM: st.lastBriefPM ?? null, lang: st.lang ?? "fil" }); }
    return json({ ok: true, name: "happy-bot" });
  } catch (e) { console.error("happy-bot", e); return json({ error: "internal" }, 500); }
});
