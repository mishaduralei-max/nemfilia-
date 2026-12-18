// CHAT CONTROL Worker — deploy trigger
const OWNER_ID = 2117273097;
const ALLOWED_ORIGIN = "https://mishaduralei-max.github.io";
const DEFAULT_TARGETS = [
  { id: "-1005986479310", title: "Группа 1" },
  { id: "-1005606656199", title: "Группа 2" },
  { id: "@hjikploo", title: "Канал 1" },
  { id: "@svidebds", title: "Канал 2" }
];

function cors(origin) {
  const ok = origin === ALLOWED_ORIGIN;
  return {
    "Access-Control-Allow-Origin": ok ? origin : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Telegram-Init-Data",
    "Vary": "Origin"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin) }
  });
}
function hex(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function validateInitData(initData, token) {
  if (!initData || !token) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => k + "=" + v).join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), new TextEncoder().encode(token));
  const calculated = hex(await hmac(secret, new TextEncoder().encode(check)));
  if (calculated.length !== hash.length) return null;
  let diff = 0;
  for (let i=0;i<hash.length;i++) diff |= calculated.charCodeAt(i) ^ hash.toLowerCase().charCodeAt(i);
  if (diff !== 0) return null;
  const authDate = Number(p.get("auth_date") || 0);
  if (!authDate || Math.abs(Date.now()/1000-authDate) > 86400) return null;
  try {
    const user = JSON.parse(p.get("user") || "{}");
    return Number(user.id) === OWNER_ID ? user : null;
  } catch { return null; }
}
async function tg(token, method, body) {
  const r = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    body: body instanceof FormData ? body : JSON.stringify(body),
    headers: body instanceof FormData ? {} : { "Content-Type": "application/json" }
  });
  const data = await r.json();
  if (!data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
function cleanHtml(input) {
  let s = String(input || "");
  s = s.replace(/<(?!\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre|a|blockquote|tg-spoiler|span|br)(?:\s|>|\/))[^>]*>/gi, "");
  s = s.replace(/\s(on\w+|style|class|contenteditable)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/<span[^>]*data-spoiler[^>]*>/gi, "<tg-spoiler>");
  s = s.replace(/<\/span>/gi, "</tg-spoiler>");
  s = s.replace(/<div>/gi, "<br>").replace(/<\/div>/gi, "");
  s = s.replace(/<p>/gi, "").replace(/<\/p>/gi, "<br>");
  return s.trim();
}
function targetsFromEnv(env) {
  if (!env.CHAT_TARGETS) return DEFAULT_TARGETS;
  try {
    const list = JSON.parse(env.CHAT_TARGETS);
    return Array.isArray(list) ? list.filter(x => x && x.id).slice(0,30) : DEFAULT_TARGETS;
  } catch { return DEFAULT_TARGETS; }
}
async function listChats(token, env) {
  const list = targetsFromEnv(env);
  const out = [];
  for (const item of list) {
    try {
      const chat = await tg(token, "getChat", { chat_id: item.id });
      const me = await tg(token, "getMe", {});
      const member = await tg(token, "getChatMember", { chat_id: item.id, user_id: me.id });
      const type = chat.type;
      const allowed = type === "channel"
        ? (member.status === "administrator" || member.status === "creator") && member.can_post_messages !== false
        : ["administrator","creator","member"].includes(member.status) && member.can_send_messages !== false;
      if (allowed) out.push({ id: String(chat.id), title: chat.title || item.title || "Чат", type });
    } catch (e) {
      // Chat is skipped if the bot cannot inspect it or has no posting rights.
    }
  }
  return out;
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (origin && origin !== ALLOWED_ORIGIN) return json({ ok:false, error:"Origin not allowed" }, 403, origin);
    if (new URL(request.url).pathname === "/health") return json({ ok:true, service:"CHAT CONTROL API" }, 200, origin);
    if (!env.BOT_TOKEN) return json({ ok:false, error:"Worker secret BOT_TOKEN is not configured" }, 503, origin);
    const user = await validateInitData(request.headers.get("X-Telegram-Init-Data"), env.BOT_TOKEN);
    if (!user) return json({ ok:false, error:"Нет доступа. Открой панель из Telegram." }, 401, origin);
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && url.pathname === "/api/chats") {
        const chats = await listChats(env.BOT_TOKEN, env);
        return json({ ok:true, chats }, 200, origin);
      }
      if (request.method === "POST" && url.pathname === "/api/publish") {
        const form = await request.formData();
        const chatIds = JSON.parse(String(form.get("chat_ids") || "[]"));
        if (!Array.isArray(chatIds) || !chatIds.length || chatIds.length > 10) return json({ok:false,error:"Выбери от 1 до 10 чатов"},400,origin);
        const permitted = await listChats(env.BOT_TOKEN, env);
        const allowed = new Set(permitted.map(c => c.id));
        const chosen = [...new Set(chatIds.map(String))].filter(id => allowed.has(id));
        if (chosen.length !== chatIds.length) return json({ok:false,error:"Один из чатов недоступен для публикации"},403,origin);
        const html = cleanHtml(form.get("html") || "");
        const plain = html.replace(/<[^>]*>/g,"").trim();
        const photos = form.getAll("photos").filter(x => x && typeof x.arrayBuffer === "function" && x.size > 0);
        if (!plain && !photos.length) return json({ok:false,error:"Добавь текст или фото"},400,origin);
        if (photos.length > 10) return json({ok:false,error:"Максимум 10 фото в одной публикации"},400,origin);
        const sent = [];
        for (const chat_id of chosen) {
          if (!photos.length) {
            await tg(env.BOT_TOKEN,"sendMessage",{chat_id,text:html,parse_mode:"HTML",disable_web_page_preview:false});
          } else if (photos.length === 1) {
            const fd = new FormData();
            fd.append("chat_id",chat_id);
            fd.append("photo",photos[0],photos[0].name || "photo.jpg");
            if (html) { fd.append("caption",html); fd.append("parse_mode","HTML"); }
            await tg(env.BOT_TOKEN,"sendPhoto",fd);
          } else {
            const fd = new FormData();
            fd.append("chat_id",chat_id);
            const media = photos.map((f,i) => {
              const attach = "photo" + i;
              fd.append(attach,f,f.name || ("photo"+i+".jpg"));
              const item = { type:"photo", media:"attach://"+attach };
              if (i===0 && html) { item.caption=html; item.parse_mode="HTML"; }
              return item;
            });
            fd.append("media",JSON.stringify(media));
            await tg(env.BOT_TOKEN,"sendMediaGroup",fd);
          }
          sent.push(chat_id);
        }
        return json({ok:true,sent:sent.length},200,origin);
      }
      return json({ok:false,error:"Not found"},404,origin);
    } catch (e) {
      return json({ok:false,error:String(e.message || e)},400,origin);
    }
  }
};