// Gearizo server function. Six jobs:
//  6. Writing a caption for an item (action "caption"), so the OpenAI / Anthropic key stays off the public app.
//  1. Push notifications when something happens in the studio (called by the docs_push database trigger),
//     plus scheduled posts (pg_cron calls action "postdue" every minute): publish what was uploaded to
//     Instagram, mark auto-posted videos as posted, and remind marketing about anything left to post by hand.
//  5. Facebook & Instagram connection for auto-posting (actions meta_*, and GET /notify/meta-callback).
//  7. TikTok accounts for sending videos to TikTok drafts (actions tt_*, and GET /notify/tiktok-callback);
//     postdue also keeps their sign-ins fresh and follows each draft until it is posted.
//  2. Calendar sync: read each linked Google Calendar (private iCal link) and store only busy times.
//  3. Shoot feed: an iCal feed of a person's shoots that Google Calendar can subscribe to.
import webpush from "npm:web-push@3.6.7";
import ICAL from "npm:ical.js@2.2.1";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

// New projects provide SUPABASE_SECRET_KEYS (JSON); older ones SUPABASE_SERVICE_ROLE_KEY.
function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const k = keys.default || Object.values(keys)[0];
    if (k) return String(k);
  } catch (_) { /* fall through */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}
const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey());
webpush.setVapidDetails(
  "mailto:" + (Deno.env.get("VAPID_CONTACT") || "admin@example.com"),
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

type Doc = { collection: string; id: string; data: Record<string, any>; updated_by: string | null };
type Role = "content" | "marketing" | "ecomm" | "hr" | "both";   // both = an item E-commerce and Marketing share
type Msg = { body: string; url: string; tag: string; role?: Role; user?: string; users?: string[] };

const mmss = (s: number) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: string) => { const [, m, day] = d.split("-").map(Number); return day + " " + MONTHS[m - 1]; };
const TZ = "Asia/Kuala_Lumpur";
const PLAT: Record<string, string> = { reel: "IG Reels", carousel: "IG Carousel", story: "IG Story", tiktok: "TikTok", tt_gz: "TT Main", tt_my: "TT CN", tt_sg: "TT SG",
  fb: "FB Page", fbstory: "FB Story", shop: "Shop", shopee: "Shopee", lazada: "Lazada", web: "Website" };
const plats = (d: Record<string, any>) => (Array.isArray(d.platforms) ? d.platforms : []).map((p: string) => PLAT[p] || p).join(", ");
const when = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ms));

async function nameOf(id?: string | null) {
  if (!id) return "Someone";
  const { data } = await sb.from("docs").select("data").eq("collection", "profiles").eq("id", id).maybeSingle();
  return (data?.data?.name as string) || "Someone";
}
async function itemInfo(id?: string): Promise<{ title: string; team: Role }> {
  if (!id) return { title: "a video", team: "marketing" };
  const { data } = await sb.from("docs").select("data").eq("collection", "items").eq("id", id).maybeSingle();
  const d = data?.data || {};
  return { title: (d.code ? d.code + " " : "") + (d.title || "a video"), team: (d.team === "ecomm" || d.team === "both" ? d.team : "marketing") as Role };
}

/* ---------- 1. what to tell whom ---------- */
async function describe(type: string, rec: Doc, old: Doc | null, roleOf: Record<string, string>): Promise<Msg | null> {
  const d = rec.data || {}, o = old?.data || {};
  const actor = rec.updated_by;
  switch (rec.collection) {
    case "tasks":
      if (type === "INSERT" && !d.done)
        return { role: (["content", "marketing", "ecomm", "hr"].includes(d.for) ? d.for : "content") as Role, body: `${await nameOf(d.by || actor)} gave you a task: ${d.text}` + (d.due ? ` (due ${shortDate(d.due)})` : ""), url: "./#tasks", tag: "task-" + rec.id };
      if (type === "UPDATE" && d.done && !o.done && d.by)
        return { user: d.by, body: `${await nameOf(d.doneBy || actor)} finished: ${d.text}`, url: "./#tasks", tag: "task-" + rec.id };
      return null;
    case "feedback":
      if (type !== "INSERT") return null;
      return { role: "content", body: `${await nameOf(d.by || actor)} left feedback on ${(await itemInfo(d.item)).title}` + (d.version ? ` v${d.version}` : "") + (d.img ? ` (image ${d.img})` : typeof d.t === "number" ? ` at ${mmss(d.t)}` : "") + (d.text ? `: ${d.text}` : ""), url: "./#review", tag: "fb-" + d.item };
    case "versions":
      if (type !== "INSERT") return null;
      { const info = await itemInfo(d.item);
        return { role: info.team, body: `${await nameOf(d.by || actor)} added v${d.n} of ${info.title}`, url: "./#review", tag: "item-" + d.item }; }
    case "inbox":
      if (type !== "INSERT") return null;
      return { role: "content", body: `New video in Checking: ${d.name}. Pick its content.`, url: "./#review", tag: "inbox" };
    case "shoots": {
      const talent: string[] = Array.isArray(d.talent) ? d.talent : [];
      const what = d.title ? ` · ${d.title}` : "";
      if (type === "INSERT" && d.status === "proposed")
        return { users: talent, body: `${await nameOf(d.by || actor)} wants to book you for a shoot: ${when(d.start)}${what}${d.location ? " · " + d.location : ""}. Tap to confirm.`, url: "./#shoots", tag: "shoot-" + rec.id };
      if (type !== "UPDATE") return null;
      if (d.start !== o.start && talent.includes(actor)) return { role: "content", body: `${await nameOf(actor)} changed the shoot to ${when(d.start)}${what}` + (d.reply ? `: ${d.reply}` : ""), url: "./#shoots", tag: "shoot-" + rec.id };
      if (d.status !== o.status) {
        if (d.status === "confirmed") return { role: "content", body: `${await nameOf(actor)} confirmed the shoot on ${when(d.start)}${what}`, url: "./#shoots", tag: "shoot-" + rec.id };
        if (d.status === "declined") return { role: "content", body: `${await nameOf(actor)} can't make the shoot on ${when(d.start)}${what}` + (d.reply ? `: ${d.reply}` : ""), url: "./#shoots", tag: "shoot-" + rec.id };
        if (d.status === "cancelled") return { users: talent, body: `The shoot on ${when(d.start)}${what} was cancelled`, url: "./#shoots", tag: "shoot-" + rec.id };
        if (d.status === "proposed") return { users: talent, body: `New time for a shoot: ${when(d.start)}${what}. Tap to confirm.`, url: "./#shoots", tag: "shoot-" + rec.id };
      }
      return null;
    }
    case "items": {
      const title = (d.code ? d.code + " " : "") + (d.title || "a video");
      const itemTeam = (d.team === "ecomm" || d.team === "both" ? d.team : "marketing") as Role;   // both: E-commerce and Marketing
      if (type === "INSERT" && d.createdBy) {
        const mk = ["marketing", "ecomm"].includes(roleOf[d.createdBy]);
        return { role: mk ? "content" : itemTeam, body: `${await nameOf(d.createdBy)} ${mk ? "assigned" : "planned"} ${title}` + (d.date ? ` for ${shortDate(d.date)}` : ""), url: "./#calendar", tag: "item-" + rec.id };
      }
      if (type !== "UPDATE") return null;
      if (d.status === "scheduled" && Number(d.postAt) > 0 && (o.status !== "scheduled" || Number(d.postAt) !== Number(o.postAt))) {
        const moved = o.status === "scheduled";
        return { role: "content", body: `${await nameOf(d.scheduledBy || actor)} ${moved ? "moved" : "scheduled"} ${title} ${moved ? "to" : "for"} ${when(Number(d.postAt))}` + (plats(d) ? ` · ${plats(d)}` : ""), url: "./#review/" + rec.id, tag: "item-" + rec.id };
      }
      if (d.status === o.status) return null;
      if (d.status === "review") return { role: itemTeam, body: `${await nameOf(d.submittedBy || actor)} sent ${title}` + (d.submittedV ? ` v${d.submittedV}` : "") + " for review", url: "./#review", tag: "item-" + rec.id };
      if (d.status === "changes") return { role: "content", body: `${await nameOf(d.changesBy || actor)} asked for changes on ${title}`, url: "./#review", tag: "item-" + rec.id };
      if (d.status === "approved") return { role: "content", body: `${await nameOf(d.approvedBy || actor)} approved ${title}`, url: "./#review", tag: "item-" + rec.id };
      if (d.status === "hq") return { role: "content", body: `${await nameOf(d.approvedBy || actor)} approved ${title}; it's with MLL HQ now`, url: "./#review", tag: "item-" + rec.id };
      if (d.status === "done" && Number(d.hqAt)) return { role: "content", body: `MLL HQ approved ${title}: completed`, url: "./#review", tag: "item-" + rec.id };
      if (d.status === "done") return { role: "content", body: `${await nameOf(d.approvedBy || actor)} approved ${title}: completed`, url: "./#review", tag: "item-" + rec.id };
      if (d.status === "posted" && d.postedBy === "auto") return { users: Object.keys(roleOf).filter((id) => roleOf[id] !== "hr"), body: `Posted ${title} automatically` + (plats(d) ? ` on ${plats(d)}` : ""), url: "./#review/" + rec.id, tag: "item-" + rec.id };
      if (d.status === "posted") return { role: "content", body: `${await nameOf(d.postedBy || actor)} posted ${title}` + (plats(d) ? ` on ${plats(d)}` : ""), url: "./#review/" + rec.id, tag: "item-" + rec.id };
      return null;
    }
  }
  return null;
}

