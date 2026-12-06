(()=>{"use strict";
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const get=(k,d=[])=>{try{return JSON.parse(localStorage.getItem("ctn_"+k)||JSON.stringify(d))}catch{return d}};
const put=(k,v)=>localStorage.setItem("ctn_"+k,JSON.stringify(v));
let bots=get("bots"),channels=get("channels"),widgets=get("widgets"),drafts=get("drafts"),active=get("active",{bot:"",channel:""});
let code={html:'<div class="tile"><b>NEMFIL</b><span id="clock">00:00</span><small>МОЙ ВИДЖЕТ</small></div>',css:'body{margin:0;background:#101018;color:#f4f1ff;font-family:Arial;display:grid;place-items:center;min-height:100vh}.tile{background:#211d30;border:1px solid #51446e;border-radius:18px;padding:25px 35px;text-align:center}.tile b,.tile small{display:block;color:#b9a7ff;font-size:10px;letter-spacing:2px}.tile span{display:block;font-size:40px;font-weight:bold;margin:12px 0}',js:'const el=document.getElementById("clock");function tick(){el.textContent=new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}tick();setInterval(tick,1000);'},tab="html";
function toast(s){let e=$("#toast");e.textContent=s;e.classList.add("show");clearTimeout(window._toastTimer);window._toastTimer=setTimeout(()=>e.classList.remove("show"),2300)}
function escape(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function page(p){$$(".page").forEach(x=>x.classList.toggle("active",x.id==="page-"+p));$$("[data-page]").forEach(x=>x.classList.toggle("active",x.classList.contains("bottom-nav")?false:x.dataset.page===p));$$(".bottom-nav [data-page]").forEach(x=>x.classList.toggle("active",x.dataset.page===p));window.scrollTo(0,0)}
function options(el,arr,selected,empty){el.innerHTML='<option value="">'+empty+'</option>'+arr.map(x=>'<option value="'+x.id+'">'+escape(x.name)+'</option>').join("");el.value=arr.some(x=>x.id===selected)?selected:""}
function selectedBot(){return bots.find(x=>x.id===active.bot)}
function selectedChannel(){return channels.find(x=>x.id===active.channel)}
function renderConnections(){
options($("#activeBot"),bots,active.bot,"Не выбран");options($("#botPicker"),bots,active.bot,"Нет подключённых ботов");options($("#activeChannel"),channels,active.channel,"Не выбран");options($("#channelPicker"),channels,active.channel,"Нет подключённых каналов");
$("#botsCount").textContent=bots.length;$("#channelsCount").textContent=channels.length;
$("#botsList").innerHTML=bots.length?bots.map(x=>'<div class="connection"><div><b>'+escape(x.name)+'</b><small>'+escape(x.username)+'</small></div><button data-select-bot="'+x.id+'">Выбрать</button><button class="remove" data-remove-bot="'+x.id+'">×</button></div>').join():'<span class="hint">Боты ещё не добавлены.</span>';
$("#channelsList").innerHTML=channels.length?channels.map(x=>'<div class="connection"><div><b>'+escape(x.name)+'</b><small>'+escape(x.username)+'</small></div><button data-select-channel="'+x.id+'">Выбрать</button><button class="remove" data-remove-channel="'+x.id+'">×</button></div>').join():'<span class="hint">Каналы ещё не добавлены.</span>';
let b=selectedBot(),c=selectedChannel();$("#botUsers").textContent="—";$("#channelSubs").textContent="—";$("#botStatName").textContent=b?b.name:"Подключи бота";$("#channelStatName").textContent=c?c.name:"Подключи канал";$("#botStatus").textContent=b?"Не проверен":"Нет связи";$("#channelStatus").textContent=c?"Не проверен":"Нет связи";$("#botName").value=b?b.name:"";$("#botUsername").value=b?b.username:"";
}
function renderWidgets(){let html=widgets.map(w=>'<article class="widget-card"><b>'+escape(w.name)+'</b><small>Сохранён на этом устройстве</small><div class="actions"><button class="mini-btn ghost" data-open-widget="'+w.id+'">Открыть</button><button class="mini-btn ghost" data-delete-widget="'+w.id+'">Удалить</button></div></article>').join()||'<div class="empty">Виджетов пока нет — нажми «Создать».</div>';$("#homeWidgets").innerHTML=html}
function renderDrafts(){$("#draftList").innerHTML=drafts.length?drafts.map((d,i)=>'<div class="draft-item">'+escape(d.text.slice(0,120))+' <small>· '+escape(d.date||"Без даты")+' '+escape(d.time||"")+'</small> <button class="mini-btn ghost" data-delete-draft="'+i+'">Удалить</button></div>').join():'<span class="hint">Черновиков пока нет.</span>'}
function saveState(){put("bots",bots);put("channels",channels);put("widgets",widgets);put("drafts",drafts);put("active",active);renderConnections();renderWidgets();renderDrafts()}
function readCode() {code[tab]=$("#codeEditor").value}
function showCode(){$("#codeEditor").value=code[tab];$$("[data-code]").forEach(x=>x.classList.toggle("active",x.dataset.code===tab))}
function runWidget(){readCode();$("#preview").srcdoc='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+code.css+'</style>'+code.html+'<script>try{'+code.js+'}catch(e){document.body.textContent=String(e)}<\/script>';$("#preview").classList.add("show")}
document.addEventListener("click",e=>{
let p=e.target.closest("[data-page]");if(p){page(p.dataset.page);return}
let t=e.target.closest("[data-code]");if(t){readCode();tab=t.dataset.code;showCode();return}
let x=e.target.closest("[data-select-bot]");if(x){active.bot=x.dataset.selectBot;saveState();toast("Выбран бот");return}
x=e.target.closest("[data-select-channel]");if(x){active.channel=x.dataset.selectChannel;saveState();toast("Выбран канал");return}
x=e.target.closest("[data-remove-bot]");if(x){bots=bots.filter(v=>v.id!==x.dataset.removeBot);if(active.bot===x.dataset.removeBot)active.bot="";saveState();toast("Бот удалён из списка");return}
x=e.target.closest("[data-remove-channel]");if(x){channels=channels.filter(v=>v.id!==x.dataset.removeChannel);if(active.channel===x.dataset.removeChannel)active.channel="";saveState();toast("Канал удалён из списка");return}
x=e.target.closest("[data-open-widget]");if(x){let w=widgets.find(v=>v.id===x.dataset.openWidget);if(w){code={html:w.html,css:w.css,js:w.js};$("#widgetName").value=w.name;tab="html";showCode();page("studio");runWidget()}return}
x=e.target.closest("[data-delete-widget]");if(x){widgets=widgets.filter(v=>v.id!==x.dataset.deleteWidget);saveState();toast("Виджет удалён");return}
x=e.target.closest("[data-delete-draft]");if(x){drafts.splice(+x.dataset.deleteDraft,1);saveState();return}
});
$("#addBot").onclick=()=>{let name=$("#newBotName").value.trim(),username=$("#newBotUsername").value.trim();if(!name||!username){toast("Укажи название и username");return}let id=String(Date.now());bots.push({id,name,username:username.startsWith("@")?username:"@"+username.replace(/^https?:\/\/t\.me\//,"")});if(!active.bot)active.bot=id;$("#newBotName").value=$("#newBotUsername").value="";saveState();toast("Бот добавлен в список")};
$("#addChannel").onclick=()=>{let name=$("#newChannelName").value.trim(),username=$("#newChannelUsername").value.trim();if(!name||!username){toast("Укажи название и username канала");return}let id=String(Date.now());channels.push({id,name,username});if(!active.channel)active.channel=id;$("#newChannelName").value=$("#newChannelUsername").value="";saveState();toast("Канал добавлен в список")};
$("#activeBot").onchange=e=>{active.bot=e.target.value;saveState()};$("#botPicker").onchange=e=>{active.bot=e.target.value;saveState()};$("#activeChannel").onchange=e=>{active.channel=e.target.value;saveState()};$("#channelPicker").onchange=e=>{active.channel=e.target.value;saveState()};
$("#saveBotName").onclick=()=>{let b=selectedBot(),name=$("#botName").value.trim();if(!b||!name){toast("Сначала выбери бота");return}b.name=name;saveState();toast("Название обновлено в панели. Telegram пока не изменён.")};
$("#refreshBot").onclick=()=>toast("Для проверки статуса нужно подключить Bot API");
$("#prepareBroadcast").onclick=()=>{if(!selectedBot()){toast("Сначала добавь и выбери бота");return}if(!$("#broadcastText").value.trim()){toast("Напиши текст рассылки");return}$("#broadcastHint").textContent="Черновик готов. Отправка появится после серверного подключения.";toast("Рассылка подготовлена, но не отправлена")};
$("#savePost").onclick=()=>{let text=$("#postText").value.trim();if(!selectedChannel()){toast("Сначала добавь и выбери канал");return}if(!text){toast("Напиши текст публикации");return}drafts.push({text,date:$("#postDate").value,time:$("#postTime").value});saveState();$("#postHint").textContent="Черновик сохранён на этом устройстве.";toast("Черновик сохранён")};
$("#publishPost").onclick=()=>{if(!selectedChannel()){toast("Сначала выбери канал");return}toast("Публикация пока недоступна: нужен Bot API и сервер")};
$("#pinPost").onclick=()=>{if(!selectedChannel()){toast("Сначала выбери канал");return}if(!$("#pinId").value.trim()){toast("Укажи ID сообщения");return}toast("Закрепление требует Bot API и прав администратора")};
$("#runWidget").onclick=runWidget;
$("#saveWidget").onclick=()=>{readCode();let name=$("#widgetName").value.trim()||"Без названия";widgets.push({id:String(Date.now()),name,...code});saveState();toast("Виджет сохранён")};
$$("[data-code]").forEach(x=>x.addEventListener("click",()=>{}));$("#codeEditor").addEventListener("input",readCode);
showCode();saveState();
})();