async function roles(): Promise<Record<string, string>> {
  const { data: team } = await sb.rpc("team_roles");
  return Object.fromEntries((team || []).map((r: any) => [r.user_id, r.role]));
}
async function notify(type: string, record: Doc, old_record: Doc | null) {
  const roleOf = await roles();
  const msg = await describe(type, record, old_record, roleOf);
  if (!msg) return { sent: 0, note: "nothing to send" };
  return send(msg, record.updated_by, roleOf);
}
async function send(msg: Msg, actor: string | null, roleOf: Record<string, string>) {
  const { data: subs } = await sb.from("push_subs").select("endpoint,user_id,sub");
  const targets = (subs || []).filter((s: any) =>
    s.user_id !== actor &&
    (msg.users ? msg.users.includes(s.user_id) : msg.user ? s.user_id === msg.user : !msg.role || roleOf[s.user_id] === msg.role ||
      (msg.role === "both" && ["marketing", "ecomm"].includes(roleOf[s.user_id]))));
  const payload = JSON.stringify({ title: "Gearizo", body: msg.body.slice(0, 240), url: msg.url, tag: msg.tag });
  let sent = 0;
  await Promise.all(targets.map(async (s: any) => {
    try { await webpush.sendNotification(s.sub, payload, { TTL: 86400, urgency: "high" }); sent++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await sb.from("push_subs").delete().eq("endpoint", s.endpoint); }
  }));
  return { sent };
}

/* ---------- Meta (Facebook + Instagram) ---------- */
const GRAPH = "https://graph.facebook.com/v27.0";
const AUTO = ["reel", "fb"];                                   // posted automatically when connected
const CALLBACK = (Deno.env.get("SUPABASE_URL") || "") + "/functions/v1/notify/meta-callback";
const SCOPES = "pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_engagement,pages_read_user_content,instagram_basic,instagram_content_publish,instagram_manage_insights,business_management";
class GraphError extends Error { code?: number }
async function graph(path: string, params: Record<string, string>, token: string, method = "GET") {
  const q = new URLSearchParams(token ? { ...params, access_token: token } : params);
  const r = method === "GET" ? await fetch(GRAPH + path + "?" + q, { signal: AbortSignal.timeout(30000) })
    : await fetch(GRAPH + path, { method, body: q, signal: AbortSignal.timeout(30000) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new GraphError(j.error?.error_user_msg || j.error?.message || ("Meta answered " + r.status)); e.code = j.error?.code; throw e; }
  return j;
}
async function metaRow(): Promise<any> {
  const { data } = await sb.from("social_meta").select("*").eq("id", 1).maybeSingle();
  return data || null;
}
const metaSet = (patch: Record<string, unknown>) => sb.from("social_meta").upsert({ id: 1, ...patch, updated_at: new Date().toISOString() });
/* Instagram calls: try the Page token first, then the user token */
async function ig(path: string, params: Record<string, string>, m: any, method = "GET") {
  try { return await graph(path, params, m.page_token, method); }
  catch (e) { if (m.user_token && m.user_token !== m.page_token) return await graph(path, params, m.user_token, method); throw e; }
}
const errText = (e: unknown) => String((e as any)?.message || e).slice(0, 300);

async function metaStatus() {
  const m = await metaRow();
  return { connected: !!(m?.page_token && (m?.ig_id || m?.page_id)), hasApp: !!(m?.app_id && m?.app_secret), page: m?.page_name || "", ig: m?.ig_username || "",
    connectedAt: m?.connected_at || null, expires: m?.user_token_expires || null, error: m?.last_error || "", callback: CALLBACK };
}
async function metaStart(body: any, me: string) {
  const patch: Record<string, unknown> = {};
  if (body.app_id) patch.app_id = String(body.app_id).trim().slice(0, 40);
  if (body.app_secret) patch.app_secret = String(body.app_secret).trim().slice(0, 80);
  const ret = String(body.return_url || "");
  if (!/^https:\/\/[a-z0-9.-]+\.github\.io\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(ret)) return { error: "bad return address" };
  const state = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  await metaSet({ ...patch, oauth_state: state, oauth_user: me, oauth_return: ret, oauth_at: new Date().toISOString() });
  const m = await metaRow();
  if (!m?.app_id || !m?.app_secret) return { error: "Add the App ID and App Secret first." };
  // Plain consent by default. The IG_API_ONBOARDING wizard walks you through linking an
  // Instagram account to a Page, but it hands the session between instagram.com and
  // facebook.com, so a browser that blocks cross-site cookies drops you back on its first
  // screen after every Instagram login — an unbreakable loop with nothing to click.
  // Link the account once in Meta Business Suite instead; this flow only has to read it.
  // Set META_IG_ONBOARDING=1 to bring the wizard back.
  const q = new URLSearchParams({ client_id: m.app_id, redirect_uri: CALLBACK, state, response_type: "code", scope: SCOPES });
  if (Deno.env.get("META_IG_ONBOARDING") === "1") {
    q.set("extras", JSON.stringify({ setup: { channel: "IG_API_ONBOARDING" } }));
  }
  return { url: "https://www.facebook.com/v27.0/dialog/oauth?" + q };
}
async function metaCallback(url: URL) {
  const m = await metaRow();
  const back = (ok: boolean, why = "") => Response.redirect((m?.oauth_return || "https://wanyuuuuuu.github.io/gearizo-studio/") + "?meta=" + (ok ? "ok" : "err") + (why ? "&why=" + encodeURIComponent(why.slice(0, 160)) : "") + "#home", 302);
  const state = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
  if (!m || !m.oauth_state || state !== m.oauth_state || Date.now() - Date.parse(m.oauth_at || "0") > 20 * 60000) return back(false, "The sign-in link expired. Press Connect again.");
  await metaSet({ oauth_state: null });
  if (!code) return back(false, url.searchParams.get("error_description") || "Facebook sign-in was cancelled.");
  try {
    const short = await graph("/oauth/access_token", { client_id: m.app_id, client_secret: m.app_secret, redirect_uri: CALLBACK, code }, "");
    const long = await graph("/oauth/access_token", { grant_type: "fb_exchange_token", client_id: m.app_id, client_secret: m.app_secret, fb_exchange_token: short.access_token }, "");
    const pages = await graph("/me/accounts", { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" }, long.access_token);
    const list: any[] = pages.data || [];
    // Pick the Page deliberately. Whoever connects may admin several Pages — Gearizo, Tayarlo,
    // Hofmann, tayarDiskaun — and taking "the first one with an Instagram account" quietly
    // connects the studio to whichever Page happens to come back first. That is how Gearizo's
    // videos end up on Hofmann's account. Set META_PAGE_ID to the Page this studio posts as.
    const want = (Deno.env.get("META_PAGE_ID") || "").trim();
    const page = (want && list.find((p) => String(p.id) === want)) ||
                 list.find((p) => p.instagram_business_account) || list[0];
    if (!page) return back(false, "No Facebook Page came back. Tick the Gearizo Page when Facebook asks.");
    if (want && String(page.id) !== want) {
      return back(false, "Facebook didn't return the Page this studio posts as (" + want + "). " +
        "Press Connect again and tick that Page. Pages that did come back: " +
        (list.map((p) => p.name).join(", ") || "none") + ".");
    }
    await metaSet({ page_id: page.id, page_name: page.name, page_token: page.access_token, ig_id: page.instagram_business_account?.id || null,
      ig_username: page.instagram_business_account?.username || null, user_token: long.access_token,
      user_token_expires: long.expires_in ? new Date(Date.now() + Number(long.expires_in) * 1000).toISOString() : null,
      connected_by: m.oauth_user, connected_at: new Date().toISOString(), last_error: page.instagram_business_account ? null : "This Page has no Instagram business account linked." });
    return back(true);
  } catch (e) { await metaSet({ last_error: errText(e) }); return back(false, errText(e)); }
}
async function metaCheck() {
  const m = await metaRow();
  if (!m?.page_token) return { ok: false, error: "Not connected" };
  try {
    const page = await graph("/" + m.page_id, { fields: "name" }, m.page_token);
    let igName = "";
    if (m.ig_id) igName = (await ig("/" + m.ig_id, { fields: "username" }, m)).username || "";
    await metaSet({ page_name: page.name, ig_username: igName || m.ig_username, last_error: m.ig_id ? null : "This Page has no Instagram business account linked." });
    return { ok: true, page: page.name, ig: igName };
  } catch (e) { await metaSet({ last_error: errText(e) }); return { ok: false, error: errText(e) }; }
}
async function metaDisconnect() {
  await metaSet({ page_id: null, page_name: null, page_token: null, user_token: null, user_token_expires: null, ig_id: null, ig_username: null, connected_at: null, last_error: null });
  return { ok: true };
}

/* ---------- 7. TikTok: three Gearizo accounts, videos sent to their drafts ---------- */
// The NAS job uploads the video to the account's TikTok inbox at the scheduled time (nas/tiktok.py);
// the person then opens the TikTok notification, adds the caption and posts. Until the app passes
// TikTok's review this only works for the accounts added as Sandbox target users.
const TT_API = "https://open.tiktokapis.com/v2";
const TT_CALLBACK = (Deno.env.get("SUPABASE_URL") || "") + "/functions/v1/notify/tiktok-callback";
const TT_SCOPES = "user.info.basic,video.upload";
const TT_SLOTS: Record<string, string> = { tt_gz: "TT Main", tt_my: "TT CN", tt_sg: "TT SG" };
const RETURN_OK = /^https:\/\/[a-z0-9.-]+\.github\.io\/|^https:\/\/([a-z0-9-]+\.)*gearizo\.com\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i;
async function ttApp(): Promise<any> {
  const { data } = await sb.from("social_tiktok_app").select("*").eq("id", 1).maybeSingle();
  return data || null;
}
const ttAppSet = (patch: Record<string, unknown>) => sb.from("social_tiktok_app").upsert({ id: 1, ...patch, updated_at: new Date().toISOString() });
const ttSet = (slot: string, patch: Record<string, unknown>) => sb.from("social_tiktok").update({ ...patch, updated_at: new Date().toISOString() }).eq("slot", slot);
async function ttToken(app: any, params: Record<string, string>) {
  const r = await fetch(TT_API + "/oauth/token/", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: app.client_key, client_secret: app.client_secret, ...params }), signal: AbortSignal.timeout(30000) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || j.error || !j.access_token) throw new Error(j.error_description || j.error || ("TikTok answered " + r.status));
  return j;
}
async function ttGet(path: string, token: string, body?: unknown) {
  const r = await fetch(TT_API + path, { method: body === undefined ? "GET" : "POST", signal: AbortSignal.timeout(30000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j: any = await r.json().catch(() => ({}));
  if (j.error && j.error.code && j.error.code !== "ok") throw new Error(j.error.code + (j.error.message ? ": " + j.error.message : ""));
  if (!r.ok) throw new Error("TikTok answered " + r.status);
  return j.data || {};
}
const iso = (secs: unknown) => new Date(Date.now() + Number(secs || 0) * 1000).toISOString();
async function ttStatus() {
  const app = await ttApp();
  const { data: rows } = await sb.from("social_tiktok").select("slot,display_name,avatar_url,connected_at,refresh_expires_at,last_error");
  const accounts: Record<string, unknown> = {};
  for (const slot of Object.keys(TT_SLOTS)) {
    const r: any = (rows || []).find((x: any) => x.slot === slot);
    accounts[slot] = r ? { connected: true, name: r.display_name || "", avatar: r.avatar_url || "", connectedAt: r.connected_at, expires: r.refresh_expires_at, error: r.last_error || "" }
      : { connected: false };
  }
  return { hasApp: !!(app?.client_key && app?.client_secret), callback: TT_CALLBACK, error: app?.last_error || "", accounts };
}
async function ttStart(body: any, me: string) {
  const slot = String(body.slot || "");
  if (!TT_SLOTS[slot]) return { error: "Pick TT Main, TT CN or TT SG." };
  const ret = String(body.return_url || "");
  if (!RETURN_OK.test(ret)) return { error: "bad return address" };
  const patch: Record<string, unknown> = {};
  if (body.client_key) patch.client_key = String(body.client_key).trim().slice(0, 64);
  if (body.client_secret) patch.client_secret = String(body.client_secret).trim().slice(0, 128);
  const state = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  await ttAppSet({ ...patch, oauth_state: state, oauth_slot: slot, oauth_user: me, oauth_return: ret, oauth_at: new Date().toISOString() });
  const app = await ttApp();
  if (!app?.client_key || !app?.client_secret) return { error: "Add the TikTok Client key and Client secret first." };
  // disable_auto_auth=1 always shows TikTok's consent page, so whoever connects sees which account
  // they are signed in as before it is linked to this slot.
  const q = new URLSearchParams({ client_key: app.client_key, scope: TT_SCOPES, response_type: "code", redirect_uri: TT_CALLBACK, state, disable_auto_auth: "1" });
  return { url: "https://www.tiktok.com/v2/auth/authorize/?" + q };
}
async function ttCallback(url: URL) {
  const app = await ttApp();
  const slot = app?.oauth_slot || "";
  const back = (ok: boolean, why = "") => Response.redirect((app?.oauth_return || "https://wanyuuuuuu.github.io/gearizo-studio/") + "?tiktok=" + (ok ? "ok" : "err") +
    "&slot=" + encodeURIComponent(slot) + (why ? "&why=" + encodeURIComponent(why.slice(0, 160)) : "") + "#home", 302);
  const state = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
  if (!app || !app.oauth_state || state !== app.oauth_state || Date.now() - Date.parse(app.oauth_at || "0") > 20 * 60000) return back(false, "The sign-in link expired. Press Connect again.");
  await ttAppSet({ oauth_state: null });
  if (!code) return back(false, url.searchParams.get("error_description") || "TikTok sign-in was cancelled.");
  try {
    const t = await ttToken(app, { code, grant_type: "authorization_code", redirect_uri: TT_CALLBACK });
    if (!String(t.scope || "").split(",").includes("video.upload")) return back(false, "TikTok didn't allow sending videos. Press Connect again and allow everything.");
    let user: any = {};
    try { user = (await ttGet("/user/info/?fields=open_id,display_name,avatar_url", t.access_token)).user || {}; } catch (_) { /* the name is only for show */ }
    // One TikTok account, one slot: connecting @gearizomy as TT SG would send Singapore videos to Malaysia.
    const { data: other } = await sb.from("social_tiktok").select("slot").eq("open_id", t.open_id).neq("slot", slot).maybeSingle();
    if (other) return back(false, "That TikTok account (" + (user.display_name || "same account") + ") is already connected as " + TT_SLOTS[other.slot] +
      ". Sign out of TikTok, then connect " + TT_SLOTS[slot] + " with its own account.");
    const { error } = await sb.from("social_tiktok").upsert({ slot, open_id: t.open_id, display_name: user.display_name || null, avatar_url: user.avatar_url || null,
      scope: t.scope || "", access_token: t.access_token, access_expires_at: iso(t.expires_in), refresh_token: t.refresh_token, refresh_expires_at: iso(t.refresh_expires_in),
      connected_by: app.oauth_user, connected_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await ttAppSet({ last_error: null });
    return back(true);
  } catch (e) { await ttAppSet({ last_error: errText(e) }); return back(false, errText(e)); }
}
async function ttDisconnect(slot: string) {
  if (!TT_SLOTS[slot]) return { error: "unknown account" };
  await sb.from("social_tiktok").delete().eq("slot", slot);
  return { ok: true };
}
/* Access tokens last 24 h. postdue runs every minute and renews any that end within two hours. */
async function ttRefresh() {
  const soon = new Date(Date.now() + 2 * 3600000).toISOString();
  const { data: rows } = await sb.from("social_tiktok").select("slot,refresh_token,refresh_expires_at,last_error").lt("access_expires_at", soon);
  if (!rows?.length) return 0;
  const app = await ttApp();
  if (!app?.client_key || !app?.client_secret) return 0;
  let n = 0;
  for (const r of rows as any[]) {
    if (!r.refresh_token || Date.parse(r.refresh_expires_at || "0") < Date.now()) {
      if (!r.last_error) await ttSet(r.slot, { last_error: "TikTok sign-in ended. Connect " + TT_SLOTS[r.slot] + " again." });
      continue;
    }
    try {
      const t = await ttToken(app, { grant_type: "refresh_token", refresh_token: r.refresh_token });
      await ttSet(r.slot, { access_token: t.access_token, access_expires_at: iso(t.expires_in), refresh_token: t.refresh_token || r.refresh_token,
        refresh_expires_at: t.refresh_expires_in ? iso(t.refresh_expires_in) : r.refresh_expires_at, last_error: null });
      n++;
    } catch (e) { await ttSet(r.slot, { last_error: "Couldn't renew the TikTok sign-in: " + errText(e) }); }
  }
  return n;
}
/* Follow a draft after the NAS has sent it: SEND_TO_USER_INBOX → in drafts, PUBLISH_COMPLETE → posted. */
async function ttFollow(itemId: string, job: any, slots: string[]) {
  const live = slots.filter((s) => ["sent", "inbox"].includes(job[s]?.state) && job[s]?.publish_id && Date.now() - Number(job[s].at || 0) < 7 * 86400000);
  if (!live.length) return;
  const { data: rows } = await sb.from("social_tiktok").select("slot,access_token").in("slot", live);
  for (const s of live) {
    const tok = (rows || []).find((x: any) => x.slot === s)?.access_token;
    if (!tok) continue;
    try {
      const d = await ttGet("/post/publish/status/fetch/", tok, { publish_id: job[s].publish_id });
      const next = d.status === "PUBLISH_COMPLETE" ? "posted" : d.status === "SEND_TO_USER_INBOX" ? "inbox" : d.status === "FAILED" ? "failed" : job[s].state;
      if (next === job[s].state) continue;
      job[s] = { ...job[s], state: next, ...(next === "failed" ? { error: "TikTok: " + (d.fail_reason || "failed"), tries: 99 } : {}), checked: Date.now() };
      await sb.rpc("doc_merge", { c: "postjobs", i: itemId, patch: { [s]: job[s] } });
    } catch (_) { /* try again next minute */ }
  }
}

/* ---------- 6. Writing the caption (action "caption") ---------- */
// The caption field feeds straight into Instagram and Facebook: nas/autopost.py sends it as the
// Reel caption and the Page video description. So this only writes text back to the person's
// screen — it saves nothing and posts nothing. They read it, edit it, and the Publish tab saves
// it the way it always has.

const CAP_LIMIT: Record<string, number> = { reel: 2200, carousel: 2200, story: 1000, fb: 2000, fbstory: 1000, tiktok: 2200, tt_gz: 2200, tt_my: 2200, tt_sg: 2200, shop: 500 };
const CAP_LANG: Record<string, string> = { en: "English", manglish: "Manglish", bm: "Bahasa Malaysia", zh: "中文" };

// Fallbacks. To change the voice without redeploying, put a row in docs with
// collection 'settings', id 'caption' and keys { voice, hashtags } — see supabase/caption.sql.
const CAP_VOICE = [
  "Open on a problem a Malaysian driver actually has. First line, no wind-up.",
  "Short sentences. No hype words.",
  "Say the product name once, plainly. Gearizo is an officially authorised distributor of",
  "Michelin Lifestyle accessories — never imply Michelin made the vehicle or its parts, and",
  "make no tyre-performance claims.",
  "English: everyday Malaysian English. No slang that reads as try-hard.",
  "Manglish: lah, kan, ya only where a real person would say them.",
  "Bahasa Malaysia: plain spoken BM, not Dewan register.",
  "中文：用大马华语的语法和语气（「有」+动词、多过、罢了、句末咯、转不到／救不到、人家），",
  "不夹马来文词汇；battery、alternator、dashcam、jump、check 这类英文词照日常习惯保留。",
  "End with one clear next step: what to check, or where to buy.",
  "Never state a price, a discount or promo terms.",
].join("\n");

// How emoji are used. Kept apart from the voice so an older voice saved in settings (which said
// "one emoji at most") can't switch them off; settings 'caption' key "emoji" overrides this text.
const CAP_EMOJI = "Use 2 to 4 emoji that fit what is said (🚗 🔋 🛞 ✈️ 🎁 ✅ 👉 and the like): at the start of a line " +
  "or right after the point they illustrate, never several in a row, never in place of a word.";

// Always on every caption, then the AI adds tags that fit this video. Settings key "brandTags" overrides.
const CAP_BRAND_TAGS = "#Gearizo #MichelinLifestyle";
// Used only when the AI's own tags can't be read. Settings key "hashtags" (per language) overrides.
const CAP_TAGS: Record<string, string> = {
  en: "#Gearizo #MichelinLifestyle #CarAccessories #CarCareMY #Malaysia",
  manglish: "#Gearizo #MichelinLifestyle #KeretaMalaysia #CarAccessoriesMY #TipsKereta",
  bm: "#Gearizo #MichelinLifestyle #AksesoriKereta #TipsKereta #KeselamatanJalanRaya",
  zh: "#Gearizo #MichelinLifestyle #汽车配件 #马来西亚车主 #用车知识",
};

// Which AI writes it: OpenAI when OPENAI_API_KEY is set (model OPENAI_MODEL, default gpt-5.4-mini;
// OPENAI_REASONING none|low|medium|off, default none),
// otherwise Claude (ANTHROPIC_API_KEY, ANTHROPIC_MODEL). CAPTION_PROVIDER=openai|anthropic overrides.
function captionAI(): { name: string; key: string } | null {
  const oa = Deno.env.get("OPENAI_API_KEY") || "", an = Deno.env.get("ANTHROPIC_API_KEY") || "";
  const want = (Deno.env.get("CAPTION_PROVIDER") || "").toLowerCase();
  if (want === "anthropic" && an) return { name: "anthropic", key: an };
  if (want === "openai" && oa) return { name: "openai", key: oa };
  if (oa) return { name: "openai", key: oa };
  if (an) return { name: "anthropic", key: an };
  return null;
}
async function askAI(ai: { name: string; key: string }, prompt: string): Promise<{ text?: string; error?: string }> {
  const who = ai.name === "openai" ? "OpenAI" : "Claude";
  try {
    // A caption needs no thinking time. Newer OpenAI models (gpt-6-luna) reason at "medium" unless told
    // otherwise, and those hidden tokens count against max_completion_tokens: enough of them and the
    // caption comes back empty. So ask for OPENAI_REASONING (default "none"); a model that doesn't take
    // the setting gets the request again without it.
    const oaBody = (effort: string) => JSON.stringify({ model: Deno.env.get("OPENAI_MODEL") || "gpt-5.4-mini", max_completion_tokens: 4096,
      ...(effort ? { reasoning_effort: effort } : {}), messages: [{ role: "user", content: prompt }] });
    const oaCall = (effort: string) => fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", signal: AbortSignal.timeout(60000),
      headers: { Authorization: "Bearer " + ai.key, "Content-Type": "application/json" }, body: oaBody(effort) });
    let res: Response;
    if (ai.name === "openai") {
      const effort = (Deno.env.get("OPENAI_REASONING") ?? "none").trim();
      res = await oaCall(effort === "off" ? "" : effort);
      if (res.status === 400 && effort && effort !== "off") {
        const why = await res.clone().text();
        if (/reasoning/i.test(why)) res = await oaCall("");
      }
    } else res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST", signal: AbortSignal.timeout(60000),
          headers: { "x-api-key": ai.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model: Deno.env.get("ANTHROPIC_MODEL") || "claude-sonnet-4-5", max_tokens: 1024,
            messages: [{ role: "user", content: prompt }] }),
        });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      if (res.status === 401) return { error: "The " + who + " API key was rejected." };
      if (res.status === 429) return { error: who + ": too many requests or no credit left. Try again in a moment, or check the account's billing." };
      return { error: who + " returned " + res.status + ". " + detail };
    }
    const out = await res.json();
    const text = ai.name === "openai" ? String(out.choices?.[0]?.message?.content || "")
      : (out.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    return { text: text.trim() };
  } catch (e) {
    return { error: "Couldn't reach " + who + ": " + errText(e) };
  }
}
// The tags the AI suggests, cleaned: one word each (letters, digits, _ in any script), no repeats
// (any case), none of the brand tags again, at most `max`.
function cleanTags(raw: unknown, brand: string[], max: number): string[] {
  const list = Array.isArray(raw) ? raw : String(raw || "").split(/[\s,]+/);
  const seen = new Set(brand.map((t) => t.toLowerCase()));
  const out: string[] = [];
  for (const r of list) {
    const t = "#" + String(r || "").trim().replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
    if (t.length < 3 || t.length > 40 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
// The AI answers {"caption": "...", "hashtags": [...]}; a model that wraps it in ``` or adds a word
// around it still parses. Anything else is taken as the caption alone.
function readCaptionReply(text: string): { caption: string; hashtags: unknown } {
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      if (typeof j.caption === "string") return { caption: j.caption, hashtags: j.hashtags };
    } catch (_) { /* not JSON after all */ }
  }
  return { caption: text, hashtags: null };
}

async function writeCaption(body: any) {
  const ai = captionAI();
  if (!ai) return { error: "Caption writing isn't set up yet: add OPENAI_API_KEY (or ANTHROPIC_API_KEY) in Supabase secrets." };

  const title = String(body.title || "").trim();
  if (!title) return { error: "Give the item a title first — that's what the caption is about." };

  const lang = CAP_LANG[String(body.lang || "")] ? String(body.lang) : "en";
  const pl: string[] = (Array.isArray(body.platforms) ? body.platforms : []).filter((p: string) => CAP_LIMIT[p]);
  // Write to the tightest limit among the chosen platforms, so one caption fits everywhere it goes.
  const limit = pl.length ? Math.min(...pl.map((p) => CAP_LIMIT[p])) : CAP_LIMIT.reel;

  let voice = CAP_VOICE, fallback = CAP_TAGS[lang] || CAP_TAGS.en, emoji = CAP_EMOJI, brandRaw = CAP_BRAND_TAGS;
  const { data: st } = await sb.from("docs").select("data").eq("collection", "settings").eq("id", "caption").maybeSingle();
  const s: any = st?.data || {};
  if (typeof s.voice === "string" && s.voice.trim()) voice = s.voice.trim();
  // The first saved voice (supabase/caption.sql) limited emoji to one; the emoji rule below now decides.
  voice = voice.replace(/\s*One emoji at most, usually none\.?/i, "");
  if (typeof s.emoji === "string" && s.emoji.trim()) emoji = s.emoji.trim();
  if (s.hashtags && typeof s.hashtags[lang] === "string") fallback = s.hashtags[lang];
  if (typeof s.brandTags === "string") brandRaw = s.brandTags;
  const brand = cleanTags(brandRaw, [], 5);

  const TOPIC_MAX = 6;
  const budget = Math.max(120, limit - (brand.join(" ").length + TOPIC_MAX * 22) - 2);
  // On a rewrite the box holds the old caption with its hashtags: keep the words, let the tags be new.
  const current = String(body.current || "").replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  const steer = String(body.steer || "").trim();

  const prompt = [
    "You write short-form social captions for Gearizo, the officially authorised Michelin Lifestyle",
    "accessories distributor for Malaysia and Singapore.",
    "",
    "VIDEO: " + title,
    body.notes ? "NOTES FROM THE PLANNER: " + String(body.notes).slice(0, 2000) : "",
    pl.length ? "GOING TO: " + pl.map((p) => PLAT[p] || p).join(", ") : "",
    "LANGUAGE: " + CAP_LANG[lang],
    "LENGTH: the caption at most " + budget + " characters, hashtags not counted.",
    "",
    "HOUSE VOICE:",
    voice,
    "",
    "EMOJI: " + emoji,
    "",
    "HASHTAGS: suggest 4 to 6 that fit THIS video: the product and what it does, the problem or moment it",
    "solves, the occasion or season if there is one, and what Malaysian drivers actually search, in the",
    "caption's language or English. Mix one or two broad tags with specific ones. Not these, they are added",
    "anyway: " + brand.join(" ") + ". No spam tags (#follow, #like4like, #viral, #fyp).",
    "",
    current ? "REWRITE THIS, keeping what works (new hashtags):\n" + current.slice(0, 4000) + "\n" : "",
    steer ? "THE PERSON ASKS: " + steer.slice(0, 500) + "\n" : "",
    "Answer with JSON only, no code fence: {\"caption\": \"the caption, no hashtags in it\", \"hashtags\": [\"#Tag\", ...]}",
  ].filter(Boolean).join("\n");

  const got = await askAI(ai, prompt);
  if (got.error) return { error: got.error };
  const reply = readCaptionReply(got.text || "");
  // Tags the AI left inside the caption move to the tag list, so nothing appears twice.
  const inline = reply.caption.match(/#[\p{L}\p{N}_]+/gu) || [];
  let text = reply.caption.replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, "").replace(/^["“”']+|["“”']+$/g, "").trim();
  if (!text) return { error: "The AI came back empty. Try again." };
  if (text.length > budget) text = text.slice(0, budget).trimEnd();
  let topic = cleanTags([...(Array.isArray(reply.hashtags) ? reply.hashtags : []), ...inline], brand, TOPIC_MAX);
  if (!topic.length) topic = cleanTags(fallback, brand, TOPIC_MAX);   // the AI gave none we could use
  let tags = [...brand, ...topic].join(" ");
  while (text.length + tags.length + 2 > limit && topic.length > 1) { topic = topic.slice(0, -1); tags = [...brand, ...topic].join(" "); }

  return { caption: text, hashtags: tags, combined: text + "\n\n" + tags, limit, used: text.length + tags.length + 2, lang };
}

/* The Posted page's review (action "posted_review"): the app sends one line per post with its numbers and the
   group medians it already worked out; this writes back what worked, what didn't and what to do next month.
   Nothing is saved here; the app keeps the text for the person who asked. */
async function postedReview(body: any) {
  const ai = captionAI();
  if (!ai) return { error: "The AI review isn't set up yet: add OPENAI_API_KEY (or ANTHROPIC_API_KEY) in Supabase secrets." };
  const posts = String(body.posts || "").slice(0, 16000), groups = String(body.groups || "").slice(0, 4000);
  if (!posts.trim()) return { error: "No posts with numbers to review." };
  const zh = body.lang === "zh";
  const prompt = [
    "You are the social media analyst for Gearizo, the officially authorised Michelin Lifestyle accessories distributor",
    "in Malaysia and Singapore (car accessories: inflators, jump starters, phone holders, neck pillows, seat mats, air fresheners).",
    "Content goes to Instagram Reels, a Facebook Page and TikTok. The team is two people, so advice must be doable.",
    "",
    "PERIOD: " + String(body.period || "").slice(0, 80),
    "POSTS (code | title | date | day and hour | series | language | footage | platforms | numbers):",
    posts,
    "",
    "MEDIANS BY GROUP:",
    groups,
    "",
    "ER = (likes + comments + shares + saves) / reach (or views). Avg watch = seconds watched per view, of the video's length.",
    "Compare posts against each other, not against outside benchmarks. Say when a sample is too small to trust.",
    "",
    "Write the review in " + (zh ? "Chinese (Malaysian Mandarin)" : "English") + ", plain text, no markdown symbols except '- ' for list items. Sections, each with a short title line:",
    "1. " + (zh ? "总结" : "Summary") + ": 2 to 3 sentences with the key numbers.",
    "2. " + (zh ? "做得好的" : "What worked") + ": up to 3 posts by code and why they likely worked (topic, hook, format, timing).",
    "3. " + (zh ? "要改进的" : "What didn't") + ": up to 3 posts or patterns, and the likely reason.",
    "4. " + (zh ? "下个月要做的" : "Next month") + ": 5 concrete actions (content ideas tied to products, hook changes, posting days and times, platform focus, which post to boost with ads).",
    "5. " + (zh ? "要测试的" : "To test") + ": 2 small experiments with what to measure.",
    zh ? "中文用大马华语的语法和语气，不夹马来文词汇；battery、alternator、dashcam、jump、check、hook、reels 这类英文词照日常习惯保留。" : "",
    "Never invent numbers that are not in the data. At most 380 words.",
  ].filter(Boolean).join("\n");
  const got = await askAI(ai, prompt);
  if (got.error) return { error: got.error };
  const text = (got.text || "").replace(/^```[a-z]*\n?|```$/g, "").replace(/\*\*/g, "").trim();
  return text ? { text } : { error: "The AI came back empty. Try again." };
}

/* Scheduled posts that are due: publish what was uploaded, then remind about anything left, once */
async function postDue() {
  const now = Date.now();
  try { await ttRefresh(); } catch (_) { /* never let TikTok hold up Instagram */ }
  const { data: rows } = await sb.from("docs").select("id,data").eq("collection", "items").eq("data->>status", "scheduled");
  const due = (rows || []).filter((r: any) => Number(r.data?.postAt) > 0 && Number(r.data.postAt) <= now + 60000);
  if (!due.length) return { due: 0 };
  const m = await metaRow(), linked = !!m?.page_token;
  const roleOf = await roles();
  let sent = 0;
  const out: any[] = [];
  for (const r of due) {
    const d = r.data || {};
    const pl: string[] = Array.isArray(d.platforms) ? d.platforms : [];
    const { data: jr } = await sb.from("docs").select("data").eq("collection", "postjobs").eq("id", r.id).maybeSingle();
    const job: any = jr?.data || { item: r.id };
    let changed = false;
    // Instagram: the Reel container ("ig") and the picture carousel ("carousel") both wait, uploaded, for
    // their time and are published the same way.
    for (const [plat, key, what] of [["reel", "ig", "video"], ["carousel", "carousel", "pictures"]] as const) {
      if (!(linked && pl.includes(plat) && job[key]?.state === "uploaded" && m.ig_id)) continue;
      try {
        const st = (await ig("/" + job[key].container, { fields: "status_code" }, m)).status_code;
        if (st === "FINISHED") {
          const pub = await ig("/" + m.ig_id + "/media_publish", { creation_id: job[key].container }, m, "POST");
          let link = ""; try { link = (await ig("/" + pub.id, { fields: "permalink" }, m)).permalink || ""; } catch (_) { /* link is optional */ }
          job[key] = { ...job[key], state: "posted", media: pub.id, permalink: link, at: now }; changed = true;
        } else if (st === "ERROR" || st === "EXPIRED" || now - Number(d.postAt) > 30 * 60000) {
          job[key] = { ...job[key], state: "failed", error: st === "IN_PROGRESS" ? "Instagram was still processing the " + what : "Instagram couldn't use the " + what + " (" + st + ")", at: now }; changed = true;
        }
      } catch (e) { job[key] = { ...job[key], state: "failed", error: errText(e), at: now }; changed = true; }
    }
    // Facebook Story: uploaded ahead by the Mac, published now (Facebook can't schedule a story).
    if (linked && pl.includes("fbstory") && job.fbstory?.state === "uploaded" && m.page_id) {
      const fs = job.fbstory, late = now - Number(d.postAt) > 30 * 60000;
      try {
        if (fs.kind === "video") {
          const st = (await graph("/" + fs.video, { fields: "status" }, m.page_token)).status || {};
          const vs = st.video_status, proc = st.processing_phase?.status;
          if (vs === "ready" || proc === "complete") {
            const r = await graph("/" + m.page_id + "/video_stories", { upload_phase: "finish", video_id: fs.video }, m.page_token, "POST");
            job.fbstory = { ...fs, state: "posted", post: String(r.post_id || ""), at: now }; changed = true;
          } else if (vs === "error" || vs === "expired" || proc === "error" || late) {
            job.fbstory = { ...fs, state: "failed", error: vs === "expired" ? "Facebook let the uploaded story video expire" :
              st.processing_phase?.error?.message || (late ? "Facebook was still processing the story video" : "Facebook couldn't use the story video"), at: now }; changed = true;
          }
        } else {
          const posts: string[] = [...(fs.posts || [])];
          for (const ph of (fs.photos || []).slice(posts.length)) {
            const r = await graph("/" + m.page_id + "/photo_stories", { photo_id: String(ph) }, m.page_token, "POST");
            posts.push(String(r.post_id || ""));
          }
          job.fbstory = { ...fs, state: "posted", posts, at: now }; changed = true;
        }
        if (job.fbstory.state === "posted") {
          try {   // the story's own link, for the app; optional
            const want = new Set([job.fbstory.post, ...(job.fbstory.posts || [])].filter(Boolean));
            const list = (await graph("/" + m.page_id + "/stories", { since: String(Math.floor(now / 1000) - 3600) }, m.page_token)).data || [];
            const hit = list.find((x: any) => want.has(String(x.post_id)));
            if (hit?.url) job.fbstory.permalink = hit.url;
          } catch (_) { /* link is optional */ }
        }
      } catch (e) { job.fbstory = { ...job.fbstory, state: "failed", error: errText(e), at: now }; changed = true; }
    }
    if (linked && pl.includes("fb") && job.fb?.state === "scheduled") {
      let link = "";
      try { const v = await graph("/" + job.fb.video, { fields: "permalink_url" }, m.page_token); link = v.permalink_url ? (String(v.permalink_url).startsWith("http") ? v.permalink_url : "https://www.facebook.com" + v.permalink_url) : ""; } catch (_) { /* optional */ }
      job.fb = { ...job.fb, state: "posted", permalink: link, at: now }; changed = true;
    }
    if (changed) await sb.from("docs").upsert({ collection: "postjobs", id: r.id, data: job });
    const tts = pl.filter((p) => TT_SLOTS[p]);
    if (tts.length && jr) await ttFollow(r.id, job, tts);
    if (job.ig?.state === "uploaded" || job.carousel?.state === "uploaded" || job.fbstory?.state === "uploaded") continue;   // Instagram still processing: try again next minute
    const done = (p: string) => (p === "reel" && job.ig?.state === "posted") || (p === "carousel" && job.carousel?.state === "posted") ||
      (p === "fb" && job.fb?.state === "posted") || (!!TT_SLOTS[p] && job[p]?.state === "posted") ||
      (p === "story" && Number(d.storyAt) > 0) || (p === "fbstory" && job.fbstory?.state === "posted");   // the Story is reshared by hand and marked in the app
    const left = pl.filter((p) => !done(p));
    if (pl.length && !left.length) {
      const link = job.ig?.permalink || job.carousel?.permalink || job.fb?.permalink || "";
      await sb.from("docs").update({ data: { ...d, status: "posted", postedAt: now, postedBy: "auto", postUrl: d.postUrl || link, remindedAt: now } }).eq("collection", "items").eq("id", r.id);
      out.push({ id: r.id, posted: true });
      continue;
    }
    if (Number(d.remindedAt)) continue;
    await sb.from("docs").update({ data: { ...d, remindedAt: now } }).eq("collection", "items").eq("id", r.id);
    const fails: string[] = [];
    if (job.ig?.state === "failed") fails.push("Instagram: " + job.ig.error);
    if (job.fb?.state === "failed") fails.push("Facebook: " + job.fb.error);
    if (job.carousel?.state === "failed") fails.push("Instagram carousel: " + job.carousel.error);
    if (job.fbstory?.state === "failed") fails.push("Facebook Story: " + job.fbstory.error);
    for (const s of tts) if (job[s]?.state === "failed") fails.push(TT_SLOTS[s] + ": " + job[s].error);
    if (linked && !fails.length && left.some((p) => AUTO.includes(p))) fails.push("the video wasn't uploaded in time (is the Mac on and the NAS connected?)");
    else if (linked && !fails.length && left.includes("carousel") && !job.carousel) fails.push("the pictures weren't sent to Instagram in time (is the Mac on?)");
    else if (linked && !fails.length && left.includes("fbstory") && !job.fbstory) fails.push("the Facebook Story wasn't uploaded in time (is the Mac on?)");
    const auto = pl.filter(done).map((p) => PLAT[p] || p);
    const title = (d.code ? d.code + " " : "") + (d.title || "a video");
    const where = (p: string) => (PLAT[p] || p) + (TT_SLOTS[p] && ["sent", "inbox"].includes(job[p]?.state) ? " (it's in your TikTok drafts)" : "") +
      (p === "story" && pl.some((x) => x === "reel" || x === "carousel") ? " (reshare the post and add the link sticker)" : "");
    const body = `Time to post ${title} on ${left.map(where).join(", ")}` + (auto.length ? ` (${auto.join(", ")} went out automatically)` : "") +
      (fails.length ? `. Auto-post didn't work: ${fails.join("; ")}` : ". The caption is ready in the app.");
    sent += (await send({ role: (d.team === "ecomm" || d.team === "both" ? d.team : "marketing") as Role, body, url: "./#review/" + r.id, tag: "post-" + r.id }, null, roleOf)).sent;
  }
  return { due: due.length, sent, out };
}

/* gearizo.com products for the IG Story CTA. The store's public catalog is read here (the browser can't,
   cross-site), and each product's Shopee link, pasted once in the app, is kept in docs settings/shopee_links. */
const SHOP = "https://gearizo.com";
let shopCache: { at: number; list: any[] } | null = null;
async function shopCatalog() {
  if (shopCache && Date.now() - shopCache.at < 15 * 60000) return shopCache.list;
  const list: any[] = [];
  for (let page = 1; page <= 8; page++) {
    const r = await fetch(`${SHOP}/products.json?limit=250&page=${page}`, { headers: { accept: "application/json" } });
    if (!r.ok) { if (list.length) break; throw new Error("gearizo.com answered " + r.status); }
    const ps = (await r.json())?.products || [];
    for (const p of ps) if (p?.handle) list.push({ handle: String(p.handle), title: String(p.title || p.handle) });
    if (ps.length < 250) break;
  }
  list.sort((a, b) => a.title.localeCompare(b.title));
  shopCache = { at: Date.now(), list };
  return list;
}
async function shopLinks(): Promise<Record<string, string>> {
  const { data } = await sb.from("docs").select("data").eq("collection", "settings").eq("id", "shopee_links").maybeSingle();
  return (data?.data as Record<string, string>) || {};
}
async function shopProducts() {
  const links = await shopLinks();
  try {
    const list = await shopCatalog();
    return { products: list.map((p) => ({ ...p, url: SHOP + "/products/" + p.handle, shopee: links[p.handle] || "" })) };
  } catch (e) { return { products: [], error: errText(e) }; }
}
async function shopLink(body: any) {
  const h = String(body.handle || "").trim(), u = String(body.shopee || "").trim();
  if (!/^[a-z0-9][a-z0-9-]{0,200}$/i.test(h)) return { error: "Unknown product." };
  if (u && !/^https:\/\/(\S+\.)?(shopee\.com\.my|shopee\.sg|shp\.ee)\/\S*$/i.test(u)) return { error: "That isn't a Shopee link." };
  const links = await shopLinks();
  if (u) links[h] = u.slice(0, 500); else delete links[h];
  const { error } = await sb.from("docs").upsert({ collection: "settings", id: "shopee_links", data: links });
  return error ? { error: error.message } : { ok: true };
}

/* ---------- 2. Google Calendar → busy times (only start and end are kept) ---------- */
function busyFromIcs(text: string, fromMs: number, toMs: number, tzOffsetMinutes = 480): number[][] {
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const tz of comp.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);
  const overrides: Record<string, any[]> = {}, masters: any[] = [];
  for (const v of comp.getAllSubcomponents("vevent")) {
    if (v.hasProperty("recurrence-id")) (overrides[v.getFirstPropertyValue("uid")] ||= []).push(v);
    else masters.push(v);
  }
  const ms = (t: any) => t.isDate ? Date.UTC(t.year, t.month - 1, t.day) - tzOffsetMinutes * 60000 : t.toJSDate().getTime();
  const out: number[][] = [];
  const add = (s: number, e: number, transp: string, status: string) => {
    if (status === "CANCELLED" || transp === "TRANSPARENT") return;
    if (!(e > s) || e <= fromMs || s >= toMs) return;
    out.push([Math.max(s, fromMs), Math.min(e, toMs)]);
  };
  for (const v of masters) {
    const ev = new ICAL.Event(v, { exceptions: overrides[v.getFirstPropertyValue("uid")] || [] });
    const transp = String(v.getFirstPropertyValue("transp") || "OPAQUE").toUpperCase();
    const status = String(v.getFirstPropertyValue("status") || "").toUpperCase();
    if (!ev.isRecurring()) { add(ms(ev.startDate), ms(ev.endDate || ev.startDate), transp, status); continue; }
    const it = ev.iterator();
    for (let next: any, n = 0; (next = it.next()) && n < 50000; n++) {
      if (ms(next) >= toMs) break;
      const det = ev.getOccurrenceDetails(next), c = det.item.component;
      add(ms(det.startDate), ms(det.endDate),
        String(c.getFirstPropertyValue("transp") || transp).toUpperCase(),
        String(c.getFirstPropertyValue("status") || status).toUpperCase());
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  const merged: number[][] = [];
  for (const [s, e] of out) { const last = merged[merged.length - 1]; if (last && s <= last[1]) last[1] = Math.max(last[1], e); else merged.push([s, e]); }
  return merged;
}

async function calsync(onlyUser?: string) {
  let q = sb.from("calendar_links").select("user_id,ics_url");
  if (onlyUser) q = q.eq("user_id", onlyUser);
  const { data: links } = await q;
  const from = Date.now() - 86400000, to = Date.now() + 45 * 86400000;
  const results: any[] = [];
  for (const l of links || []) {
    const uid = l.user_id as string;
    try {
      let blocks: number[][] = [];
      if (l.ics_url) {
        const url = String(l.ics_url).replace(/^webcal:\/\//i, "https://");
        if (!/^https:\/\//i.test(url)) throw new Error("The link must start with https://");
        const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Gearizo calendar sync" } });
        if (!r.ok) throw new Error(`Google answered ${r.status}. Check the link is the "secret address in iCal format".`);
        const text = await r.text();
        if (text.length > 8_000_000) throw new Error("That calendar is too big to read.");
        if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That link isn't an iCal calendar.");
        blocks = busyFromIcs(text, from, to);
      }
      await sb.from("docs").delete().eq("collection", "busy").eq("data->>user", uid);
      if (blocks.length) await sb.from("docs").insert(blocks.slice(0, 2000).map(([s, e], i) => ({ collection: "busy", id: `${uid}-${i}`, data: { user: uid, start: s, end: e } })));
      await sb.from("calendar_links").update({ last_sync: new Date().toISOString(), last_error: null }).eq("user_id", uid);
      results.push({ user: uid.slice(0, 8), busy: blocks.length });
    } catch (e: any) {
      await sb.from("calendar_links").update({ last_sync: new Date().toISOString(), last_error: String(e?.message || e).slice(0, 300) }).eq("user_id", uid);
      results.push({ user: uid.slice(0, 8), error: String(e?.message || e) });
    }
  }
  return results;
}

/* ---------- 3. a person's shoots as an iCal feed for Google Calendar ---------- */
const icsTime = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
async function feed(token: string) {
  const { data: link } = await sb.from("calendar_links").select("user_id").eq("feed_token", token).maybeSingle();
  if (!link) return new Response("not found", { status: 404 });
  const { data: rows } = await sb.from("docs").select("id,data").eq("collection", "shoots").contains("data", { talent: [link.user_id] });
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Gearizo//Shoots//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Gearizo shoots", "X-PUBLISHED-TTL:PT1H"];
  for (const r of rows || []) {
    const d = r.data || {};
    if (!["proposed", "confirmed"].includes(d.status) || !d.start || !d.end) continue;
    lines.push("BEGIN:VEVENT", `UID:${r.id}@gearizo`, `DTSTAMP:${icsTime(Date.now())}`, `DTSTART:${icsTime(d.start)}`, `DTEND:${icsTime(d.end)}`,
      `SUMMARY:${icsText((d.status === "proposed" ? "(to confirm) " : "") + "Gearizo shoot" + (d.title ? ": " + d.title : ""))}`,
      ...(d.location ? [`LOCATION:${icsText(d.location)}`] : []), ...(d.notes ? [`DESCRIPTION:${icsText(d.notes)}`] : []),
      `STATUS:${d.status === "confirmed" ? "CONFIRMED" : "TENTATIVE"}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n") + "\r\n", { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "max-age=900" } });
}

/* ---------- who is calling ---------- */
async function caller(req: Request): Promise<{ id: string; role: string; owner: boolean } | null> {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token.startsWith("sb_")) return null;
  const { data } = await sb.auth.getUser(token);
  const u = data?.user; if (!u?.email) return null;
  const { data: m } = await sb.from("members").select("role,is_owner").ilike("email", u.email).maybeSingle();
  return m ? { id: u.id, role: m.role, owner: !!m.is_owner } : null;
}
async function callerId(req: Request): Promise<string | null> { return (await caller(req))?.id || null; }
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("feed")) return feed(url.searchParams.get("feed")!);
  if (req.method === "GET" && url.pathname.endsWith("/meta-callback")) return metaCallback(url);
  if (req.method === "GET" && url.pathname.endsWith("/tiktok-callback")) return ttCallback(url);
  const fromDb = req.headers.get("x-gz-secret") === Deno.env.get("GZ_HOOK_SECRET");
  const body = await req.json().catch(() => ({}));
  if (body.action === "calsync") {
    if (fromDb) return json({ synced: await calsync() });
    const me = await callerId(req);                       // a signed-in team member syncing their own calendar
    if (!me) return json({ error: "sign in first" }, 401);
    return json({ synced: await calsync(me) });
  }
  if (String(body.action || "").startsWith("meta_")) {
    const me = await caller(req);
    if (!me) return json({ error: "sign in first" }, 401);
    if (body.action === "meta_status") return json(await metaStatus());
    if (body.action === "meta_check") return json(await metaCheck());
    if (!(me.owner || ["marketing", "ecomm"].includes(me.role))) return json({ error: "Only marketing or the studio owner can change this." }, 403);
    if (body.action === "meta_start") return json(await metaStart(body, me.id));
    if (body.action === "meta_disconnect") return json(await metaDisconnect());
    return json({ error: "unknown action" }, 400);
  }
  if (String(body.action || "").startsWith("tt_")) {
    const me = await caller(req);
    if (!me) return json({ error: "sign in first" }, 401);
    if (body.action === "tt_status") return json(await ttStatus());
    if (!(me.owner || ["marketing", "ecomm"].includes(me.role))) return json({ error: "Only marketing or the studio owner can change this." }, 403);
    if (body.action === "tt_start") return json(await ttStart(body, me.id));
    if (body.action === "tt_disconnect") return json(await ttDisconnect(String(body.slot || "")));
    return json({ error: "unknown action" }, 400);
  }
  if (String(body.action || "").startsWith("shop_")) {
    const me = await caller(req);
    if (!me) return json({ error: "sign in first" }, 401);
    if (body.action === "shop_products") return json(await shopProducts());
    if (!(me.owner || ["marketing", "ecomm", "content"].includes(me.role))) return json({ error: "Only the team can change this." }, 403);
    if (body.action === "shop_link") return json(await shopLink(body));
    return json({ error: "unknown action" }, 400);
  }
  if (body.action === "posted_review") {
    const me = await caller(req);                         // any signed-in team member
    if (!me) return json({ error: "sign in first" }, 401);
    return json(await postedReview(body));
  }
  if (body.action === "caption") {
    const me = await caller(req);                         // any signed-in team member may write a caption
    if (!me) return json({ error: "sign in first" }, 401);
    return json(await writeCaption(body));
  }
  if (!fromDb) return json({ error: "forbidden" }, 401);
  if (body.action === "postdue") return json(await postDue());
  return json(await notify(body.type, body.record, body.old_record));
});
