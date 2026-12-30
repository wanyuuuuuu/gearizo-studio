/* Gearizo content studio: app logic (moved from the claude.ai artifact). */
(function(){
"use strict";
const SERIES=[
  {id:"garage",name:"Garage Notes",c:"#125F4E"},
  {id:"trend",name:"Trend",c:"#EC4E8E"},
  {id:"product",name:"Product",c:"#2AA198"},
  {id:"graphic",name:"Graphic",c:"#8C6BD1"},
  {id:"festival",name:"Festival",c:"#F0883E"}
];
const STATUSES=[
  {id:"idea",name:"Idea"},{id:"script",name:"Scripting"},{id:"shoot",name:"Shooting"},
  {id:"edit",name:"Editing"},{id:"review",name:"In review"},{id:"changes",name:"Needs changes"},
  {id:"approved",name:"Approved"},{id:"hq",name:"MLL HQ review"},{id:"scheduled",name:"Scheduled"},{id:"posted",name:"Posted"},
  {id:"done",name:"Completed"}   // designs: approving one completes it (no posting step); it can be reopened
];
const PLATFORMS=[
  {id:"reel",name:"Instagram Reels",s:"IG Reels",g:"ig"},{id:"story",name:"Instagram Story",s:"IG Story",g:"ig"},{id:"carousel",name:"Instagram Carousel (post)",s:"IG Carousel (Post)",g:"ig"},
  {id:"tt_gz",name:"TikTok Main · @gearizo",s:"TT Main",g:"tt",brand:"mll"},{id:"tt_my",name:"TikTok CN · @gearizomy",s:"TT CN",g:"tt",brand:"mll"},{id:"tt_sg",name:"TikTok SG · @gearizo.sg",s:"TT SG",g:"tt",brand:"mll"},
  {id:"tt_hf",name:"TikTok · Hofmann",s:"TT Hofmann",g:"tt",brand:"hofmann"},
  {id:"fb",name:"Facebook Page",s:"FB Page",g:"fb"},{id:"fbstory",name:"Facebook Story",s:"FB Story",g:"fb"},
  {id:"tiktok",name:"TikTok",s:"TikTok",legacy:1},{id:"shop",name:"Shopee / Lazada",s:"Shop"},
  {id:"shopee",name:"Shopee",s:"Shopee"},{id:"lazada",name:"Lazada",s:"Lazada"},{id:"web",name:"Website",s:"Website"}
];
/* Brands: every item belongs to one (MLL = GZ codes, Hofmann = HF codes, Tayarlo = TY codes). BRANDS_FOR_ALL false = owner-only trial.
   approve = the NAS folder its approved files move to (keep in step with nas/nas_preview.py and nas/gz.py). */
const BRANDS=[{id:"mll",name:"MLL",short:"MLL",c:"#125F4E",prefix:"GZ",approve:"Content Video/MLL Approve"},
  {id:"hofmann",name:"Hofmann",short:"HF",c:"#C8102E",prefix:"HF",approve:"Content Video/Hofmann Approve"},
  {id:"tayarlo",name:"Tayarlo",short:"TY",c:"#E4447A",prefix:"TY",approve:"Content Video/Tayarlo Approve"}];
const bMap=Object.fromEntries(BRANDS.map(b=>[b.id,b]));
const BRANDS_FOR_ALL=true;
const BRAND_KEY="gearizo-brand-v1";
let brandF=""; try{ const b=localStorage.getItem(BRAND_KEY); if(b===""||bMap[b]) brandF=b }catch(e){}
const LANGS=[{id:"en",name:"English"},{id:"manglish",name:"Manglish"},{id:"bm",name:"BM"},{id:"zh",name:"中文"}];
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const DOW=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const CACHE_KEY="gearizo-plan-cache-v1";
const sMap=Object.fromEntries(SERIES.map(s=>[s.id,s]));
const SHOP_P=["shopee","lazada","web"];                       // E-commerce works on these, not social
/* E-commerce sees fewer, plainer stages */
const EC_PIPE=[{id:"req",name:"Requested",sts:["idea","script","shoot"],k:"var(--ink-3)"},{id:"making",name:"Making",sts:["edit","changes"],k:"var(--edit)"},
  {id:"review",name:"To review",sts:["review"],k:"var(--review)"},{id:"ready",name:"Approved",sts:["approved","scheduled"],k:"var(--ready)"},{id:"live",name:"Live",sts:["posted"],k:"var(--pink)"},
  {id:"hq",name:"MLL HQ review",sts:["hq"],k:"var(--sched)"},{id:"done",name:"Completed",sts:["done"],k:"var(--blue)"}];
// An MLL product design (type Design, series Product, brand MLL) goes, once the team approves it, to MLL HQ
// (status hq) and is Completed when HQ approves it. Everything else is Approved as before. doneFrom keeps
// the status a Completed item came from, so Reopen can put it back.
const needsHQ=it=>!!it&&it.type==="design"&&it.series==="product"&&(it.brand||"mll")==="mll";
const approveTo=it=>needsHQ(it)?"hq":"approved";
const stMap=Object.fromEntries(STATUSES.map(s=>[s.id,s]));
const pMap=Object.fromEntries(PLATFORMS.map(s=>[s.id,s]));

const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const pad=n=>String(n).padStart(2,"0");
const ymd=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const parse=s=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)};
const shortDate=s=>{const d=parse(s);return d.getDate()+" "+MONTHS[d.getMonth()].slice(0,3)};
const fmtTime=ms=>{const d=new Date(ms);let h=d.getHours();const ap=h>=12?"pm":"am";h=h%12||12;return d.getDate()+" "+MONTHS[d.getMonth()].slice(0,3)+", "+h+":"+pad(d.getMinutes())+" "+ap};
const newId=()=>"i"+Date.now().toString(36)+Math.random().toString(36).slice(2,6);

let edits=new Map(), scripts=new Map(), items=new Map(), versions=[], feedback=[], focus=[], ideas=[], ideaFrom=null, liveIdeas=false;
let db=null, assets=null, userNs=null, myId=null, amOwner=false, names={}, myName="";
let mode="local", readOnly=false, live={items:false,focus:false,team:false};
let team={}, promptedRole=false, inbox=[], tasks=[], shoots=[], avail=[], busy=[], jobs={}, stats={}, metaState=null, ttState=null;
const AUTO_P=["reel","fb"];
const PLAT_G=[{id:"ig",name:"Instagram"},{id:"tt",name:"TikTok"},{id:"fb",name:"Facebook Page"}];
const TT_P=["tiktok","tt_gz","tt_my","tt_sg"];                // the old single "tiktok" plus one per account
const ROLES={content:{name:"Content & video",k:"var(--blue)"},marketing:{name:"Marketing",k:"var(--mk)"},ecomm:{name:"E-commerce",k:"#E8772E"},hr:{name:"HR",k:"#8C6BD1"}};
const TEAMS={marketing:"Marketing",ecomm:"E-commerce",both:"E-com & Marketing"};   // both: either team can review and approve
const SIZES=[{id:"sq",name:"Square 1:1 (product)",s:"1:1"},{id:"post",name:"Post 4:5",s:"4:5"},{id:"story",name:"Story 9:16",s:"9:16"},{id:"banner",name:"Banner 16:9",s:"16:9"},{id:"wide",name:"Wide banner 3:1",s:"3:1"},{id:"thumb",name:"Thumbnail 1280×720",s:"Thumbnail"}];
const sizeName=id=>(SIZES.find(x=>x.id===id)||{}).name||id;
/* Owner preview: see the app as another role (read only); raw holds the real data */
let previewRole="", realRO=null, teamF="";
/* The studio cat can be switched off per person (kept on this device and in their private settings) */
const CAT_KEY="gearizo-cat-v1";
let catOn=true; try{ catOn=localStorage.getItem(CAT_KEY)!=="off" }catch(e){}
document.body.classList.toggle("nocat",!catOn);
const raw={items:null,versions:null,feedback:null,tasks:null,focus:null,inbox:null};
const myRole=()=>previewRole||(myId&&team[myId])||"";
/* isMk = a requesting team that reviews and approves (Marketing or E-commerce) */
const isMk=()=>["marketing","ecomm"].includes(myRole()), isCr=()=>myRole()==="content", isHr=()=>myRole()==="hr", isEc=()=>myRole()==="ecomm";
let focusRO=false, selId=null, nShow=20, vOpenFor=null;
const NOTIF_KEY="gearizo-notif-read-v1";
function saveRead(s){ try{localStorage.setItem(NOTIF_KEY,JSON.stringify({floor:s.floor,ids:[...s.ids].slice(-400)}))}catch(e){} }
let nRead=(()=>{
  try{ const r=JSON.parse(localStorage.getItem(NOTIF_KEY)||"null"); if(r&&r.floor) return {floor:Number(r.floor)||0,ids:new Set(Array.isArray(r.ids)?r.ids:[])} }catch(e){}
  const s={floor:Date.now(),ids:new Set()}; saveRead(s); return s;
})();
const VIEWS=["home","calendar","review","edit","pipeline","tasks","shoots","posted"];
function hashView(){ const h=location.hash.slice(1), i=h.indexOf("/"), v=i<0?h:h.slice(0,i); return {v:VIEWS.includes(v)?v:"home",a:i<0?"":decodeURIComponent(h.slice(i+1))} }
let view=hashView().v, wantSel=hashView().v==="review"&&hashView().a||null;
const now=new Date(); const todayStr=ymd(now);
let cursor=new Date(now.getFullYear(),now.getMonth(),1);
let filters=new Set();
let editingId=null, editingProduct="", dlgTab="plan";
const narrow=window.matchMedia("(max-width: 720px)");

function normalize(id,d){
  d=d||{};
  let st=d.status==="ready"?"approved":d.status;
  return {id,
    title:String(d.title||"Untitled"),
    series:sMap[d.series]?d.series:"garage",
    status:stMap[st]?st:"idea",
    platforms:Array.isArray(d.platforms)?d.platforms.filter(p=>pMap[p]):[],
    langs:Array.isArray(d.langs)?d.langs.filter(l=>LANGS.some(x=>x.id===l)):[],
    date:typeof d.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)?d.date:"",
    due:typeof d.due==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d.due)?d.due:"",
    product:String(d.product||""),
    kind:d.kind==="ai"||d.kind==="real"?d.kind:"",
    team:["ecomm","both"].includes(d.team)?d.team:"marketing",
    brand:bMap[d.brand]?d.brand:"mll",
    type:d.type==="design"?"design":"video",
    sizes:Array.isArray(d.sizes)?d.sizes.filter(x=>typeof x==="string").slice(0,12):[],
    sizeNote:String(d.sizeNote||"").slice(0,300),
    refs:normFiles(d.refs),
    cover:normCover(d.cover),
    notes:String(d.notes||""),
    caption:String(d.caption||""),
    approvedBy:String(d.approvedBy||""), approvedAt:Number(d.approvedAt)||0, postedAt:Number(d.postedAt)||0, postedBy:String(d.postedBy||""),
    submittedBy:String(d.submittedBy||""), submittedAt:Number(d.submittedAt)||0, submittedV:Number(d.submittedV)||0,
    changesBy:String(d.changesBy||""), changesAt:Number(d.changesAt)||0,
    postAt:Number(d.postAt)||0, scheduledBy:String(d.scheduledBy||""), scheduledAt:Number(d.scheduledAt)||0, remindedAt:Number(d.remindedAt)||0,
    postUrl:/^https?:\/\//i.test(String(d.postUrl||""))?String(d.postUrl).slice(0,500):"",
    doneFrom:typeof d.doneFrom==="string"&&/^[a-z]{2,12}$/.test(d.doneFrom)?d.doneFrom:"", doneAt:Number(d.doneAt)||0,
    hqSentAt:Number(d.hqSentAt)||0, hqAt:Number(d.hqAt)||0, hqBy:String(d.hqBy||""),
    storyLink:/^https?:\/\/\S+$/i.test(String(d.storyLink||""))?String(d.storyLink).slice(0,500):"", storyAt:Number(d.storyAt)||0, storyBy:String(d.storyBy||""),
    storyProduct:/^[a-z0-9][a-z0-9-]{0,200}$/i.test(String(d.storyProduct||""))?String(d.storyProduct):"", storyFrom:["web","shopee","other"].includes(d.storyFrom)?d.storyFrom:"",
    createdBy:String(d.createdBy||""), created:Number(d.created)||0,
    code:/^(GZ|HF|TY)\d{3,5}$/.test(String(d.code||""))?String(d.code):""};
}
/* Each item gets a short code (GZ001, GZ002…) to put in video file names */
const codeNum=(c,pre)=>{ const m=new RegExp("^"+(pre||"GZ")+"(\\d+)$").exec(c||""); return m?Number(m[1]):0 };
// next code of the brand's own series (GZ… for MLL, HF… for Hofmann), counted over every item, not just the ones shown
function nextCode(brand){ const pre=(bMap[brand]||bMap.mll).prefix; let max=0; (raw.items||items).forEach(i=>{ max=Math.max(max,codeNum(i.code,pre)) }); return pre+String(max+1).padStart(3,"0") }
const fileSafe=t=>String(t||"").replace(/[\/\\:*?"<>|]+/g,"-").replace(/\s+/g," ").trim().slice(0,60);
const STAMP_KEYS=["approvedBy","approvedAt","postedAt","postedBy","submittedBy","submittedAt","submittedV","changesBy","changesAt","postAt","scheduledBy","scheduledAt","remindedAt","postUrl","storyLink","storyAt","storyBy","doneFrom","doneAt","hqSentAt","hqAt","hqBy","storyProduct","storyFrom"];
/* Who moved an item into a status, and when. Feeds the notifications. */
function stamp(st,id){
  const t=Date.now(), me=myId||"";
  if(st==="review"){ const l=vFor(id)[0]; return {submittedBy:me,submittedAt:t,submittedV:l?l.n:0} }
  if(st==="changes") return {changesBy:me,changesAt:t};
  if(st==="approved") return {approvedBy:me,approvedAt:t};
  if(st==="scheduled") return {scheduledBy:me,scheduledAt:t};
  if(st==="posted") return {postedBy:me,postedAt:t};
  if(st==="done") return {approvedBy:me,approvedAt:t,doneAt:t};
  if(st==="hq") return {approvedBy:me,approvedAt:t,hqSentAt:t};
  return {};
}
function loadCache(){ try{const raw=localStorage.getItem(CACHE_KEY); if(!raw) return; items=new Map(JSON.parse(raw).map(x=>[x.id,normalize(x.id,x)]))}catch(e){} }
function saveCache(){ try{localStorage.setItem(CACHE_KEY,JSON.stringify([...items.values()]))}catch(e){} }

let toastT;
function toast(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove("show"),3000)}
function setNote(){ $("saveNote").textContent=readOnly?"View only":mode==="db"?"Live":(items.size===0?"Sign in to see the plan":"This device only") }
function who(id){ if(!id) return "Someone"; if(id==="auto") return "Auto-post"; if(id===myId) return "You"; return names[id]||"Someone" }

const vFor=id=>versions.filter(v=>v.item===id).sort((a,b)=>b.n-a.n);
const fbFor=id=>feedback.filter(f=>f.item===id).sort((a,b)=>a.at-b.at);
function visible(it){ return (filters.size===0||filters.has(it.series))&&(!teamF||it.team===teamF||it.team==="both") }
function sorted(list){ return list.sort((a,b)=>(a.date||"9999").localeCompare(b.date||"9999")||a.created-b.created) }

const stLabel=it=>it.status==="scheduled"&&it.postAt?"Scheduled "+hm(it.postAt):it.status==="posted"&&it.team==="ecomm"?"Live":it.status==="done"&&it.hqAt?"HQ approved · Completed":stMap[it.status].name;
function chip(it,showDate,extra){
  const s=sMap[it.series];
  const meta=[];
  if(it.code) meta.push(it.code);
  if(it.type==="design") meta.push("Design");
  if(showDate&&it.date) meta.push(shortDate(it.date));
  if(view!=="pipeline") meta.push(stLabel(it)); else if(it.status==="scheduled"&&it.postAt) meta.push(hm(it.postAt));
  if(!showDate&&view==="calendar"){ const vs0=vFor(it.id); const open0=fbFor(it.id).filter(f=>!f.done).length;
    const dueOnly=!it.date&&!!it.due;   // no post date yet: shown on its first-cut day
    return '<button class="chip s-'+it.status+(it.status==="posted"||it.status==="done"?" posted":"")+(dueOnly?" dueonly":"")+(extra||"")+'" draggable="'+(!readOnly)+'" data-id="'+esc(it.id)+'" style="--c:'+s.c+'" title="'+esc(s.name+(it.code?" · "+it.code:"")+(dueOnly?" · first cut due, no post date yet":""))+'">'+
      '<span class="t">'+brandTag(it)+esc(it.title)+'</span><span class="m">'+esc((dueOnly?"First cut due · ":"")+(isCr()&&it.team==="ecomm"?"E-com · ":isCr()&&it.team==="both"?"E-com & Mk · ":"")+(it.type==="design"?"Design · ":"")+stLabel(it))+'</span>'+(open0?'<span class="flag">'+open0+' to fix</span>':"")+'</button>'; }
  const vs=vFor(it.id); if(vs.length) meta.push("v"+vs[0].n);
  if(it.due&&["idea","script","shoot","edit","changes"].includes(it.status)) meta.push("Due "+shortDate(it.due));

  const open=fbFor(it.id).filter(f=>!f.done).length;
  return '<button class="chip s-'+it.status+(it.status==="posted"||it.status==="done"?" posted":"")+(extra||"")+'" draggable="'+(!readOnly)+'" data-id="'+esc(it.id)+'" style="--c:'+s.c+'" title="'+esc(s.name)+'">'+
    '<span class="t">'+brandTag(it)+esc(it.title)+'</span><span class="m">'+esc(meta.join(", "))+(open?' <span class="flag">'+open+' to fix</span>':"")+'</span></button>';
}

function renderFilters(){
  const f=$("filters"); f.classList.toggle("dim",filters.size>0);
  f.innerHTML=SERIES.map(s=>'<button class="fchip" data-series="'+s.id+'" style="--c:'+s.c+'" aria-pressed="'+filters.has(s.id)+'">'+esc(s.name)+'</button>').join("");
}
const stat=(n,label,hot)=>'<span class="stat'+(hot?" hot":"")+'"><b>'+n+'</b>'+esc(label)+'</span>';
/* Brand switch (header): MLL | Hofmann | All, remembered on this device; each button shows what waits in that brand */
function renderBrandSw(){
  const sw=$("brandSw"); if(!sw) return; sw.hidden=!brandsOn(); if(sw.hidden) return;
  const all=[...(raw.items||items).values()], cr=isCr();
  const wait=b=>all.filter(i=>(!b||i.brand===b)&&(cr?i.status==="changes":i.status==="review")).length;
  sw.innerHTML=[["","All",""],...BRANDS.map(b=>[b.id,b.name,b.c])].map(([id,name,c])=>{ const n=wait(id);
    return '<button type="button" data-brand="'+id+'" aria-pressed="'+(brandF===id)+'"'+(c?' style="--b:'+c+'"':"")+'>'+(c?'<i></i>':"")+esc(name)+(n&&brandF!==id?'<b>'+n+'</b>':"")+'</button>' }).join("");
}
const brandTag=it=>brandsOn()&&!brandF?'<span class="btag" style="--b:'+((bMap[it.brand]||bMap.mll).tag||(bMap[it.brand]||bMap.mll).c)+'">'+esc((bMap[it.brand]||bMap.mll).prefix)+'</span>':"";   // GZ / HF in All
function renderHeader(){
  renderBrandSw();
  const all=[...items.values()].filter(visible);
  const waiting=[...items.values()].filter(i=>i.status==="review").length;
  const mine=isCr()?[...items.values()].filter(i=>i.status==="changes").length+inbox.length:waiting;
  $("revBadge").hidden=!mine; $("revBadge").textContent=mine;
  $("vRev").title=isCr()?"Review: "+mine+" need changes or a home":"Review: "+waiting+" waiting for approval";
  const r=myRole();
  $("roleBtn").hidden=mode!=="db"||!myId||!live.team;
  $("roleBtn").textContent=r?ROLES[r].name:"Role";
  $("roleBtn").style.setProperty("--k",r?ROLES[r].k:"var(--ink-3)");
  $("newBtn").textContent=isMk()?"Request":"New";
  /* Each role has its own cat: the round one for content, the tabby for marketing */
  const catSrc=isMk()?"cat-mk.png":"cat.png", ci=$("catImg");
  if(ci.getAttribute("src")!==catSrc){ ci.setAttribute("src",catSrc); ci.width=isMk()?203:188; ci.height=240; $("cat").classList.toggle("mk",isMk()) }
  const isCal=view==="calendar", isHome=view==="home";
  $("kicker").hidden=!isHome;
  if(isHome){ const d=new Date(); $("kicker").textContent=DOW_LONG[d.getDay()]+", "+d.getDate()+" "+MONTHS[d.getMonth()] }
  $("monthLabel").textContent=isHome?(myName?"Hi, "+myName.split(/\s+/)[0]:"Hi there"):isCal?MONTHS[cursor.getMonth()]+" "+cursor.getFullYear():view==="review"?"Review":view==="edit"?"Edit":view==="tasks"?"Tasks":view==="shoots"?"Shoots":view==="posted"?"Posted":"Pipeline";
  if(isHome){ $("stats").innerHTML="" }
  else if(isCal){
    const prefix=cursor.getFullYear()+"-"+pad(cursor.getMonth()+1);
    const inMonth=all.filter(i=>i.date.startsWith(prefix));
    const posted=inMonth.filter(i=>i.status==="posted").length;
    const nodate=all.filter(i=>!i.date).length;
    $("stats").innerHTML=stat(inMonth.length,"planned")+stat(waiting,isEc()?"to review":"in review",waiting>0)+stat(posted,isEc()?"live":"posted")+(nodate?stat(nodate,"no date"):"");
  }else if(view==="review"){
    const ch=all.filter(i=>i.status==="changes"||(isEc()&&i.status==="edit")).length, ap=all.filter(i=>i.status==="approved"||(isEc()&&i.status==="scheduled")).length;
    $("stats").innerHTML=stat(waiting,isEc()?"to review":"to approve",waiting>0)+stat(ch,"being fixed")+stat(ap,isEc()?"approved":"ready to post");
  }else if(view==="shoots"){
    const now=Date.now(), mine=isHr()?shoots.filter(x=>x.talent.includes(myId)):shoots;
    const ask=mine.filter(x=>x.status==="proposed"&&x.end>now).length, conf=mine.filter(x=>x.status==="confirmed"&&x.end>now).length, no=mine.filter(x=>x.status==="declined"&&x.end>now).length;
    $("stats").innerHTML=stat(ask,isHr()?"to confirm":"waiting for reply",ask>0&&isHr())+stat(conf,"confirmed")+(no?stat(no,"can’t make it",!isHr()):"");
  }else if(view==="posted"){
    const d30=Date.now()-30*864e5, p30=all.filter(i=>i.status==="posted"&&(i.postedAt||i.postAt||0)>=d30&&i.team!=="ecomm");
    $("stats").innerHTML=stat(p30.length,"posted in 30 days")+stat(p30.filter(i=>stats[i.id]).length,"with numbers");
  }else if(view==="tasks"){
    const r0=myRole(), mineT=tasks.filter(t=>!r0||t.for===r0), openT=mineT.filter(t=>!t.done), lateT=openT.filter(t=>t.due&&t.due<todayStr);
    $("stats").innerHTML=stat(openT.length,r0?"open for you":"open",openT.length>0)+stat(lateT.length,"overdue",lateT.length>0)+stat(tasks.filter(t=>t.done).length,"done");
  }else{
    $("stats").innerHTML=isEc()?stat(all.filter(i=>["idea","script","shoot"].includes(i.status)).length,"requested")+stat(all.filter(i=>["edit","changes"].includes(i.status)).length,"making")
      :stat(all.filter(i=>!["idea","posted"].includes(i.status)).length,"in production")+stat(all.filter(i=>i.status==="idea").length,"ideas");
  }
  $("calNav").hidden=!isCal;
  $("vHome").setAttribute("aria-pressed",isHome); $("vCal").setAttribute("aria-pressed",isCal); $("vRev").setAttribute("aria-pressed",view==="review"); $("vEdit").setAttribute("aria-pressed",view==="edit"); $("vPipe").setAttribute("aria-pressed",view==="pipeline"); $("vTask").setAttribute("aria-pressed",view==="tasks"); $("vShoot").setAttribute("aria-pressed",view==="shoots"); $("vPosted").setAttribute("aria-pressed",view==="posted");
  $("newBtn").hidden=readOnly||isHr();
  $("teamFilter").hidden=!isCr()||view==="tasks"||view==="shoots"||isHome;
  $("teamFilter").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.t===teamF));
  $("pvBar").hidden=!previewRole; if(previewRole) $("pvRole").textContent=ROLES[previewRole].name;
}
function stCls(list){
  list=list||[];
  if(list.some(i=>i.status==="edit"||i.status==="changes")) return " st-edit";
  if(list.some(i=>i.status==="review")) return " st-review";
  if(list.some(i=>["approved","hq","scheduled"].includes(i.status))) return " st-ready";
  return "";
}
const LEGEND='<div class="legend"><span><i style="--k:var(--edit)"></i>Editing or needs changes</span><span><i style="--k:var(--review)"></i>In review</span><span><i style="--k:var(--ready)"></i>Approved, ready to post</span></div>';

function renderCalendar(){
  const y=cursor.getFullYear(), m=cursor.getMonth();
  const offset=(new Date(y,m,1).getDay()+6)%7, dim=new Date(y,m+1,0).getDate(), weeks=Math.ceil((offset+dim)/7);
  const byDate={};
  sorted([...items.values()].filter(visible)).forEach(it=>{ const d=it.date||(it.status!=="posted"&&it.due)||""; if(d){(byDate[d]=byDate[d]||[]).push(it)} });
  let html;
  if(narrow.matches){
    html=LEGEND+'<div class="agenda">'; let any=false;
    for(let d=1;d<=dim;d++){
      const dt=new Date(y,m,d), ds=ymd(dt), list=byDate[ds]||[];
      if(!list.length&&ds!==todayStr) continue; any=true;
      html+='<section class="aday'+(ds===todayStr?" today":"")+stCls(list)+'"><h3><span>'+d+' '+MONTHS[m].slice(0,3)+'</span><small>'+DOW[(dt.getDay()+6)%7]+(ds===todayStr?", today":"")+'</small></h3><div class="list">'+
        (list.length||shootChips(ds)?list.map(i=>chip(i)).join("")+shootChips(ds):'<div class="empty">Nothing planned today.</div>')+'</div></section>';
    }
    if(!any) html+='<div class="empty">Nothing scheduled this month. Tap New item to add one.</div>';
    html+='</div>';
  }else{
    html=LEGEND+'<div class="grid" role="grid">'+DOW.map(d=>'<div class="dow">'+d+'</div>').join("");
    for(let i=0;i<weeks*7;i++){
      const dt=new Date(y,m,1-offset+i), ds=ymd(dt);
      html+='<div class="cell'+(dt.getMonth()!==m?" out":"")+(ds===todayStr?" today":"")+stCls(byDate[ds])+'" data-date="'+ds+'"><span class="dnum">'+dt.getDate()+'</span>'+(byDate[ds]||[]).map(it=>chip(it)).join("")+shootChips(ds)+'</div>';
    }
    html+='</div>';
  }
  $("main").innerHTML=html;
}
/* Team and series filters live in the pop-up of the filter icon (Calendar, Review, Pipeline); the icon counts what is on */
function fltSync(){
  const t=!$("teamFilter").hidden, f=!$("filters").hidden, n=(t&&teamF?1:0)+(f?filters.size:0);
  $("fltWrap").hidden=!(t||f); $("fltN").hidden=!n; $("fltN").textContent=n;
  if($("fltWrap").hidden){ $("fltPop").hidden=true; $("fltBtn").setAttribute("aria-expanded","false") }
}
$("fltBtn").addEventListener("click",e=>{ e.stopPropagation(); const open=$("fltPop").hidden; $("fltPop").hidden=!open; $("fltBtn").setAttribute("aria-expanded",String(open)) });
document.addEventListener("click",e=>{ if(!$("fltPop").hidden&&!e.composedPath().some(n=>n.id==="fltPop"||n.id==="fltBtn")){ $("fltPop").hidden=true; $("fltBtn").setAttribute("aria-expanded","false") } });
document.addEventListener("keydown",e=>{ if(e.key==="Escape"&&!$("fltPop").hidden){ $("fltPop").hidden=true; $("fltBtn").setAttribute("aria-expanded","false"); $("fltBtn").focus() } });
/* A liquid-glass group button: dot, one word, count; tap to open its list */
const CHEV='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
function qbtn(id,name,n,open,attr,o){ o=o||{};
  return '<button type="button" class="qbtn" '+attr+'="'+esc(id)+'" aria-expanded="'+open+'"'+(o.can===false||(o.can==null&&!n)?" disabled":"")+'><i></i><span>'+esc(name)+'</span><b class="dn'+(o.hot?" hot":"")+'">'+n+'</b>'+CHEV+'</button>' }
const pipeOpen=new Set();
/* Pipeline as a list (default) or the old board; the choice, sort and stage filter stay on this device */
const PIPE_KEY="gearizo-pipe-v1", STEPS=["idea","script","shoot","edit","review","approved","scheduled","posted"];
let pipe={mode:"list",sort:"code",dir:1,stage:"",q:""};
try{ const p=JSON.parse(localStorage.getItem(PIPE_KEY)||"{}")||{}; ["mode","sort","stage"].forEach(k=>{ if(typeof p[k]==="string") pipe[k]=p[k] }); if(p.dir===-1) pipe.dir=-1 }catch(e){}
function savePipe(){ try{ localStorage.setItem(PIPE_KEY,JSON.stringify({mode:pipe.mode,sort:pipe.sort,dir:pipe.dir,stage:pipe.stage})) }catch(e){} }
const fileOf=it=>{ const v=vFor(it.id).find(v=>v.link); return v?v.link.split(/[\\/]/).pop():"" };
function progHtml(it){
  const at=it.status==="changes"?STEPS.indexOf("review"):it.status==="done"?STEPS.length-1:it.status==="hq"?STEPS.indexOf("approved"):STEPS.indexOf(it.status), k=ST_K[it.status]||"var(--ink-3)";
  return '<span class="prog" style="--k:'+k+'" aria-label="'+esc(stLabel(it))+', step '+(at+1)+' of '+STEPS.length+'">'+STEPS.map((s,i)=>'<i class="'+(i<at?"done":i===at?"now":"")+'"></i>').join("")+'</span><span class="plst'+(it.status==="changes"?" warn":"")+'">'+esc(it.status==="changes"?"Needs changes":stLabel(it))+'</span>';
}
function renderPipeline(){
  const m=$("main");
  if(!$("plBar")||!m.contains($("plBar"))){
    m.innerHTML='<div class="plbar" id="plBar">'+
      '<div class="seg" role="group" aria-label="Pipeline view"><button type="button" data-pm="list">List</button><button type="button" data-pm="board">Board</button></div>'+
      '<input type="search" id="plQ" placeholder="Search GZ code or title" aria-label="Search GZ code or title" autocomplete="off">'+
      '<select id="plStage" aria-label="Stage"><option value="">All stages</option><option value="open">Not posted yet</option>'+STATUSES.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join("")+'</select>'+
      '</div><div id="plBody"></div>';
  }
  $("plQ").value=pipe.q; $("plStage").value=pipe.stage; $("plQ").hidden=$("plStage").hidden=pipe.mode!=="list";
  m.querySelectorAll("[data-pm]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.pm===pipe.mode)));
  if(pipe.mode==="board"){ renderColumns(STATUSES); return }
  renderPipeList();
}
/* Tapping a row in the list offers: open it, go to its file on the NAS, or go to where it was posted. */
function fileLink(it){ const v=vFor(it.id).find(v=>v.link); return v?v.link:"" }
function postLinks(it){
  const j=jobs[it.id]||{}, out=[], add=(l,u)=>{ if(u&&!out.some(x=>x[1]===u)) out.push([l,u]) }, done=it.status==="posted";
  if(j.ig&&j.ig.permalink) add("IG Reels",j.ig.permalink);
  if(j.fb&&j.fb.video&&(j.fb.state==="posted"||done)) add("FB Page","https://www.facebook.com/watch/?v="+encodeURIComponent(j.fb.video));
  if(it.postUrl) add(it.team==="ecomm"?"Listing":"Post",it.postUrl);
  it.platforms.forEach(p=>{ const h=(pMap[p].name.match(/@[\w.]+/)||[])[0]; if(h&&pMap[p].g==="tt"&&(done||(j[p]&&j[p].state==="posted"))) add(pMap[p].s+" "+h,"https://www.tiktok.com/"+h) });
  if(done&&!(j.ig&&j.ig.permalink)&&it.platforms.some(p=>pMap[p].g==="ig")&&metaState&&metaState.ig) add("IG @"+metaState.ig,"https://www.instagram.com/"+encodeURIComponent(metaState.ig)+"/");
  return out;
}
/* Post numbers, collected by the studio Mac (nas/gz_stats.py) into docs "stats". */
const fmtN=n=>n==null?"–":n>=1e6?(n/1e6).toFixed(1).replace(/\.0$/,"")+"M":n>=1e4?Math.round(n/1e3)+"k":n>=1e3?(n/1e3).toFixed(1).replace(/\.0$/,"")+"k":String(n);
const STAT_P={ig:"Instagram",fb:"Facebook",tt_gz:"TikTok Main",tt_my:"TikTok CN",tt_sg:"TikTok SG"};
const STAT_NEED={ig_insights:"Instagram views, reach, saves and shares show once Facebook is connected again with the new permission.",tt_list:"TikTok numbers show once TikTok allows reading the account's videos."};
function statTotals(id){ const s=stats[id]; if(!s||!s.p) return null; const v=Object.values(s.p); if(!v.length) return null;
  const sum=k=>v.some(x=>x[k]!=null)?v.reduce((a,x)=>a+(x[k]||0),0):null; return {views:sum("views"),likes:sum("likes"),comments:sum("comments")} }
const statShort=t=>!t?"":t.views!=null?fmtN(t.views)+" views":t.likes!=null?fmtN(t.likes)+" likes":"";
function statsHtml(id){
  const s=stats[id]; if(!s) return "";
  const ps=Object.keys(STAT_P).filter(k=>s.p&&s.p[k]), cols=[["views","Views"],["likes","Likes"],["comments","Comments"],["shares","Shares"],["saves","Saves"],["reach","Reach"]].filter(([k])=>ps.some(p=>s.p[p][k]!=null));
  let h='<div class="pstats"><div class="pstats-h"><b>Numbers</b><span class="hint">Updated '+(s.at?ago(s.at)+" ago":"")+'</span></div>';
  if(ps.length) h+='<div class="pstats-t" style="--n:'+cols.length+'"><span></span>'+cols.map(([,l])=>'<span class="th">'+l+'</span>').join("")+
    ps.map(p=>{ const x=s.p[p]; return '<span class="pn">'+(x.url?'<a href="'+esc(x.url)+'" target="_blank" rel="noopener">'+STAT_P[p]+' ↗</a>':STAT_P[p])+'</span>'+cols.map(([k])=>'<span class="'+(k==="views"?"big":"")+'">'+fmtN(x[k])+'</span>').join("") }).join("")+'</div>';
  const hv=(s.h||[]).filter(x=>x[1]>0);
  if(hv.length>2){ const mx=Math.max(...hv.map(x=>x[1])), t0=hv[0][0], t1=hv[hv.length-1][0]||t0+1;
    h+='<svg class="pspark" viewBox="0 0 300 48" preserveAspectRatio="none" aria-label="Total views over time"><polyline fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" points="'+hv.map(x=>((x[0]-t0)/Math.max(1,t1-t0)*300).toFixed(1)+","+(46-x[1]/mx*44).toFixed(1)).join(" ")+'"/></svg>' }
  (s.need||[]).forEach(k=>{ if(STAT_NEED[k]) h+='<p class="hint">'+esc(STAT_NEED[k])+'</p>' });
  if(!ps.length&&!(s.need||[]).length) h+='<p class="hint">No numbers yet.</p>';
  return h+'</div>';
}
function plMenuHtml(it){
  const link=fileLink(it), posts=postLinks(it); let f="";
  if(link.startsWith(NAS_MAC)){ const rel=link.slice(NAS_MAC.length), dir=rel.split("/").slice(0,-1).join("/");
    f='<a class="btn sm" href="'+esc(smbUrl(dir))+'" target="_blank" rel="noopener" title="Open its folder in Finder">Folder ↗</a><button class="btn sm ghost" type="button" data-copy="'+esc(link)+'">Copy path</button><code title="'+esc(rel)+'">'+esc(dir.split("/").pop()+" / "+rel.split("/").pop())+'</code>' }
  else if(/^https?:\/\//i.test(link)) f='<a class="btn sm" href="'+esc(link)+'" target="_blank" rel="noopener">Open file ↗</a>';
  else if(link) f='<button class="btn sm ghost" type="button" data-copy="'+esc(link)+'">Copy path</button><code>'+esc(link.split(/[\\/]/).pop())+'</code>';
  return '<div class="plmenu"><button class="btn sm primary" type="button" data-open="'+esc(it.id)+'">Open</button>'+
    '<div class="plm"><b>File</b>'+(f||'<span class="hint">Not on the NAS yet</span>')+'</div>'+
    (posts.length||it.status==="posted"?'<div class="plm"><b>'+(it.team==="ecomm"?"Live":"Posted")+'</b>'+(posts.length?posts.map(([l,u])=>'<a class="btn sm" href="'+esc(u)+'" target="_blank" rel="noopener">'+esc(l)+' ↗</a>').join(""):'<span class="hint">No link saved. Add it in Publish.</span>')+'</div>':"")+
    (stats[it.id]?'<div class="plm plnums">'+statsHtml(it.id)+'</div>':"")+'</div>';
}
function renderPipeList(){
  const body=$("plBody"); if(!body) return;
  const q=pipe.q.trim().toLowerCase();
  let list=[...items.values()].filter(visible).filter(it=>
    (!pipe.stage||(pipe.stage==="open"?it.status!=="posted"&&it.status!=="done":it.status===pipe.stage))&&
    (!q||(it.code+" "+it.title+" "+fileOf(it)).toLowerCase().includes(q)));
  const rank=it=>it.status==="changes"?STEPS.indexOf("review")+.5:it.status==="done"?STEPS.length-1:it.status==="hq"?STEPS.indexOf("approved")+.5:STEPS.indexOf(it.status);
  const key={code:it=>it.code?Number(it.code.slice(2)):1e9,title:it=>it.title.toLowerCase(),prog:rank,date:it=>it.date||"9999"}[pipe.sort]||(it=>0);
  list.sort((a,b)=>{ const x=key(a), y=key(b); return (x<y?-1:x>y?1:0)*pipe.dir||a.created-b.created });
  const th=(k,label)=>'<button type="button" data-ps="'+k+'" class="'+(pipe.sort===k?"on":"")+'">'+label+(pipe.sort===k?(pipe.dir>0?" ↑":" ↓"):"")+'</button>';
  body.innerHTML='<div class="pltable"><div class="plhead">'+th("code","File")+th("title","Title")+th("prog","Progress")+th("date","Post")+'</div>'+
    (list.length?list.map(it=>{
      const v=vFor(it.id)[0], f=fileOf(it), tm=TEAMS[it.team]||"";
      const on=pipe.menu===it.id;
      return '<div class="plitem'+(on?" on":"")+'"><button type="button" class="plrow" data-pl="'+esc(it.id)+'" aria-expanded="'+on+'" style="--c:'+(sMap[it.series]||{c:"var(--ink-3)"}).c+'">'+
        '<span class="plcode">'+brandTag(it)+(it.code?esc(it.code):'<em>—</em>')+(v?'<small>v'+v.n+'</small>':"")+'</span>'+
        '<span class="pltitle"><b>'+esc(it.title)+'</b><small>'+esc([tm,it.type==="design"?"Design":""].filter(Boolean).join(" · "))+(f?'<span class="plfile" title="'+esc(f)+'">'+esc(f)+'</span>':"")+'</small></span>'+
        '<span class="plprog">'+progHtml(it)+'</span>'+
        '<span class="pldate">'+(it.date?esc(shortDate(it.date)):'<em>No date</em>')+(statShort(statTotals(it.id))?'<small class="plviews">'+statShort(statTotals(it.id))+'</small>':"")+'</span></button>'+(on?plMenuHtml(it):"")+'</div>';
    }).join(""):'<p class="empty">Nothing matches.</p>')+
    '</div><p class="hint plcount">'+list.length+' of '+[...items.values()].filter(visible).length+'</p>';
}
function renderColumns(cols){
  const all=sorted([...items.values()].filter(visible)), ec=isEc();
  const groups=ec?EC_PIPE:cols.map(c=>({id:c.id,name:c.name,sts:[c.id],k:ST_K[c.id]||"var(--ink-3)"}));
  ($("plBody")||$("main")).innerHTML='<div class="gboard">'+groups.map(g=>{
    const list=all.filter(i=>g.sts.includes(i.status)), open=pipeOpen.has(g.id)&&list.length>0;
    return '<section class="'+(ec?"":"col ")+'qg'+(open?" open":"")+'"'+(ec?"":' data-status="'+g.id+'"')+' style="--k:'+g.k+'">'+qbtn(g.id,g.name,list.length,open,"data-pg")+
      (open?'<div class="qlist">'+list.map(i=>chip(i,true)).join("")+'</div>':"")+'</section>';
  }).join("")+'</div>';
}
function render(){
  if(isHr()&&!["home","tasks","shoots"].includes(view)){ view="home"; history.replaceState(null,"","#home") }
  if(view==="posted"&&isEc()){ view="home"; history.replaceState(null,"","#home") }
  if(view==="shoots"&&isMk()){ view="home"; history.replaceState(null,"","#home") }
  if(view==="edit"&&myRole()&&!isCr()){ view="home"; history.replaceState(null,"","#home") }
  renderHeader(); renderFilters();
  ["vCal","vRev","vPipe"].forEach(k=>{ $(k).hidden=isHr() });
  $("vShoot").hidden=!(isCr()||isHr()); $("vEdit").hidden=!isCr(); $("vPosted").hidden=isHr()||isEc();
  const hv=view==="home", sv=view==="shoots", ev=view==="edit", pv=view==="posted";
  $("homeView").hidden=!hv; $("shoots").hidden=!sv; $("editView").hidden=!ev; $("postedView").hidden=!pv;
  const rev=view==="review", tv=view==="tasks"||sv||ev||pv;
  $("layout").classList.toggle("full",rev||tv||hv||isEc()); $("main").hidden=rev||tv||hv; $("desk").hidden=!rev; $("tasks").hidden=!(view==="tasks"||sv); $("fbar").hidden=(hv||ev)&&!brandsOn(); $("filters").hidden=tv||hv||ev||isEc(); if(ev) $("teamFilter").hidden=true; fltSync();
  if(hv) renderHome();
  else if(ev) renderEdit();
  else if(view==="calendar") renderCalendar();
  else if(rev) renderDesk();
  else if(sv) renderShoots();
  else if(pv){ if(window.gzPosted) gzPosted.render() }
  else if(tv) {}
  else renderPipeline();
  renderFocus(); renderIdeas(); renderNotifs(); renderTasks();
  if($("dlg").open&&editingId) renderPublish();
}

/* Persistence */
function writeErr(e,what){
  const code=e&&e.code;
  if(code==="not_granted"||code==="revoked"){ toast("You don’t have edit access for "+what+". Ask the plan owner to give you edit access."); return true }
  if(code==="resource_exhausted"||code==="quota_exceeded"){ toast("Saving too fast. Wait a moment and try again."); return false }
  toast("Couldn’t save "+what+". Check your connection and try again."); return false;
}
async function persist(id,data){
  if(readOnly){toast("This plan is view only for you.");return}
  if(data) items.set(id,data); else items.delete(id);
  saveCache(); render();
  if(mode!=="db") return;
  try{ const ref=db.collection("items").doc(id); if(data){const {id:_,...rest}=data; await ref.set(rest)} else await ref.delete() }
  catch(e){ if(writeErr(e,"the plan")){readOnly=true;setNote();render()} }
}
async function resolveNames(){
  if(!userNs) return;
  const ids=new Set();
  versions.forEach(v=>v.by&&ids.add(v.by)); feedback.forEach(f=>f.by&&ids.add(f.by));
  items.forEach(i=>["approvedBy","submittedBy","changesBy","postedBy","createdBy"].forEach(k=>i[k]&&ids.add(i[k])));
  Object.keys(team).forEach(id=>ids.add(id));
  tasks.forEach(t=>{ t.by&&ids.add(t.by); t.doneBy&&ids.add(t.doneBy) });
  // Ask again for anyone still unnamed: a teammate's profile can arrive after their first note
  const need=[...ids].filter(id=>(!(id in names)||names[id]==="Someone")&&id!==myId); if(!need.length) return;
  need.forEach(id=>{ if(!(id in names)) names[id]="Someone" });
  try{ const ps=await userNs.profiles(need); let changed=false;
    need.forEach(id=>{ if(ps[id]&&ps[id].name&&names[id]!==ps[id].name){ names[id]=ps[id].name; changed=true } });
    if(changed) render(); }catch(e){}
}
async function connect(){
  if(!window.claude||typeof window.claude.use!=="function"){mode="local";setNote();renderNotifs();renderFocus();return}
  const timer=setTimeout(()=>{ if(!live.items){mode="local";setNote();renderNotifs();renderFocus()} },10000);
  try{
    userNs=await window.claude.use("user");
    if(userNs){ try{myId=await userNs.id()}catch(e){} try{amOwner=await userNs.isOwner()}catch(e){} try{ const me=await userNs.me(); myName=(me&&me.name)||"" }catch(e){} }
    try{ assets=await window.claude.use("assets") }catch(e){ assets=null }
    const d=await window.claude.use("db");
    if(!d){clearTimeout(timer);mode="local";setNote();renderNotifs();renderFocus();return}
    db=d; mode="db";
    /* Private note of this viewer's own id, so a personal alert job can skip their own actions */
    if(myId) db.collection("data/users/"+myId).doc("prefs").get().then(s=>{ const p=s&&s.exists?s.data()||{}:{}; if(typeof p.cat==="boolean"&&p.cat!==catOn) setCat(p.cat,false) }).catch(()=>{});
    if(myId){ const me=db.collection("data/users/"+myId).doc("whoami"); me.get().then(s=>{ if(!s.exists||(s.data()||{}).id!==myId) return me.set({id:myId}) }).catch(()=>{}) }
    db.collection("items").onSnapshot(snap=>{
      clearTimeout(timer); const wasLive=live.items; live.items=true;
      const m=new Map(); snap.docs.forEach(x=>{ if(x.exists) m.set(x.id,normalize(x.id,x.data())) });
      const before=wasLive?items:null;
      raw.items=m; applyPreview(); saveCache(); setNote(); render(); resolveNames(); syncShootScripts();
      if(before) catWatch(before,m);
    },()=>{clearTimeout(timer);mode="local";setNote();toast("Couldn’t load the online plan. Showing the copy on this device.")});
    db.collection("versions").onSnapshot(snap=>{
      raw.versions=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,item:String(v.item||""),n:Number(v.n)||1,link:String(v.link||""),asset:String(v.asset||""),assetType:String(v.assetType||""),note:String(v.note||""),files:normFiles(v.files),at:Number(v.at)||0,by:String(v.by||""),gone:Number(v.previewGone)||0,
        tt:v.tt&&typeof v.tt==="object"&&v.tt.link?{link:String(v.tt.link),name:String(v.tt.name||""),asset:/^\/_blob\/[A-Za-z0-9_-]+$/.test(String(v.tt.asset||""))?String(v.tt.asset):"",late:!!v.tt.late,at:Number(v.tt.at)||0}:null}}); applyPreview();
      render(); resolveNames();
    },()=>{});
    db.collection("feedback").onSnapshot(snap=>{
      raw.feedback=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,item:String(v.item||""),text:String(v.text||""),version:Number(v.version)||0,img:Number(v.img)>0?Number(v.img):null,t:secOrNull(v.t),t2:secOrNull(v.t2),files:normFiles(v.files),at:Number(v.at)||0,by:String(v.by||""),done:!!v.done}}); applyPreview();
      render(); resolveNames();
    },()=>{});
    db.collection("tasks").onSnapshot(snap=>{
      live.tasks=true;
      raw.tasks=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,text:String(v.text||"").slice(0,200),for:ROLES[v.for]?v.for:"content",
        due:typeof v.due==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v.due)?v.due:"",done:!!v.done,doneBy:String(v.doneBy||""),doneAt:Number(v.doneAt)||0,by:String(v.by||""),at:Number(v.at)||0}}).filter(t=>t.text);
      applyPreview(); render(); resolveNames(); taskWatch();
    },()=>{ live.tasks=true; renderTasks() });
    db.collection("shoots").onSnapshot(snap=>{
      live.shoots=true;
      shoots=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,talent:Array.isArray(v.talent)?v.talent.map(String):[],item:String(v.item||""),items:Array.isArray(v.items)?v.items.map(String).filter(Boolean).slice(0,12):v.item?[String(v.item)]:[],scripts:shScripts(v.scripts),title:String(v.title||""),
        start:Number(v.start)||0,end:Number(v.end)||0,location:String(v.location||""),notes:String(v.notes||""),status:["proposed","confirmed","declined","cancelled"].includes(v.status)?v.status:"proposed",
        reply:String(v.reply||""),by:String(v.by||""),at:Number(v.at)||0,respondedBy:String(v.respondedBy||""),respondedAt:Number(v.respondedAt)||0,movedFrom:Number(v.movedFrom)||0,movedTo:Number(v.movedTo)||0}}).filter(x=>x.start&&x.end>x.start);
      render(); shootWatch(); syncShootScripts();
    },()=>{ live.shoots=true });
    db.collection("availability").onSnapshot(snap=>{
      avail=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,user:String(v.user||""),start:Number(v.start)||0,end:Number(v.end)||0}}).filter(x=>x.end>x.start);
      if(view==="shoots") renderShoots();
    },()=>{});
    db.collection("busy").onSnapshot(snap=>{
      busy=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {user:String(v.user||""),start:Number(v.start)||0,end:Number(v.end)||0}}).filter(x=>x.end>x.start);
      if(view==="shoots") renderShoots();
    },()=>{});
    db.collection("inbox").onSnapshot(snap=>{
      raw.inbox=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,path:String(v.path||""),name:String(v.name||"video"),asset:String(v.asset||""),assetType:String(v.assetType||"video/mp4"),size:Number(v.size)||0,mtime:Number(v.mtime)||0,at:Number(v.at)||0}}).sort((a,b)=>a.at-b.at); applyPreview();
      render();
    },()=>{});
    db.collection("team").onSnapshot(snap=>{
      live.team=true;
      const t={}; snap.docs.forEach(x=>{ if(x.exists){ const r=(x.data()||{}).role; if(ROLES[r]) t[x.id]=r } });
      team=t; render(); resolveNames(); maybeAskRole();
      if($("roleDlg").open) renderRoleDlg();
    },()=>{});
    db.collection("scripts").onSnapshot(snap=>{
      scripts=new Map(snap.docs.filter(x=>x.exists).map(x=>[x.id,x.data()||{}]));
      if(view==="edit"&&!(window.gzScript&&gzScript.isOpen())) render();
      if(editingId&&$("dlg")&&$("dlg").open) scriptBtn();
      if(window.gzScript) scripts.forEach((d,id)=>gzScript.remote(id,d));
      if(window.gzAdjust&&gzAdjust.boardRefresh) gzAdjust.boardRefresh();
    },()=>{});
    db.collection("edits").onSnapshot(snap=>{
      edits=new Map(snap.docs.filter(x=>x.exists).map(x=>[x.id,x.data()||{}]));
      if(editingId&&$("dlg")&&$("dlg").open) scriptBtn();
      if(window.gzScript&&gzScript.isOpen()) gzScript.refresh(edits);
      if(view==="edit"&&!(window.gzAdjust&&gzAdjust.isOpen())) render();
      if(window.gzAdjust) edits.forEach((d,id)=>gzAdjust.remote(id,d));
      if(window.gzAdjust&&gzAdjust.boardRefresh) gzAdjust.boardRefresh();
    },()=>{});
    db.collection("stats").onSnapshot(snap=>{
      const j={}; snap.docs.forEach(x=>{ if(x.exists) j[x.id]=x.data()||{} }); stats=j;
      if(view==="pipeline"&&pipe.mode==="list") renderPipeList(); if($("dlg").open&&editingId) renderPublish();
      if(view==="posted"&&window.gzPosted) gzPosted.render();
    },()=>{});
    db.collection("postjobs").onSnapshot(snap=>{
      const j={}; snap.docs.forEach(x=>{ if(x.exists) j[x.id]=x.data()||{} }); jobs=j;
      if(view==="home") renderHome(); if($("dlg").open&&editingId) renderPublish();
    },()=>{});
    loadMeta(); loadTT();
    db.collection("ideas").onSnapshot(snap=>{
      liveIdeas=true;
      ideas=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,title:String(v.title||"").slice(0,200),notes:String(v.notes||"").slice(0,20000),by:String(v.by||""),at:Number(v.at)||0}}).filter(x=>x.title).sort((a,b)=>b.at-a.at);
      renderIdeas();
    },()=>{ liveIdeas=false; renderIdeas() });
    db.collection("focus").onSnapshot(snap=>{
      live.focus=true;
      raw.focus=snap.docs.filter(x=>x.exists).map(x=>{const v=x.data()||{};return {id:x.id,name:String(v.name||""),month:String(v.month||""),created:Number(v.created)||0}}).filter(f=>f.name).sort((a,b)=>a.created-b.created); applyPreview();
      renderFocus();
    },()=>renderFocus());
  }catch(e){clearTimeout(timer);mode="local";setNote();renderNotifs();renderFocus()}
}

/* Dialog */
function buildForm(){
  $("fSeries").innerHTML=SERIES.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join("");
  $("fStatus").innerHTML=STATUSES.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join("");
  $("fPlatforms").innerHTML=PLATFORMS.map(p=>'<label title="'+esc(p.name)+'"><input type="checkbox" value="'+p.id+'" aria-label="'+esc(p.name)+'"><span>'+esc(p.s)+'</span></label>').join("");
  $("fLangs").innerHTML=LANGS.map(p=>'<label><input type="checkbox" value="'+p.id+'"><span>'+esc(p.name)+'</span></label>').join("");
  $("fSizes").innerHTML=SIZES.map(p=>'<label title="'+esc(p.name)+'"><input type="checkbox" value="'+p.id+'" aria-label="'+esc(p.name)+'"><span>'+esc(p.s)+'</span></label>').join("");
}
function setTab(t){
  if(t!=="publish") t="plan";
  dlgTab=t;
  [["plan","tPlan","pPlan"],["publish","tPub","pPub"]].forEach(([k,b,p])=>{ $(b).setAttribute("aria-selected",k===t); $(p).hidden=k!==t });
  if(t==="publish") renderPublish();
}
function openItem(id,presetDate,presetProduct){
  if(readOnly&&!id) return;
  editingId=id||null; editingProduct=id?"":(presetProduct||""); ideaFrom=null;
  const it=id?items.get(id):{title:presetProduct||"",series:presetProduct||isEc()?"product":(filters.size===1?[...filters][0]:"garage"),status:"idea",platforms:isEc()?["shopee","lazada"]:["reel"],langs:[],kind:"",date:presetDate||"",notes:"",caption:"",
    type:myRole()==="ecomm"?"design":"video",sizes:[],sizeNote:"",refs:[],team:isMk()?myRole():(teamF||"marketing"),brand:brandF||"mll"};
  if(!it) return;
  $("fTitle").value=it.title==="Untitled"&&id?"":it.title;
  $("fStatus").querySelectorAll("option").forEach(o=>{ o.disabled=o.value!==it.status&&(o.value==="scheduled"||isCr()&&["approved","hq","posted","done"].includes(o.value)) });
  $("fTeamWrap").hidden=!isCr(); $("fTeam").value=it.team||(isMk()?myRole():"marketing");
  $("fBrandWrap").hidden=!brandsOn(); $("fBrand").value=it.brand||"mll";
  $("fSeries").value=it.series; $("fStatus").value=it.status; $("fDate").value=it.date; $("fDue").value=it.due||""; $("fNotes").value=it.notes; $("fCaption").value=it.caption||"";
  $("fPlatforms").querySelectorAll("input").forEach(i=>i.checked=it.platforms.includes(i.value));
  $("fLangs").querySelectorAll("input").forEach(i=>i.checked=it.langs.includes(i.value));
  $("fKind").querySelectorAll("input").forEach(i=>i.checked=it.kind===i.value);
  $("fType").querySelectorAll("input").forEach(i=>i.checked=(it.type||"video")===i.value);
  $("fSizes").querySelectorAll("input").forEach(i=>i.checked=(it.sizes||[]).includes(i.value));
  $("fSizeNote").value=it.sizeNote||"";
  $("fRefs").innerHTML=attHtml(it.refs||[]);
  pending.refs=[]; renderPending("refs"); coverPending=null; renderCover();
  $("fMore").open=!!(it.kind||(it.langs||[]).length||(it.refs||[]).length||it.notes);
  typeFields(); platVis();
  $("fCode").hidden=!(id&&it.code); $("fCode").textContent=id&&it.code?it.code:"";
  $("fDelete").hidden=!id||readOnly; $("fDelete").textContent="Delete"; $("fDelete").dataset.armed="";
  $("fSave").hidden=readOnly; $("pubInfo")._h=""; scriptBtn();
  tint();
  setTab(id&&["approved","scheduled"].includes(it.status)?"publish":"plan");
  $("dlg").showModal();
  if(!id) setTimeout(()=>$("fTitle").focus(),30);
}
/* Platforms follow the team: E-commerce → Shopee, Lazada, Website; marketing → social */
function platVis(){
  const team=isCr()?$("fTeam").value:(isMk()?myRole():"marketing"), shop=team==="ecomm", both=team==="both"||(isMk()&&editingId&&(items.get(editingId)||{}).team==="both");
  const br=brandsOn()?($("fBrand").value||"mll"):"mll";
  $("fPlatforms").querySelectorAll("label").forEach(l=>{ const v=l.querySelector("input").value; l.hidden=(!both&&(shop?!SHOP_P.includes(v):SHOP_P.includes(v)))||(pMap[v].legacy&&!l.querySelector("input").checked)||(pMap[v].brand&&pMap[v].brand!==br) });
  const lab=$("fDate").closest(".f").querySelector(".lab"); if(lab) lab.textContent=shop?"Needed by":"Post";
  $("fSeries").closest(".f").hidden=isEc();
}
function typeFields(){ const d=(document.querySelector("#fType input:checked")||{}).value==="design"; $("fSizesWrap").hidden=!d; $("fKindWrap").hidden=d; if($("coverWrap")) $("coverWrap").hidden=d }
function tint(){ $("dlgInner").style.setProperty("--c",sMap[$("fSeries").value].c) }
function formData(prev,id){
  const d={id,title:$("fTitle").value.trim()||(prev?prev.title:"Untitled"),series:$("fSeries").value,status:$("fStatus").value,
    platforms:[...$("fPlatforms").querySelectorAll("input:checked")].map(i=>i.value),
    langs:[...$("fLangs").querySelectorAll("input:checked")].map(i=>i.value),
    kind:(document.querySelector("#fKind input:checked")||{}).value||"",
    date:$("fDate").value||"",due:$("fDue").value||"",notes:$("fNotes").value.trim(),caption:$("fCaption").value,
    created:prev?prev.created:Date.now(),product:prev?prev.product:editingProduct,
    type:(document.querySelector("#fType input:checked")||{}).value==="design"?"design":"video",
    sizes:[...$("fSizes").querySelectorAll("input:checked")].map(i=>i.value),
    sizeNote:$("fSizeNote").value.trim().slice(0,300),
    refs:prev?prev.refs||[]:[], cover:prev?prev.cover||null:null};
  STAMP_KEYS.forEach(k=>{ d[k]=prev?prev[k]:(k.endsWith("By")?"":0) });
  d.createdBy=prev?prev.createdBy:(myId||"");
  d.brand=brandsOn()?($("fBrand").value||"mll"):(prev?prev.brand:"mll");
  d.code=prev&&prev.code?prev.code:nextCode(d.brand);
  d.team=isMk()?(prev&&prev.team==="both"?"both":myRole()):(isCr()?$("fTeam").value:(prev?prev.team:"marketing"));
  return d;
}
async function saveItem(close){
  if(!$("fTitle").value.trim()){setTab("plan");$("fTitle").focus();toast("Give it a title first.");return}
  const isNew=!editingId;
  const id=editingId||newId();
  const prev=editingId?items.get(editingId):null;
  const data=formData(prev,id);
  if(pending.refs.length){
    if(!assets){ toast("You can’t upload files here. Remove the references or add them later."); return }
    $("fSave").disabled=true; $("fSave").textContent="Uploading…";
    try{ data.refs=[...data.refs,...await uploadPending("refs")]; pending.refs=[]; renderPending("refs") }
    catch(e){ uploadErr(e); return }
    finally{ $("fSave").disabled=false; $("fSave").textContent="Save" }
  }
  if(coverPending&&assets){
    $("fSave").disabled=true; $("fSave").textContent="Uploading…";
    try{ const f=coverPending, r=await assets.upload(f,{type:typeFor(f)}); data.cover={id:r.id,name:f.name,type:r.contentType||typeFor(f)}; coverPending=null }
    catch(e){ uploadErr(e); return }
    finally{ $("fSave").disabled=false; $("fSave").textContent="Save" }
  }
  if(!prev||prev.status!==data.status) Object.assign(data,stamp(data.status,id));
  persist(id,data);
  if(isNew&&ideaFrom&&db){ const from=ideaFrom; ideaFrom=null; db.collection("ideas").doc(from).delete().catch(()=>{}) }
  if(isNew){ editingId=id; $("fDelete").hidden=readOnly; toast("Added."); }
  else toast("Saved.");
  if(close!==false) $("dlg").close(); else renderPublish();
}
function setStatusFor(id,st,useForm){
  const prev=items.get(id); if(!prev) return;
  if(st==="approved") st=approveTo(prev);
  const inDlg=useForm&&$("dlg").open&&editingId===id;
  const next={...(inDlg?formData(prev,id):prev),status:st,...stamp(st,id)};
  if(st==="done"&&prev.status!=="done") next.doneFrom=prev.status;
  if(inDlg) $("fStatus").value=st;
  persist(id,next);
  if(st==="approved"||st==="posted"||st==="done") catMove("hop");
}

// An MLL product design approved before the HQ step existed (or put back to Approved): send it to MLL HQ now
function sendToHQ(id){
  const prev=items.get(id); if(!prev||prev.status!=="approved") return;
  const t=Date.now(), next={...prev,status:"hq",hqSentAt:t}; if(!next.approvedAt){ next.approvedAt=t; next.approvedBy=myId||"" }
  if($("dlg").open&&editingId===id) $("fStatus").value="hq";
  persist(id,next); toast("Sent to MLL HQ for review.");
}
// MLL HQ's answer on a product design: approved → Completed; changes → Needs changes; null = undo the team's
// approval (back to In review)
function hqDecide(id,ok){
  const prev=items.get(id); if(!prev||prev.status!=="hq") return;
  const me=myId||"", t=Date.now(); let next, msg;
  if(ok===true){ next={...prev,status:"done",hqBy:me,hqAt:t,doneAt:t,doneFrom:"hq"}; msg="Approved by MLL HQ. Completed."; catMove("hop") }
  else if(ok===false){ next={...prev,status:"changes",changesBy:me,changesAt:t,hqSentAt:0}; msg="Sent back for changes from MLL HQ." }
  else { next={...prev,status:"review",approvedBy:"",approvedAt:0,hqSentAt:0}; msg="Back to review." }
  if($("dlg").open&&editingId===id) $("fStatus").value=next.status;
  persist(id,next); toast(msg);
}
// Completed back to what it was before (In review, or MLL HQ review), its approval cleared
function reopenDone(id){
  const prev=items.get(id); if(!prev||prev.status!=="done") return;
  const back=stMap[prev.doneFrom]&&prev.doneFrom!=="done"?prev.doneFrom:"review";
  const next={...prev,status:back,doneFrom:"",doneAt:0,hqAt:0,hqBy:""}; if(back!=="approved"&&back!=="hq"){ next.approvedBy=""; next.approvedAt=0 }
  if($("dlg").open&&editingId===id) $("fStatus").value=back;
  persist(id,next); toast("Reopened: back to "+stMap[back].name+".");
}

/* Attachments and video times */
const ACCEPT={png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",gif:"image/gif",webp:"image/webp",svg:"image/svg+xml",mp4:"video/mp4",webm:"video/webm",pdf:"application/pdf",csv:"text/csv",md:"text/markdown",json:"application/json",txt:"text/plain"};
const ACCEPT_TYPES=new Set(Object.values(ACCEPT));
function typeFor(f){ if(ACCEPT_TYPES.has(f.type)) return f.type; const ext=(f.name.split(".").pop()||"").toLowerCase(); return ACCEPT[ext]||"" }
const secOrNull=v=>typeof v==="number"&&isFinite(v)&&v>=0?v:null;
// a cover keeps where it came from on the NAS, so the NAS job can move it with the video
function normCover(c){
  const f=normFiles(c&&typeof c==="object"?[c]:[])[0]; if(!f) return null;
  if(typeof c.link==="string"&&c.link) f.link=c.link.slice(0,600);
  if(Number(c.size)>0) f.size=Number(c.size);
  if(Number(c.mtime)>0) f.mtime=Number(c.mtime);
  if(c.from==="nas") f.from="nas";
  if(Number(c.at)>0) f.at=Number(c.at);
  return f;
}
const normFiles=a=>Array.isArray(a)?a.filter(f=>f&&typeof f.id==="string"&&/^[A-Za-z0-9_-]{8,64}$/.test(f.id)).slice(0,30).map(f=>({id:f.id,name:String(f.name||"file"),type:String(f.type||"")})):[];
function parseTime(str){
  str=String(str||"").trim(); if(!str) return null;
  let m=str.match(/^(\d{1,3}):([0-5]?\d)(?:\.\d+)?$/); if(m) return Number(m[1])*60+Number(m[2]);
  m=str.match(/^(\d{1,4})(?:\.\d+)?s?$/i); if(m) return Number(m[1]);
  return NaN;
}
function attHtml(files){
  if(!files||!files.length) return "";
  return '<div class="atts">'+files.map(f=>{
    const url="/_blob/"+f.id;
    if(f.type.startsWith("image/")) return '<button type="button" class="img" data-lb="'+url+'" data-name="'+esc(f.name)+'" title="View '+esc(f.name)+'"><img src="'+url+'" alt="'+esc(f.name)+'" loading="lazy"></button>';
    if(f.type.startsWith("video/")) return '<video src="'+url+'" controls preload="metadata" playsinline></video>';
    const kind=f.type==="application/pdf"?"PDF":(f.name.split(".").pop()||"FILE").toUpperCase().slice(0,4);
    return '<button type="button" class="attf" data-dl="'+url+'" data-name="'+esc(f.name)+'" title="Save '+esc(f.name)+'"><b>'+esc(kind)+'</b>'+esc(f.name)+'</button>';
  }).join("")+'</div>';
}
const pending={fb:[],v:[],refs:[]};
const PEN_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>';
const canMark=f=>!!$("mkDlg")&&/^image\/(png|jpeg|webp)$/.test((f&&f.type)||"");
function renderPending(k){
  $(k+"Files").innerHTML=pending[k].map((f,i)=>'<span class="att-p">'+(f.type.startsWith("image/")?'<img src="'+(f._u||(f._u=URL.createObjectURL(f)))+'" alt="">':"")+esc(f.name)+(k==="fb"&&canMark(f)?'<button type="button" class="att-mk" data-mk="'+i+'" aria-label="Mark up '+esc(f.name)+'" title="Mark up">'+PEN_SVG+'</button>':"")+'<button type="button" data-rm="'+k+':'+i+'" aria-label="Remove '+esc(f.name)+'">×</button></span>').join("");
}
function addPending(k,files){
  let bad=[];
  [...files].forEach(f=>{
    if(!typeFor(f)){ bad.push(f.name+" (this file type can’t be attached)"); return }
    const cap=f.type.startsWith("image/")?50:20;
    if(f.size>cap*1024*1024){ bad.push(f.name+" (over "+cap+" MB)"); return }
    if(pending[k].length>=8){ bad.push(f.name+" (8 files max)"); return }
    pending[k].push(f);
  });
  renderPending(k);
  if(bad.length) toast("Not attached: "+bad.join(", ")+". Use images up to 50 MB, or MP4, PDF or text files under 20 MB.");
}
async function uploadPending(k){
  const out=[];
  for(const f of pending[k]){
    const r=await assets.upload(f,{type:typeFor(f)});
    out.push({id:r.id,name:f.name,type:r.contentType||typeFor(f)});
  }
  return out;
}
function uploadErr(e){
  const c=e&&e.code;
  toast(c==="too_large"?"A file is too big. Keep pictures under 50 MB and other files under 20 MB.":c==="unsupported_type"?"A file type can’t be uploaded. Use images, MP4, PDF or text files.":c==="quota_or_state"?"File storage is full. Remove old previews or add the NAS link only.":c==="not_granted"?"You don’t have permission to upload files here.":"Upload failed. Check your connection and try again.");
}

/* View and save attachments inside the app */
let dlNs, lbFile=null;
async function getDl(){ if(dlNs===undefined){ try{ dlNs=(window.claude&&typeof window.claude.use==="function")?await window.claude.use("downloads"):null }catch(e){ dlNs=null } } return dlNs }
const EXT_BY_TYPE={"image/png":"png","image/jpeg":"jpg","image/gif":"gif","image/webp":"webp","image/svg+xml":"svg","video/mp4":"mp4","video/webm":"webm","application/pdf":"pdf","text/csv":"csv","text/markdown":"md","application/json":"json","text/plain":"txt"};
async function dlFile(url,name){
  const dl=await getDl();
  if(!dl){ toast("Saving files isn’t available in this view. Right-click the image and choose Save Image As."); return }
  try{
    const r=await fetch(url); if(!r.ok) throw {code:"fetch"};
    const blob=await r.blob();
    let fn=String(name||"file"); if(!/\.[a-z0-9]{2,5}$/i.test(fn)) fn+="."+(EXT_BY_TYPE[blob.type]||"png");
    await dl.save({filename:fn,data:blob}); toast("Saved.");
  }catch(e){
    const c=e&&e.code; if(c==="declined") return;
    toast(c==="fetch"?"Couldn’t load that file. It may have been removed.":c==="rejected_extension"?"This file type can’t be saved here.":c==="rate_limited"?"A save is already waiting for you. Finish that one first.":"Couldn’t save the file. Try again.");
  }
}
/* Zoom for pictures (the attachment viewer and the mark-up editor). The box scrolls; the element is sized to w*z by h*z.
   Long pictures (twice as tall as wide, like shop listing images) open at full width so they can be read by scrolling.
   ⌘/Ctrl + scroll, a trackpad pinch or two fingers zoom; double-click or double-tap zooms in where you tap. */
function zoomer(box,el,bar,o){
  o=o||{};
  const Z={z:1,w:0,h:0,ptr:new Map(),pinch:null,pan:null,tapAt:0,tapXY:null};
  const rel=(x,y)=>{ const r=box.getBoundingClientRect(); return [x-r.left,y-r.top] };
  Z.fits=()=>{ const cs=getComputedStyle(box), px=parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight), py=parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom);
    const bw=Math.max(40,box.clientWidth-px-2), bh=Math.max(40,box.clientHeight-py-2), width=Math.min(1,bw/Z.w);
    return {width,whole:Math.min(width,bh/Z.h)} };
  Z.long=()=>Z.h/Z.w>2;
  Z.home=()=>{ const f=Z.fits(); return Z.long()?f.width:f.whole };
  Z.set=(z,fx,fy)=>{
    if(!Z.w) return; const f=Z.fits(), lo=Math.min(f.whole,1), hi=Math.max(4,f.width*2);
    z=Math.max(lo,Math.min(hi,z));
    if(fx==null){ fx=box.clientWidth/2; fy=box.clientHeight/2 }
    const ix=(box.scrollLeft+fx-el.offsetLeft)/Z.z, iy=(box.scrollTop+fy-el.offsetTop)/Z.z;
    Z.z=z; el.style.width=(Z.w*z)+"px"; el.style.height=(Z.h*z)+"px";
    box.scrollLeft=ix*z+el.offsetLeft-fx; box.scrollTop=iy*z+el.offsetTop-fy;
    Z.ui();
  };
  Z.reset=(w,h)=>{ Z.w=w; Z.h=h; Z.z=1; Z.ptr.clear(); Z.pinch=Z.pan=null; if(!w) { el.style.width=el.style.height=""; return }
    Z.z=Z.home(); el.style.width=(w*Z.z)+"px"; el.style.height=(h*Z.z)+"px"; box.scrollTop=0; box.scrollLeft=Math.max(0,(box.scrollWidth-box.clientWidth)/2); Z.ui() };
  Z.step=(k,fx,fy)=>Z.set(Z.z*k,fx,fy);
  Z.ui=()=>{ if(!bar) return; const f=Z.fits(), at=(a,b)=>Math.abs(a-b)<.005;
    bar.querySelector('[data-z="one"]').textContent=Math.round(Z.z*100)+"%";
    bar.querySelector('[data-z="out"]').disabled=Z.z<=Math.min(f.whole,1)+.001;
    bar.querySelector('[data-z="in"]').disabled=Z.z>=Math.max(4,f.width*2)-.001;
    const fb=bar.querySelector('[data-z="fit"]'); fb.textContent=Z.long()&&at(Z.z,f.whole)?"Fit width":Z.long()&&!at(f.width,f.whole)?"Whole":"Fit";
  };
  if(bar) bar.addEventListener("click",e=>{ const b=e.target.closest("[data-z]"); if(!b||!Z.w) return; const k=b.dataset.z, f=Z.fits();
    if(k==="in") Z.step(1.25); else if(k==="out") Z.step(1/1.25); else if(k==="one") Z.set(1);
    else Z.set(Z.long()&&Math.abs(Z.z-f.whole)<.005?f.width:f.whole);
    if(Z.long()&&k==="fit"&&Math.abs(Z.z-f.width)<.005) box.scrollTop=0;
  });
  box.addEventListener("wheel",e=>{ if(!(e.ctrlKey||e.metaKey)||!Z.w) return; e.preventDefault(); const [x,y]=rel(e.clientX,e.clientY); Z.set(Z.z*Math.exp(-Math.max(-60,Math.min(60,e.deltaY))*.01),x,y) },{passive:false});
  let g0=1; box.addEventListener("gesturestart",e=>{ e.preventDefault(); g0=Z.z });
  box.addEventListener("gesturechange",e=>{ e.preventDefault(); const [x,y]=rel(e.clientX,e.clientY); Z.set(g0*e.scale,x,y) });
  const dbl=(x,y)=>{ const h=Z.home(); if(Z.z>=Math.max(h*2.9,1.99)) Z.set(h,x,y); else Z.set(Math.max(Z.z*2,1),x,y) };
  if(!o.draw) box.addEventListener("dblclick",e=>{ if(!Z.w) return; e.preventDefault(); const [x,y]=rel(e.clientX,e.clientY); dbl(x,y) });
  // Pointer handling. With o.draw one finger or the mouse draws, so only two fingers move and zoom.
  Z.down=e=>{
    if(!Z.w||(e.pointerType==="mouse"&&e.button!==0)) return false;
    Z.ptr.set(e.pointerId,[e.clientX,e.clientY]);
    if(Z.ptr.size===2){ const [a,b]=[...Z.ptr.values()]; Z.pinch={d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,z:Z.z,m:[(a[0]+b[0])/2,(a[1]+b[1])/2]}; Z.pan=null; return true }
    if(Z.ptr.size===1&&!o.draw){ Z.pan={x:e.clientX,y:e.clientY,l:box.scrollLeft,t:box.scrollTop,moved:false}; box.classList.add("drag"); return true }
    return false;
  };
  Z.move=e=>{
    if(!Z.ptr.has(e.pointerId)) return false; Z.ptr.set(e.pointerId,[e.clientX,e.clientY]);
    if(Z.pinch&&Z.ptr.size>=2){ const [a,b]=[...Z.ptr.values()], m=[(a[0]+b[0])/2,(a[1]+b[1])/2], d=Math.hypot(a[0]-b[0],a[1]-b[1])||1;
      box.scrollLeft-=m[0]-Z.pinch.m[0]; box.scrollTop-=m[1]-Z.pinch.m[1]; Z.pinch.m=m;
      const [x,y]=rel(m[0],m[1]); Z.set(Z.pinch.z*d/Z.pinch.d,x,y); return true }
    if(Z.pan){ const dx=e.clientX-Z.pan.x, dy=e.clientY-Z.pan.y; if(Math.abs(dx)+Math.abs(dy)>4) Z.pan.moved=true;
      box.scrollLeft=Z.pan.l-dx; box.scrollTop=Z.pan.t-dy; return true }
    return !!Z.pinch;
  };
  Z.up=e=>{
    if(!Z.ptr.has(e.pointerId)) return false; const was=!!(Z.pinch||Z.pan), tap=Z.pan&&!Z.pan.moved&&e.pointerType!=="mouse";
    Z.ptr.delete(e.pointerId); box.classList.remove("drag");
    if(Z.pinch&&Z.ptr.size<2){ Z.pinch=null; if(Z.ptr.size===1&&!o.draw){ const [p]=[...Z.ptr.values()]; Z.pan={x:p[0],y:p[1],l:box.scrollLeft,t:box.scrollTop,moved:true} } return true }
    if(Z.pan&&Z.pan.moved&&o.swipe&&e.type==="pointerup"&&box.scrollWidth<=box.clientWidth+2){ const dx=e.clientX-Z.pan.x, dy=e.clientY-Z.pan.y;
      if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5){ Z.ptr.clear(); Z.pan=null; o.swipe(dx<0?1:-1); return true } }
    if(!Z.ptr.size) Z.pan=null;
    if(tap&&e.type==="pointerup"){ const now=Date.now(), xy=[e.clientX,e.clientY];
      if(now-Z.tapAt<320&&Z.tapXY&&Math.hypot(xy[0]-Z.tapXY[0],xy[1]-Z.tapXY[1])<30){ Z.tapAt=0; const [x,y]=rel(xy[0],xy[1]); dbl(x,y) } else { Z.tapAt=now; Z.tapXY=xy } }
    return was;
  };
  Z.busy=()=>Z.ptr.size>=2||!!Z.pinch;
  window.addEventListener("resize",()=>{ if(Z.w&&box.isConnected&&box.offsetParent) Z.set(Z.z) });
  return Z;
}
const LBZ=zoomer($("lbBody"),$("lbImg"),$("lbZoom"),{swipe:d=>lbGo(d)});
["pointerdown","pointermove","pointerup","pointercancel"].forEach(t=>$("lbBody").addEventListener(t,e=>{
  const ok=t==="pointerdown"?LBZ.down(e):t==="pointermove"?LBZ.move(e):LBZ.up(e);
  if(t==="pointerdown"&&ok) try{ $("lbBody").setPointerCapture(e.pointerId) }catch(_){}
}));
$("lbImg").addEventListener("load",()=>{ const im=$("lbImg"); if(im.naturalWidth) LBZ.reset(im.naturalWidth,im.naturalHeight) });
$("lb").addEventListener("keydown",e=>{ if(e.metaKey||e.ctrlKey||e.altKey||/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  if(e.key==="ArrowRight"||e.key==="ArrowLeft"){ if(lbList.length>1){ e.preventDefault(); lbGo(e.key==="ArrowRight"?1:-1) } return }
  if(e.key==="+"||e.key==="="){ e.preventDefault(); LBZ.step(1.25) } else if(e.key==="-"||e.key==="_"){ e.preventDefault(); LBZ.step(1/1.25) } else if(e.key==="0"){ e.preventDefault(); LBZ.set(LBZ.home()); if(LBZ.long()) $("lbBody").scrollTop=0 } });
$("lb").addEventListener("close",()=>{ if(!$("lb").open){ LBZ.reset(0,0); $("lbImg").removeAttribute("src") } });
/* The viewer steps through the other pictures next to the one tapped (same attachment row): ‹ › buttons, ← → keys, swipe. */
let lbList=[], lbIdx=0;
function lbShow(url,name,el){ lbFile={url,name}; LBZ.reset(0,0); $("lbImg").src=url; $("lbImg").alt=name||"";
  const n=lbList.length; $("lbName").textContent=(n>1?(lbIdx+1)+" / "+n+" · ":"")+(name||"");
  $("lbPrev").hidden=$("lbNext").hidden=n<2; $("lbPrev").disabled=lbIdx<=0; $("lbNext").disabled=lbIdx>=n-1;
  const mb=$("lbMark"); if(mb) mb.hidden=!(el&&el.closest&&el.closest("#detail")&&$("mkDlg")&&selId&&!$("fbAttach").hidden&&$("fbForm").offsetParent!==null) }
function lbGo(d){ const i=lbIdx+d; if(i<0||i>=lbList.length) return; lbIdx=i; const x=lbList[i]; lbShow(x.dataset.lb,x.dataset.name,x) }
function openLb(url,name,el){
  const row=el&&el.closest&&el.closest(".atts"); lbList=row?[...row.querySelectorAll("[data-lb]")]:[]; const ix=lbList.indexOf(el); if(ix<0) lbList=[]; lbIdx=Math.max(0,ix);
  lbShow(url,name,el); if(!$("lb").open) $("lb").showModal() }
$("lbPrev").onclick=()=>lbGo(-1); $("lbNext").onclick=()=>lbGo(1);
document.addEventListener("click",e=>{
  const v=e.target.closest("[data-lb]"); if(v){ e.preventDefault(); openLb(v.dataset.lb,v.dataset.name,v); return }
  const d=e.target.closest("[data-dl]"); if(d){ e.preventDefault(); dlFile(d.dataset.dl,d.dataset.name) }
});
$("lbClose").onclick=()=>$("lb").close();
$("lb").addEventListener("click",e=>{ if(e.target===$("lb")) $("lb").close() });
$("lbSave").onclick=()=>{ if(lbFile) dlFile(lbFile.url,lbFile.name) };
if($("lbMark")) $("lbMark").onclick=async()=>{
  if(!lbFile) return; const f={...lbFile}; $("lb").close();
  if(!await markInto(f.url,f.name)) return;
  const latest=selId&&vFor(selId)[0], imgs=latest?(latest.files||[]).filter(x=>x.type.startsWith("image/")):[], ix=imgs.findIndex(x=>"/_blob/"+x.id===f.url);
  if(ix>=0&&!$("fbImgRow").hidden) $("fbImg").value=String(ix+1);
  $("fbForm").scrollIntoView({block:"nearest"}); $("fbText").focus();
  toast("Picture added. Write what to change, then post.");
};

/* Review desk: one content item's videos and feedback */
/* NAS (UGREEN DXP2800, share "Marketing Content"). Each item has a folder the preview job watches. */
const NAS_MAC="/Volumes/Marketing Content/", NAS_SMB="smb://TAYARLO-DXP2800.local/Marketing%20Content/";
const NAS_CHECKING="Content Video/Checking", NAS_APPROVE="Content Video/MLL Approve";
// The code decides the brand's folder (GZ… MLL, HF… Hofmann, TY… Tayarlo); the brand field only before a code exists
const brandOfCode=it=>{ const c=String((it&&it.code)||"").toUpperCase(), b=BRANDS.find(x=>c.startsWith(x.prefix)); return b?b.id:(it&&bMap[it.brand]?it.brand:"mll") };
const approveRel=it=>(bMap[brandOfCode(it)]||bMap.mll).approve||NAS_APPROVE;
const smbUrl=rel=>NAS_SMB+rel.split("/").map(encodeURIComponent).join("/");
function nasBoxHtml(it){
  const mk=isMk(), rel=mk?approveRel(it):NAS_CHECKING, isD=it.type==="design";
  const nextN=((vFor(it.id)[0]||{n:0}).n)+1, base=(it.code?it.code+" ":"")+fileSafe(it.title), vname=base+" v"+nextN, cname=base+" cover";
  const hint=mk?"When you approve, the "+(isD?"picture folder":"file")+" moves from Checking to this folder within about 15 minutes."
    :isD?"Make a folder with this name in Checking and put the pictures in it (no video). Within about 5 minutes they are added here as v"+nextN+" and sent for review. To send changes, rename the folder to the next version, or replace the pictures in it. Once approved, the folder moves to "+(it.brand==="hofmann"?"Hofmann Approve":"MLL Approve")+"."
    :"Export the finished video and its cover picture here with these names. Within about 15 minutes the video is added here and sent for review, and the picture becomes its cover. If TikTok needs its own end card, export that copy with the TikTok name, at the same time or later: it joins the same version and is what goes to TikTok. For a picture post, put the pictures in a folder with the Pictures name instead. Once approved, they move to "+(it.brand==="hofmann"?"Hofmann Approve":"MLL Approve")+".";
  const row=(label,name,ext)=>'<div class="fnrow"><span>'+label+'</span><code>'+esc(name)+'<i>'+ext+'</i></code><button class="btn sm" type="button" data-copy="'+esc(name)+'">Copy</button></div>';
  return '<div class="nas"><div><b>NAS folder</b><code>Marketing Content / '+esc(rel.split("/").join(" / "))+'</code>'+
    (mk?"":'<div class="fnames"><b>'+(isD?"Folder name":"File names")+'</b>'+
      (isD?row("Pictures",vname," / folder"):row("Video",vname,".mp4")+row("TikTok",vname+" TikTok",".mp4")+row("Cover",cname,".jpg")+row("Pictures",vname," / folder"))+'</div>')+
    '<span class="hint">'+esc(hint)+'</span></div><div class="acts"><a class="btn sm" href="'+esc(smbUrl(rel))+'" target="_blank" rel="noopener" title="Open in Finder">Finder ↗</a><button class="btn sm ghost" type="button" data-copy="'+esc(NAS_MAC+rel)+'">Copy path</button></div></div>';
}
function linkHtml(link){
  if(!link) return "";
  if(link.startsWith(NAS_MAC)){ const rel=link.slice(NAS_MAC.length); return '<div class="path"><span>NAS:</span><code>'+esc(rel)+'</code><a class="btn sm" href="'+esc(smbUrl(rel))+'" target="_blank" rel="noopener" title="Open in Finder">Finder ↗</a><button class="btn sm ghost" data-copy="'+esc(link)+'" type="button">Copy path</button></div>' }
  if(/^https?:\/\//i.test(link)) return '<div class="path"><a class="btn sm" href="'+esc(link)+'" target="_blank" rel="noopener">Open on NAS</a><code>'+esc(link)+'</code><button class="btn sm ghost" data-copy="'+esc(link)+'" type="button">Copy</button></div>';
  return '<div class="path"><span>NAS:</span><code>'+esc(link)+'</code><button class="btn sm ghost" data-copy="'+esc(link)+'" type="button">Copy path</button></div>';
}
let qOpen=null;
function goReview(id){ selId=id||null; const gi=id&&items.get(id); if(gi) qOpen=groupOf(gi.status); $("desk").classList.toggle("phone-detail",!!id&&narrow.matches); window.scrollTo(0,0); if(view!=="review") location.hash="review"; else render(); }
const QGROUPS=[
  {id:"review",name:"In review",k:"var(--review)"},
  {id:"changes",name:"Needs changes",k:"var(--edit)"},
  {id:"edit",name:"Editing",k:"var(--ink-3)"},
  {id:"approved",name:"Approved",k:"var(--ready)"},
  {id:"hq",name:"MLL HQ review",k:"var(--sched)"},
  {id:"scheduled",name:"Scheduled",k:"var(--sched)"}];
const qgroups=()=>isEc()?[{id:"review",name:"To review",sts:["review"],k:"var(--review)"},{id:"changes",name:"Being fixed",sts:["changes","edit"],k:"var(--edit)"},{id:"approved",name:"Approved",sts:["approved","scheduled"],k:"var(--ready)"},{id:"hq",name:"MLL HQ review",sts:["hq"],k:"var(--sched)"}]
  :QGROUPS.map(g=>({...g,sts:[g.id]}));
const groupOf=st=>(qgroups().find(g=>g.sts.includes(st))||{id:st}).id;
function setHTML(el,h){ if(el._h!==h){ el.innerHTML=h; el._h=h } }
function pickSel(){
  if(wantSel&&items.has(wantSel)){ selId=wantSel; qOpen=groupOf(items.get(wantSel).status); wantSel=null; return }
  if(selId&&items.has(selId)) return;
  const all=sorted([...items.values()].filter(visible));
  for(const g of qgroups()){ const f=all.find(i=>g.sts.includes(i.status)); if(f){ selId=f.id; return } }
  selId=null;
}
/* Edit: scripts, storyboards, animations and adjustable projects for every video (content team) */
let edQ="";
function scrState(it){
  const d=scripts.get(it.id); if(!d) return {k:"none",t:"No script yet"};
  const g=d.gen||{}, n=Array.isArray(d.shots)?d.shots.length:0, clips=Array.isArray(d.shots)?d.shots.filter(x=>x&&x.clip).length:0;
  if(g.state==="queued"||g.state==="writing") return {k:"busy",t:"Claude is writing…"};
  if(g.state==="failed") return {k:"fail",t:"Last try failed"};
  if(!n&&!(d.lines||[]).length) return {k:"none",t:"No script yet"};
  return {k:d.status==="approved"?"ok":"draft",t:(d.status==="approved"?"Approved":"Draft")+" · "+n+" shots"+(clips?" · "+clips+" clips":"")};
}
function adjState(it){
  const d=edits.get(it.id); if(!d) return null;
  const r=d.render||{}, film=d.film&&Array.isArray(d.film.scenes)?d.film.scenes.length:0, n=Array.isArray(d.layers)?d.layers.length:0;
  const busy=r.state==="queued"||r.state==="rendering";
  const st=r.state==="queued"?"waiting for the Mac":r.state==="rendering"?"rendering…":r.state==="done"?"rendered v"+r.n:r.state==="failed"?"render failed":"";
  return {film:!!film,busy,fail:r.state==="failed",t:(film?film+" scenes":n+" layers")+(st?" · "+st:"")};
}
function boardState(it){
  const d=edits.get(it.id), s=scripts.get(it.id)||{}, fg=s.filmGen||{};
  if(fg.state==="queued"||fg.state==="writing") return {k:"busy",t:"Claude is drawing…"};
  if(!d||!d.film) return fg.state==="failed"?{k:"fail",t:"Storyboard failed"}:{k:"none",t:"No storyboard"};
  return d.board&&d.board.state==="approved"?{k:"ok",t:"Storyboard OK"}:{k:"draft",t:"Storyboard to check"};
}
function editRow(it){
  const s=scrState(it), a=adjState(it), d=edits.get(it.id), film=!!(d&&d.film), b=boardState(it), k=ST_K[it.status]||"var(--ink-3)";
  const when=it.due||it.date, hasScript=s.k!=="none"&&s.k!=="busy"||film;
  const chip=(x,pre)=>'<span class="edchip '+x.k+'">'+pre+esc(x.t)+'</span>';
  let chips=chip(s,"① ");
  if(film||hasScript) chips+='<span class="edarr">›</span>'+chip(b,"② ");
  if(film){ const vo=(d.audio||{}).vo; if(vo&&vo.url) chips+='<span class="edchip '+(vo.align==="done"?"ok":vo.align==="failed"?"fail":"busy")+'">🎙 '+(vo.align==="done"?"VO fitted":vo.align==="failed"?"VO failed":"Fitting VO…")+'</span>'; }
  if(film) chips+='<span class="edarr">›</span>'+chip({k:a.busy?"busy":a.fail?"fail":(d.render||{}).state==="done"?"ok":"none",t:(d.render||{}).state==="done"?"v"+d.render.n+" in Review":a.busy?"Exporting…":a.fail?"Export failed":"Not exported"},"③ ");
  else if(a) chips+=chip({k:a.busy?"busy":a.fail?"fail":"ok",t:"🎛 "+a.t},"");
  // the next step gets the pink button
  const next=film?(b.k==="ok"?"video":"board"):a?"adjust":s.k==="none"||s.k==="busy"?"script":"board";
  const btn=(kind,label,attr)=>'<button class="btn sm'+(next===kind?" primary":"")+'" type="button" '+attr+'="'+esc(it.id)+'">'+label+'</button>';
  return '<div class="edrow"><div class="edmain"><b>'+(it.code?'<span class="edcode">'+esc(it.code)+'</span>':"")+esc(it.title||"Untitled")+'</b>'+
    '<span class="edmeta"><span class="pl" style="--k:'+k+'"><i></i>'+esc(ST1[it.status]||it.status)+'</span>'+(when?'<span>'+esc(when)+'</span>':"")+'</span>'+
    '<span class="edchips">'+chips+'</span></div>'+
    '<div class="edacts">'+btn("script",s.k==="none"?"Write script":"Script","data-script")+
    (film||hasScript?btn("board","Storyboard","data-board"):"")+
    (film?btn("video","Video","data-adjust"):a?btn("adjust","Adjust","data-adjust"):"")+'</div></div>';
}
function renderEdit(){
  const box=$("editView"), q=edQ.trim().toLowerCase();
  const talk=i=>{ const d=edits.get(i.id); return !!(d&&!d.film) };
  const all=[...items.values()].filter(i=>i.type!=="design"&&(i.kind==="ai"||talk(i))&&(!q||((i.code||"")+" "+(i.title||"")).toLowerCase().includes(q)));
  const busy=i=>{ const s=scrState(i), a=adjState(i); return s.k==="busy"||boardState(i).k==="busy"||!!(a&&a.busy) };
  const list=all, open=["idea","script","shoot","edit","changes"];
  const byDate=(a,b)=>String(a.due||a.date||"9999").localeCompare(String(b.due||b.date||"9999"));
  const working=list.filter(i=>open.includes(i.status)).sort((a,b)=>busy(b)-busy(a)||byDate(a,b));
  const later=list.filter(i=>!open.includes(i.status)&&(scripts.has(i.id)||edits.has(i.id))).sort((a,b)=>byDate(b,a));
  const html='<div class="edhead"><input type="search" id="edQ" placeholder="Search code or title" aria-label="Search videos" value="'+esc(edQ)+'">'+
    '<p class="edtip">🎙 <b>口播:</b> put the cut video (no subtitles yet) in the NAS folder <b>Content Video/口播</b>, with the GZ code at the start of the file name. Within about 5 minutes it shows here with subtitles to adjust.</p></div>'+
    '<div class="shsec"><h2>Working on</h2>'+(working.length?working.map(editRow).join(""):'<p class="empty">'+(q?"Nothing matches.":"Nothing in progress. AI videos (type AI video on the Plan tab) and 口播 videos from the NAS show here.")+'</p>')+'</div>'+
    (later.length?'<details class="shsec edlater"><summary><h2>In review and posted <span class="ncount">'+later.length+'</span></h2></summary>'+later.map(editRow).join("")+'</details>':"");
  const qEl=$("edQ"), had=qEl&&document.activeElement===qEl, pos=had?qEl.selectionStart:0, wasOpen=box.querySelector(".edlater")&&box.querySelector(".edlater").open;
  setHTML(box,html);
  if(wasOpen&&box.querySelector(".edlater")) box.querySelector(".edlater").open=true;
  if(had){ const e=$("edQ"); e.focus(); e.setSelectionRange(pos,pos) }
}
document.addEventListener("input",e=>{ if(e.target.id==="edQ"){ edQ=e.target.value; renderEdit() } });
function scriptBtn(){
  const bar=$("tPub")&&$("tPub").parentNode; if(!bar) return;
  let b=$("tScript");
  if(!b){ b=document.createElement("button"); b.type="button"; b.id="tScript"; b.className="jump"; b.textContent="Script →"; bar.insertBefore(b,$("tVideo")||null); b.onclick=()=>{ if(editingId) openScript(editingId) } }
  const it=editingId&&items.get(editingId);
  b.hidden=!it||it.type==="design"||!(isCr()||scripts.has(editingId));
  let a=$("tAdjust");
  if(!a){ a=document.createElement("button"); a.type="button"; a.id="tAdjust"; a.className="jump"; a.textContent="Adjust →"; bar.insertBefore(a,$("tVideo")||null); a.onclick=()=>{ if(editingId) openAdjust(editingId) } }
  a.hidden=!it||!isCr()||!edits.has(editingId);
}
async function openScript(id){
  const v=(window.GZ_CONFIG&&GZ_CONFIG.version)||"1";
  try{ if(!window.gzScript) await loadScript("script.js?v="+v) }catch(e){ toast("Couldn’t open the script. Check your connection."); return }
  gzScript.open(id,{db,assets,items,scripts,edits,openAdjust,openBoard,myId,readOnly,toast,esc,who,typeFor,patchItem:(iid,patch)=>{ const it=items.get(iid); if(it) persist(iid,{...it,...patch}) },seriesName:sid=>(SERIES.find(x=>x.id===sid)||{name:"No series"}).name,isHub:isCr()});
}
document.addEventListener("click",e=>{ const b=e.target.closest("[data-script]"); if(b){ e.preventDefault(); openScript(b.dataset.script) } });
let adjLoading=null;
function loadScript(src){ return new Promise((res,rej)=>{ const s=document.createElement("script"); s.src=src; s.onload=res; s.onerror=()=>rej(new Error("load")); document.head.appendChild(s) }) }
async function loadEditor(){
  const v=(window.GZ_CONFIG&&GZ_CONFIG.version)||"1";
  try{ adjLoading=adjLoading||(async()=>{ if(!window.GZL) await loadScript("gzlayers.js?v="+v); if(!window.GZS) await loadScript("gzscenes.js?v="+v); if(!window.gzAdjust) await loadScript("adjust.js?v="+v); if(!document.getElementById("gzsFonts")){ const l=document.createElement("link"); l.id="gzsFonts"; l.rel="stylesheet"; l.href=GZS.fontsHref(); document.head.appendChild(l) } })(); await adjLoading; return true }
  catch(e){ adjLoading=null; toast("Couldn’t open the editor. Check your connection."); return false }
}
const edCtx=()=>({db,items,edits,myId,readOnly,toast,esc,who,fbFor,attHtml,assets,typeFor,openBoard,openAdjust,getItem:id=>items.get(id),getEdit:id=>edits.get(id),getScript:id=>scripts.get(id),onClose:()=>{ if(view==="edit"&&!gzAdjust.isOpen()&&!gzAdjust.boardOpen()) render() }});
async function openAdjust(id,opts){
  if(!await loadEditor()) return;
  if($("dlg")&&$("dlg").open) $("dlg").close();
  gzAdjust.open(id,edCtx(),opts);
}
/* Storyboard: one still per animated scene, approved before the video is made */
async function openBoard(id){
  if(!await loadEditor()) return;
  if($("dlg")&&$("dlg").open) $("dlg").close();
  gzAdjust.board(id,edCtx());
}
document.addEventListener("click",e=>{ const b=e.target.closest("[data-board]"); if(b){ e.preventDefault(); openBoard(b.dataset.board) } });
document.addEventListener("click",e=>{ const b=e.target.closest("[data-adjust]"); if(b){ e.preventDefault(); openAdjust(b.dataset.adjust) } });
function verCard(v,latest,it){
  if(it&&it.type==="design"&&v.files&&v.files.length&&!v.asset){
    const imgs=v.files.filter(f=>f.type.startsWith("image/")), other=v.files.filter(f=>!f.type.startsWith("image/"));
    return '<div class="ver'+(latest?" latest":"")+'"><div class="ver-h"><b>v'+v.n+(latest?" (latest)":"")+'</b><span>'+esc(who(v.by))+', '+esc(fmtTime(v.at))+'</span></div>'+
      '<div class="atts big">'+imgs.map((f,i)=>'<figure><button type="button" class="img" data-lb="/_blob/'+f.id+'" data-name="'+esc(f.name)+'" title="View '+esc(f.name)+'"><img src="/_blob/'+f.id+'" alt="Image '+(i+1)+': '+esc(f.name)+'" loading="lazy"></button><figcaption><b>Image '+(i+1)+'</b> · '+esc(f.name)+'</figcaption></figure>').join("")+'</div>'+
      attHtml(other)+linkHtml(v.link)+(v.note?'<p>'+fbHtml(v.note)+'</p>':"")+'</div>';
  }
  const media=v.asset?(v.assetType.startsWith("image/")?'<button type="button" class="img vimg" data-lb="'+esc(v.asset)+'" data-name="v'+v.n+' preview" title="View full size"><img src="'+esc(v.asset)+'" alt="Preview for v'+v.n+'"></button>':'<video src="'+esc(v.asset)+'" controls preload="metadata" playsinline></video>'):v.gone?'<div class="vgone">Preview cleared after posting · full video on the NAS</div>':"";
  const cap=latest&&v.asset&&!v.assetType.startsWith("image/")&&assets&&!readOnly&&mode==="db"
    ?'<button type="button" class="camcap" data-cap aria-label="Capture this frame into your feedback" title="Capture this frame into your feedback"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></button>':"";
  // TikTok copy: the same video with TikTok's own end card (NAS file named "… vN TikTok.mp4"); TikTok posts this one
  const tt=v.tt?'<div class="vtt"><div class="vtt-h"><b>TikTok version</b><span>'+(v.tt.late?"Added after approval · ":"")+"Posted to TikTok instead of the video above"+'</span></div>'+
    (v.tt.asset?'<video src="'+esc(v.tt.asset)+'" controls preload="metadata" playsinline></video>':"")+linkHtml(v.tt.link)+'</div>':"";
  return '<div class="ver'+(latest?" latest":"")+'"><div class="ver-h"><b>v'+v.n+(latest?" (latest)":"")+'</b><span>'+esc(who(v.by))+', '+esc(fmtTime(v.at))+'</span></div>'+(cap?'<div class="vwrap">'+media+cap+'</div>':media)+linkHtml(v.link)+tt+(v.note?'<p>'+fbHtml(v.note)+'</p>':"")+attHtml(v.files)+'</div>';
}
const fbHtml=t=>esc(t).replace(/\b(\d{1,2}):([0-5]\d)\b/g,(m,a,b)=>'<button type="button" class="ts" data-t="'+(Number(a)*60+Number(b))+'" title="Jump to '+m+' in the video">'+m+'</button>');
let deskFor;
function renderInbox(){
  const box=$("inboxBox");
  if(isMk()||readOnly||mode!=="db"||!inbox.length){ setHTML(box,""); return }
  const keep={}; box.querySelectorAll("select[data-inb-sel]").forEach(sl=>keep[sl.dataset.inbSel]=sl.value);
  const rank={edit:0,changes:1,shoot:2,script:3,idea:4,review:5,approved:6};
  const opts=[...items.values()].filter(i=>i.status!=="posted").sort((a,b)=>(rank[a.status]??9)-(rank[b.status]??9)||a.title.localeCompare(b.title))
    .map(i=>'<option value="'+esc(i.id)+'">'+esc(i.title+" · "+stMap[i.status].name+(i.date?" · "+shortDate(i.date):""))+'</option>').join("");
  setHTML(box,'<div class="inbox"><div class="qh"><span><i style="--k:var(--blue)"></i>New in Checking</span><span>'+inbox.length+'</span></div>'+
    
    inbox.map(x=>'<div class="inb" data-id="'+esc(x.id)+'">'+(x.asset?'<video src="'+esc(x.asset)+'" controls preload="metadata" playsinline></video>':"")+
      '<div class="inb-n">'+esc(x.name)+'</div><span class="hint">'+esc(fmtTime(x.at))+'</span>'+
      '<select data-inb-sel="'+esc(x.id)+'" aria-label="Which content is '+esc(x.name)+'?"><option value="">Which content?</option>'+opts+'</select>'+
      '<div class="row"><button type="button" class="btn primary sm" data-inb="add" title="Add as the next version and send for review">Add + send</button><button type="button" class="btn ghost sm" data-inb="dismiss">Not content</button></div></div>').join("")+'</div>');
  box.querySelectorAll("select[data-inb-sel]").forEach(sl=>{ if(keep[sl.dataset.inbSel]) sl.value=keep[sl.dataset.inbSel] });
}
async function assignInbox(xid,itemId){
  const x=inbox.find(v=>v.id===xid), prev=items.get(itemId); if(!x||!prev||!db) return;
  const n=(vFor(itemId)[0]||{n:0}).n+1;
  try{
    if(versions.some(v=>v.item===itemId&&v.asset&&v.asset===x.asset)){ await db.collection("inbox").doc(xid).delete(); toast("That video is already a version of “"+prev.title+"”."); goReview(itemId); return }
    await db.collection("versions").add({item:itemId,n,link:x.path,asset:x.asset,assetType:x.assetType,note:"From Checking: "+x.name,files:[],size:x.size,mtime:x.mtime,at:Date.now(),by:myId||""});
    persist(itemId,{...prev,status:"review",...stamp("review",itemId),submittedV:n});
    await db.collection("inbox").doc(xid).delete();
    toast("Added as v"+n+" of “"+prev.title+"” and sent for review."); goReview(itemId);
  }catch(e){ writeErr(e,"this video") }
}
function renderDesk(){
  pickSel(); renderInbox();
  const all=sorted([...items.values()].filter(visible));
  /* Only the status buttons show; tap one to open its videos */
  setHTML($("queue"),qgroups().map(g=>{
    const list=all.filter(i=>g.sts.includes(i.status)), open=qOpen===g.id&&list.length>0;
    return '<div class="qg'+(open?" open":"")+'" style="--k:'+g.k+'">'+qbtn(g.id,g.name,list.length,open,"data-qg")+
      (open?'<div class="qlist">'+list.map(i=>chip(i,true,i.id===selId?" sel":"")).join("")+'</div>':"")+'</div>';
  }).join(""));
  const it=selId?items.get(selId):null;
  $("dEmpty").hidden=!!it; $("dBody").hidden=!it;
  if(deskFor!==selId){ deskFor=selId; ["vLink","vNote","vFile","fbText","fbAt","fbTo"].forEach(k=>$(k).value=""); pending.fb=[]; pending.v=[]; renderPending("fb"); renderPending("v") }
  if(!it){ $("detail").style.removeProperty("--c"); return }
  const s=sMap[it.series];
  $("detail").style.setProperty("--c",s.c);
  $("dSeries").textContent=s.name+(it.code?" · "+it.code:"");
  $("dTitle").textContent=it.title;
  $("dMeta").textContent=[TEAMS[it.team]+(it.type==="design"?" design":" video"), it.date?(it.type==="design"?"Needed ":"Posting ")+shortDate(it.date):"No date yet",
    it.type==="design"?[...it.sizes.map(sizeName),it.sizeNote].filter(Boolean).join(", "):"", it.platforms.map(p=>pMap[p].name).join(", "),
    it.kind?(it.kind==="ai"?"AI video":"Real people"):"", it.langs.map(l=>(LANGS.find(x=>x.id===l)||{}).name).join(", ")].filter(Boolean).join(" · ");
  $("dEdit").textContent=readOnly?"Details":"Edit";

  const vs=vFor(it.id), fbs=fbFor(it.id), open=fbs.filter(f=>!f.done).length, latest=vs[0];
  const can=!readOnly&&mode==="db", mk=isMk(), cr=isCr();
  let k="var(--ink-3)", head="", sub="", acts="";
  const due=it.due?"First cut due "+shortDate(it.due):"";
  const st=it.status, submit=latest&&can&&!mk?'<button class="btn primary" data-act="submit">Send v'+latest.n+' for review</button>':"";
  const by=(id,t)=>[id?who(id):"",t?fmtTime(t):""].filter(Boolean).join(" · ");
  if(["idea","script","shoot"].includes(st)){ head=stMap[st].name; sub=due||"Not cut yet"; acts=submit; }
  else if(st==="edit"){ k="var(--edit)"; head="Editing"; sub=[latest?"v"+latest.n:"",due].filter(Boolean).join(" · ")||"No cut yet"; acts=submit; }
  else if(st==="changes"){ k="var(--edit)"; head="Needs changes"; sub=[it.changesBy?who(it.changesBy):"",open?open+" to fix":"All fixed, send the new version"].filter(Boolean).join(" · "); acts=submit; }
  else if(st==="review"){ k="var(--review)"; head="In review"; sub=[latest?"v"+latest.n:"",by(it.submittedBy,it.submittedAt)].filter(Boolean).join(" · "); if(can&&!cr) acts='<button class="btn stop" data-act="changes">Ask for changes</button><button class="btn go" data-act="approve">Approve</button>'; }
  else if(st==="approved"){ k="var(--ready)"; head="Approved"; sub=by(it.approvedBy,it.approvedAt); if(can&&!cr) acts='<button class="btn" data-act="reopen">Back to editing</button>'+
    (needsHQ(it)?'<button class="btn go" data-act="tohq">Send to MLL HQ</button>':'<button class="btn go" data-act="gopub">'+(it.team==="ecomm"?"Mark live":"Schedule")+'</button>'); }
  else if(st==="hq"){ k="var(--sched)"; head="Review by MLL HQ"; sub=["Approved by the team",by(it.approvedBy,it.approvedAt)].filter(Boolean).join(" · ");
    if(can&&!cr) acts='<button class="btn" data-act="unhq">Back to review</button><button class="btn stop" data-act="hqno">HQ wants changes</button><button class="btn go" data-act="hqok">HQ approved</button>'; }
  else if(st==="done"){ k="var(--blue)"; head=it.hqAt?"Approved by MLL HQ & Completed":"Completed"; sub=it.hqAt?["MLL HQ approved",by(it.hqBy,it.hqAt)].filter(Boolean).join(" · "):["Approved",by(it.approvedBy,it.approvedAt||it.doneAt)].filter(Boolean).join(" · ");
    if(can&&!cr) acts='<button class="btn" data-act="undone">Reopen ('+esc((stMap[it.doneFrom]||stMap.review).name)+')</button>'; }
  else if(st==="scheduled"){ const due=it.postAt&&it.postAt<=Date.now(); k=due?"var(--pink)":"var(--sched)"; head=due?"Time to post":"Scheduled"; sub=[it.postAt?postWhen(it.postAt):"",it.platforms.map(p=>pMap[p].s).join(", ")].filter(Boolean).join(" · "); if(can&&!cr) acts='<button class="btn go" data-act="gopub">Open Publish</button>'; }
  else { k="var(--blue)"; head=it.team==="ecomm"?"Live":"Posted"; sub=it.postedAt?fmtTime(it.postedAt):""; if(it.postUrl) acts='<a class="btn sm" href="'+esc(it.postUrl)+'" target="_blank" rel="noopener">'+(it.team==="ecomm"?"Open listing ↗":"Open post ↗")+'</a>'; }
  setHTML($("vStatus"),'<div class="banner" style="--k:'+k+'"><div><b>'+esc(head)+'</b><span>'+esc(sub)+'</span></div>'+(acts?'<div class="acts">'+acts+'</div>':"")+'</div>');

  const isD=it.type==="design";
  setHTML($("nasBox"),nasBoxHtml(it)+(isD?"":deskCoverHtml(it))+(it.refs.length?'<div class="refs"><b>References</b>'+attHtml(it.refs)+'</div>':""));
  setHTML($("vLatest"),latest?verCard(latest,true,it):'<p class="empty">'+(isD?"No design yet.":"No video yet.")+(can?" Add the first "+(isD?"version":"cut")+" below.":" The content team hasn’t added one.")+'</p>');
  setHTML($("vOlder"),vs.length>1?'<details class="older"><summary>Earlier versions ('+(vs.length-1)+')</summary>'+vs.slice(1).map(v=>verCard(v,false,it)).join("")+'</details>':"");
  $("vVideoRows").hidden=isD; $("vAttTxt").textContent=isD?"+ Images":"+ Files";
  $("fbTimeRow").hidden=isD; $("fbImgRow").hidden=!isD;
  if(isD){ const imgs=latest?(latest.files||[]).filter(f=>f.type.startsWith("image/")):[]; const o='<option value="">Whole design</option>'+imgs.map((f,i)=>'<option value="'+(i+1)+'">Image '+(i+1)+' · '+esc(f.name)+'</option>').join(""); const sel=$("fbImg"); if(sel._o!==o){ const keep=sel.value; sel.innerHTML=o; sel._o=o; sel.value=keep } }
  const showV=can&&!mk, vOpen=vOpenFor===it.id||!latest;
  $("vOpen").hidden=!showV||vOpen; $("vForm").hidden=!showV||!vOpen;
  $("fbText").placeholder=cr?"Reply or note":"What should change?";
  $("vAdd").textContent=(cr&&["idea","script","shoot","edit","changes"].includes(it.status)?"Send v":"Add v")+((latest?latest.n:0)+1)+(cr&&["idea","script","shoot","edit","changes"].includes(it.status)?" for review":"");
  $("vAttach").hidden=$("fbAttach").hidden=!assets;
  $("fbHint").textContent=isD?"":"Empty time = whole video";

  setHTML($("fbHead"),'Feedback'+(open?'<span class="flagc">'+open+' to fix</span>':""));
  const fbVers=[...new Set(fbs.map(f=>f.version))].sort((a,b)=>b-a);
  setHTML($("fbList"),fbs.length?fbVers.map(n=>'<div class="fbv">'+(n?"Feedback on v"+n:"General feedback")+'</div>'+
    fbs.filter(f=>f.version===n).sort((a,b)=>(a.img||0)-(b.img||0)||(a.t==null?-1:a.t)-(b.t==null?-1:b.t)||a.at-b.at).map(f=>{
    const mine=f.by&&f.by===myId;
    const tc=f.img?'<button type="button" class="tcb" data-img="'+f.img+'" data-v="'+f.version+'" title="Open image '+f.img+'">Image '+f.img+'</button>':f.t!=null?'<button type="button" class="tcb ts" data-t="'+f.t+'" title="Play from '+fmtSec(f.t)+'">'+fmtSec(f.t)+(f.t2!=null&&f.t2>f.t?'–'+fmtSec(f.t2):"")+'</button>':'<span class="tcg">'+(isD?"Whole design":"Whole video")+'</span>';
    return '<div class="fb'+(f.done?" done":"")+'" data-id="'+esc(f.id)+'"><div class="fb-top">'+tc+'</div>'+(f.text?'<p>'+fbHtml(f.text)+'</p>':"")+attHtml(f.files)+'<div class="rmeta"><span>'+esc(who(f.by))+', '+esc(fmtTime(f.at))+(f.done?", fixed":"")+'</span>'+
      (can?'<button type="button" data-fb="done">'+(f.done?"Reopen":"Mark fixed")+'</button>':"")+((mine||amOwner)&&can?'<button type="button" class="del" data-fb="del">Delete</button>':"")+'</div></div>';
  }).join("")).join(""):'<p class="empty">No feedback yet.</p>');
  $("fbForm").hidden=!can;
  $("fbAdd").textContent="Post";
}
const fmtSec=s=>{s=Math.max(0,Math.floor(s));return Math.floor(s/60)+":"+pad(s%60)};
function seek(t,from){
  const card=from&&from.closest(".ver");
  const v=(card&&card.querySelector("video"))||$("vLatest").querySelector("video");
  if(!v){ toast("There’s no preview video here. Open the NAS file to check that time."); return }
  v.currentTime=t; v.play().catch(()=>{}); v.scrollIntoView({block:"nearest"});
}
async function addVersion(){
  if(!db||!selId) return;
  const id=selId;
  const link=$("vLink").value.trim(), file=$("vFile").files[0], note=$("vNote").value.trim();
  const isD=(items.get(id)||{}).type==="design";
  if(isD&&!pending.v.length&&!link){ toast("Add the design images for this version."); return }
  if(!isD&&!link&&!file){toast("Paste the NAS link or path, or choose a preview file.");$("vLink").focus();return}
  const btn=$("vAdd"); let asset="", assetType="";
  if(file){
    const cap=(file.type||"").startsWith("image/")?50:20;
    if(file.size>cap*1024*1024){toast("That file is "+(file.size/1048576).toFixed(0)+" MB. Export a smaller preview under "+cap+" MB, or just add the NAS link.");return}
    if(!assets){toast("You can’t upload files here. Add the NAS link instead.");return}
    btn.disabled=true; btn.textContent="Uploading…";
    try{ const r=await assets.upload(file,{type:file.type||"video/mp4"}); asset=r.url; assetType=r.contentType||file.type||"" }
    catch(e){
      const c=e&&e.code;
      toast(c==="too_large"?"That file is too big. Keep previews under 20 MB.":c==="unsupported_type"?"That file type can’t be previewed. Try an MP4.":c==="quota_or_state"?"Preview storage is full. Delete old previews or add the NAS link only.":c==="not_granted"?"You don’t have permission to upload. Add the NAS link instead.":"Upload failed. Try again, or add the NAS link only.");
      btn.disabled=false; renderDesk(); return;
    }
  }
  let files=[];
  if(pending.v.length){
    if(!assets){ toast("You can’t upload files here. Remove the attachments or ask the plan owner for edit access."); return }
    btn.disabled=true; btn.textContent="Uploading files…";
    try{ files=await uploadPending("v") }catch(e){ uploadErr(e); btn.disabled=false; renderDesk(); return }
  }
  const n=(vFor(id)[0]||{n:0}).n+1;
  btn.disabled=true; btn.textContent="Saving…";
  try{
    await db.collection("versions").add({item:id,n,link,asset,assetType,note,files,at:Date.now(),by:myId||""});
    $("vLink").value=""; $("vNote").value=""; $("vFile").value=""; pending.v=[]; renderPending("v");
    vOpenFor=null;
    // A new version from the content team goes straight to review (like files dropped in NAS Checking),
    // so Marketing or E-commerce can approve it without a second step.
    const it=items.get(id);
    if(it&&isCr()&&["idea","script","shoot","edit","changes"].includes(it.status)){
      persist(id,{...it,status:"review",submittedBy:myId||"",submittedAt:Date.now(),submittedV:n});
      toast("v"+n+" added and sent to "+TEAMS[it.team]+" for review.");
    }else{ toast("v"+n+" added."); if(it&&["idea","script","shoot"].includes(it.status)) setStatusFor(id,"edit") }
  }catch(e){ writeErr(e,"this version") }
  btn.disabled=false; renderDesk();
}
async function addFeedback(){
  if(!db||!selId) return;
  const id=selId, text=$("fbText").value.trim();
  const isD=(items.get(id)||{}).type==="design";
  const img=isD?(Number($("fbImg").value)||null):null;
  const t=isD?null:parseTime($("fbAt").value), t2=isD?null:parseTime($("fbTo").value);
  if(Number.isNaN(t)){ toast("Write the time as minutes:seconds, e.g. 0:05."); $("fbAt").focus(); return }
  if(Number.isNaN(t2)){ toast("Write the end time as minutes:seconds, e.g. 0:08, or leave it empty."); $("fbTo").focus(); return }
  if(t==null&&t2!=null){ toast("Add the start time too, or clear the end time."); $("fbAt").focus(); return }
  if(t2!=null&&t2<=t){ toast("The end time must be after the start time."); $("fbTo").focus(); return }
  if(!text&&!pending.fb.length){ toast("Write what needs to change."); $("fbText").focus(); return }
  const latest=vFor(id)[0], btn=$("fbAdd");
  btn.disabled=true;
  let files=[];
  if(pending.fb.length){
    if(!assets){ toast("You can’t upload files here. Remove the attachments and describe the change in words."); btn.disabled=false; return }
    btn.textContent="Uploading…";
    try{ files=await uploadPending("fb") }catch(e){ uploadErr(e); btn.disabled=false; renderDesk(); return }
  }
  try{
    await db.collection("feedback").add({item:id,text,version:latest?latest.n:0,t,t2,img,files,at:Date.now(),by:myId||"",done:false});
    $("fbText").value=""; $("fbAt").value=""; $("fbTo").value=""; pending.fb=[]; renderPending("fb");
    toast("Feedback posted.");
  }catch(e){ writeErr(e,"feedback") }
  btn.disabled=false; renderDesk();
}

/* Cover photo: one picture per video, set from the Publish tab (or the review desk). */
let coverPending=null, coverBusy=false;
const COVER_TYPES=/^image\/(jpeg|png|webp)$/;
function renderCover(){
  const box=$("coverBox"); if(!box) return;
  const it=editingId?items.get(editingId):null, cv=it&&it.cover, can=!readOnly&&!!assets&&mode==="db";
  const pick=(txt,cls)=>'<label class="'+cls+'">'+txt+'<input type="file" id="coverAtt" accept="image/jpeg,image/png,image/webp" aria-label="Upload a cover photo"></label>';
  let html;
  if(coverPending){
    const u=coverPending._u||(coverPending._u=URL.createObjectURL(coverPending));
    html='<div class="cover-img" title="'+esc(coverPending.name)+'"><img src="'+u+'" alt="Cover photo"></div><div class="cover-side"><p class="hint">'+esc(coverPending.name)+' · uploads when you save</p><div class="cover-acts">'+pick("Change","btn sm")+'<button class="btn sm ghost" type="button" data-cover="clear">Remove</button></div></div>';
  }else if(cv){
    html='<button type="button" class="cover-img" data-lb="/_blob/'+cv.id+'" data-name="'+esc(cv.name)+'" title="View the cover"><img src="/_blob/'+cv.id+'" alt="Cover photo"></button><div class="cover-side"><p class="hint">'+esc(cv.name)+(cv.from==="nas"?" · from Checking":"")+'</p><p class="hint">Auto-posting puts it on Instagram and Facebook.</p>'+(can?'<div class="cover-acts">'+pick("Change","btn sm")+'<button class="btn sm ghost" type="button" data-cover="remove">Remove</button></div>':"")+'</div>';
  }else if(can){
    html=pick('<b>+</b>Upload cover<span class="hint" style="font-weight:400">or drop a picture here</span>',"cover-drop")+'<p class="hint cover-side">JPG or PNG, tall 9:16 for Reels and TikTok.<br>Or put it in Checking on the NAS with the GZ code in its name, e.g. '+esc(((it&&it.code)||"GZ012")+" cover.jpg")+'.</p>';
  }else html='<p class="hint">No cover photo yet.</p>';
  box.innerHTML=html; box.classList.toggle("cover-busy",coverBusy);
}
async function setCover(file){
  if(!file) return;
  if(!COVER_TYPES.test(file.type)){ toast("Use a JPG, PNG or WebP picture for the cover."); return }
  if(file.size>20*1024*1024){ toast("That picture is over 20 MB. Use a smaller one."); return }
  if(!assets||readOnly){ toast("You can’t upload files here."); return }
  if(!editingId||!items.get(editingId)){ coverPending=file; renderCover(); return }   // new item: uploads on Save
  const id=editingId; coverBusy=true; renderCover(); toast("Uploading the cover…");
  try{
    const r=await assets.upload(file,{type:typeFor(file)}), prev=items.get(id); if(!prev) return;
    const old=prev.cover;
    await persist(id,{...prev,cover:{id:r.id,name:file.name,type:r.contentType||typeFor(file)}});
    if(old&&old.id!==r.id) assets.delete("/_blob/"+old.id).catch(()=>{});
    toast("Cover saved.");
  }catch(e){ uploadErr(e) }
  finally{ coverBusy=false; renderCover(); if(selId===id) renderDesk() }
}
if($("coverBox")){
  const box=$("coverBox");
  box.addEventListener("change",e=>{ if(e.target.id==="coverAtt"){ const f=e.target.files&&e.target.files[0]; e.target.value=""; setCover(f) } });
  box.addEventListener("click",async e=>{
    const b=e.target.closest("[data-cover]"); if(!b) return;
    if(b.dataset.cover==="clear"){ coverPending=null; renderCover(); return }
    const id=editingId, prev=id&&items.get(id); if(!prev||!prev.cover) return;
    if(!b.dataset.armed){ b.dataset.armed="1"; b.textContent="Tap again to remove"; return }
    const old=prev.cover; await persist(id,{...prev,cover:null}); if(assets) assets.delete("/_blob/"+old.id).catch(()=>{});
    toast("Cover removed."); renderCover(); if(selId===id) renderDesk();
  });
  box.addEventListener("dragover",e=>{ if(!e.dataTransfer||![...e.dataTransfer.types].includes("Files")) return; e.preventDefault(); e.stopPropagation(); const d=box.querySelector(".cover-drop,.cover-img"); if(d) d.classList.add(d.classList.contains("cover-drop")?"over":"drop-on") });
  box.addEventListener("dragleave",()=>box.querySelectorAll(".over,.drop-on").forEach(x=>x.classList.remove("over","drop-on")));
  box.addEventListener("drop",e=>{ const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0]; if(!f) return; e.preventDefault(); e.stopPropagation(); box.querySelectorAll(".over,.drop-on").forEach(x=>x.classList.remove("over","drop-on")); if(!readOnly) setCover(f) });
}
const deskCoverHtml=it=>{
  if(it.type==="design"||!$("coverBox")) return "";
  const cv=it.cover, can=!readOnly&&mode==="db";
  return '<div class="deskcover">'+(cv?'<button type="button" class="cover-img" data-lb="/_blob/'+cv.id+'" data-name="'+esc(cv.name)+'" title="View the cover"><img src="/_blob/'+cv.id+'" alt="Cover photo"></button>':"")+
    '<div><b>Cover photo</b><span>'+(cv?esc(cv.name):"Not added yet")+'</span>'+(can?'<div style="margin-top:6px"><button type="button" class="btn sm" data-cover-edit="'+esc(it.id)+'">'+(cv?"Change":"Add cover")+'</button></div>':"")+'</div></div>';
};

/* Publish tab */
// The version to post is pictures (a NAS picture folder or images added here), not a video: posted by hand.
function picPost(it){ const vs=vFor(it.id), v=vs.find(x=>it.submittedV&&x.n===it.submittedV)||vs[0];
  return !!v&&!v.asset&&v.files.some(f=>f.type.startsWith("image/"))&&v.files.every(f=>f.type.startsWith("image/")||f.type==="application/pdf") }
function renderPublish(){
  const box=$("pubInfo");
  if(!editingId){ setHTML(box,'<p class="hint" style="margin-top:12px">Save the item first.</p>'); return }
  const it=items.get(editingId); if(!it) return;
  const latest=vFor(it.id)[0], now=Date.now(), plats=it.platforms.map(p=>pMap[p].s).join(", ");
  const canP=!readOnly&&mode==="db"&&isMk();
  // When it actually went out: picked here so a post can be marked late (back-dated). Never in the future.
  const whenIn=(ms,btn)=>{ const d=new Date(ms); return '<span class="pubpd"><input type="date" id="pubPDate" value="'+ymd(d)+'" max="'+ymd(new Date())+'" aria-label="Date it went out"><input type="time" id="pubPTime" value="'+pad(d.getHours())+":"+pad(d.getMinutes())+'" aria-label="Time it went out"></span>'+(btn||"") };
  const wentOut=it.status==="scheduled"&&it.postAt>0&&it.postAt<=now?it.postAt:now;
  const banner=(k,b,t,extra)=>'<div class="banner" style="--k:'+k+';margin-top:14px"><div><b>'+esc(b)+'</b>'+(t?'<span>'+esc(t)+'</span>':"")+'</div>'+(extra?'<div class="acts">'+extra+'</div>':"")+'</div>';
  $("capWrap").hidden=it.team==="ecomm";
  if(it.status==="approved"&&needsHQ(it)){   // an MLL product design: next is MLL HQ, not posting
    setHTML(box,banner("var(--ready)","Approved",["Next: MLL HQ review",it.approvedAt?fmtTime(it.approvedAt):""].filter(Boolean).join(" · "),
      canP?'<button class="btn sm go" type="button" data-pub="tohq">Send to MLL HQ</button>':"")); return }
  if(it.status==="hq"){   // a product design waiting for MLL HQ
    setHTML(box,banner("var(--sched)","Review by MLL HQ",["Approved by the team",it.approvedAt?fmtTime(it.approvedAt):""].filter(Boolean).join(" · "),
      canP?'<button class="btn sm stop" type="button" data-pub="hqno">HQ wants changes</button><button class="btn sm go" type="button" data-pub="hqok">HQ approved</button>':"")); return }
  if(it.status==="done"){   // a finished design: nothing to post; it can be reopened
    setHTML(box,banner("var(--blue)",it.hqAt?"Approved by MLL HQ & Completed":"Completed",it.hqAt?"MLL HQ approved · "+fmtTime(it.hqAt):["Approved",it.approvedAt||it.doneAt?fmtTime(it.approvedAt||it.doneAt):""].filter(Boolean).join(" · "),
      canP?'<button class="btn sm" type="button" data-pub="undone">Reopen ('+esc((stMap[it.doneFrom]||stMap.review).name)+')</button>':"")); return }
  if(it.team==="ecomm"){
    if(it.status==="posted"){ setHTML(box,banner("var(--blue)","Live",it.postedAt?fmtTime(it.postedAt):"",it.postUrl?'<a class="btn sm" href="'+esc(it.postUrl)+'" target="_blank" rel="noopener">Open listing ↗</a>':"")+
      (canP?'<div class="pubdone pubredate"><span class="hint">Went live</span>'+whenIn(it.postedAt||now,'<button class="btn ghost sm" type="button" data-pub="redate">Change</button>')+'</div>':"")); return }
    if(!["approved","scheduled"].includes(it.status)){ setHTML(box,banner("var(--ink-3)","Not approved yet","")); return }
    setHTML(box,banner("var(--ready)","Approved",plats)+(!readOnly&&mode==="db"&&isMk()
      ?'<div class="pubdone"><input type="url" id="pubLink" placeholder="Listing link (optional)" aria-label="Link to the live listing">'+whenIn(wentOut)+'<button class="btn go sm" type="button" data-pub="posted">Mark live</button></div>'
      :'<p class="waitnote pubnote">E-commerce marks it live.</p>'));
    return;
  }
  if(it.status==="posted"){ setHTML(box,banner("var(--blue)","Posted",it.postedAt?fmtTime(it.postedAt):"",it.postUrl?'<a class="btn sm" href="'+esc(it.postUrl)+'" target="_blank" rel="noopener">Open post ↗</a>':"")+
    (canP?'<div class="pubdone pubredate"><span class="hint">Went out</span>'+whenIn(it.postedAt||now,'<button class="btn ghost sm" type="button" data-pub="redate">Change</button>')+'</div>':"")+statsHtml(it.id)); return }
  if(!["approved","scheduled"].includes(it.status)){ setHTML(box,banner("var(--ink-3)","Not approved yet","You can pick a time once it’s approved.")); return }
  const can=!readOnly&&mode==="db"&&isMk(), sch=it.status==="scheduled"&&it.postAt>0, due=sch&&it.postAt<=now;
  const ig=it.platforms.some(p=>["ig","fb"].includes(pMap[p].g)), tt=it.platforms.some(p=>TT_P.includes(p));
  const d0=sch?new Date(it.postAt):null, today=ymd(new Date());
  const dv=sch?ymd(d0):(it.date&&it.date>=today?it.date:today), tv=sch?pad(d0.getHours())+":"+pad(d0.getMinutes()):"20:00";
  let html=sch?banner(due?"var(--pink)":"var(--sched)",due?"Time to post":"Scheduled",[postWhen(it.postAt),plats].filter(Boolean).join(" · ")):banner("var(--ready)","Ready to post",plats||(can?"Pick where it goes below":"Pick platforms in Plan"));
  if(can){
    const chk=p=>'<label title="'+esc(p.name)+'"><input type="checkbox" data-plat="'+p.id+'"'+(it.platforms.includes(p.id)?" checked":"")+' aria-label="'+esc(p.name)+'"><span>'+esc(p.s)+'</span></label>';
    const other=PLATFORMS.filter(p=>!p.g&&!SHOP_P.includes(p.id)&&it.platforms.includes(p.id));   // old "TikTok" or Shop, only if already ticked
    html+='<div class="pubplat" role="group" aria-label="Post to">'+PLAT_G.map(g=>'<div class="pg"><span class="pg-l">'+esc(g.name)+'</span><div class="toggles">'+PLATFORMS.filter(p=>p.g===g.id).map(chk).join("")+'</div></div>').join("")+
      (other.length?'<div class="pg"><span class="pg-l">Other</span><div class="toggles">'+other.map(chk).join("")+'</div></div>':"")+'</div>';
    html+='<div class="pubwhen"><input type="date" id="pubDate" value="'+dv+'" aria-label="Post date"><input type="time" id="pubTime" value="'+tv+'" step="300" aria-label="Post time">'+
      '<button class="btn primary sm" type="button" data-pub="schedule">'+(sch?"Update time":"Schedule")+'</button>'+(sch?'<button class="btn ghost sm" type="button" data-pub="unschedule">Unschedule</button>':"")+'</div>'+
      '<div class="pubdone"><input type="url" id="pubLink" placeholder="Post link (optional)" aria-label="Link to the live post">'+whenIn(wentOut)+'<button class="btn go sm" type="button" data-pub="posted">Mark posted</button></div>';
  }else html+='<p class="waitnote pubnote">'+(sch?"Marketing posts it at this time.":"Marketing picks the time.")+'</p>';
  const autoOn=!!(metaState&&metaState.connected), job=jobs[it.id]||{}, pics=picPost(it);
  if(it.platforms.length) html+='<div class="aplrow">'+it.platforms.map(p=>{
    const nm=pMap[p].s;
    // A brand whose accounts aren't connected yet (Hofmann): every platform is posted by hand
    if(it.brand!=="mll"&&p!=="story") return '<span class="apl man" title="'+esc((bMap[it.brand]||{}).name+"’s accounts aren’t connected yet: post it yourself")+'">'+esc(nm)+' · You</span>';
    if(TT_P.includes(p)&&ttOn(p)&&!pics){
      const t=job[p]||{}, s=t.state, err=t.error==="nofile"?"Final video not found on the NAS.":(t.error||"");
      const lab=s==="posted"?"Posted ✓":s==="inbox"?"In drafts ✓":s==="sent"?"Sending…":s==="failed"?"Failed":"Drafts";
      const tip=s==="failed"||err?err:s==="inbox"?"In the account's TikTok drafts: open the TikTok notification, paste the caption and post":s==="sent"?"Sent, TikTok is processing it":"Goes to this account's TikTok drafts at the time; you add the caption and post it in TikTok";
      return '<span class="apl '+(s==="inbox"?"uploaded":s||"auto")+'" title="'+esc(tip)+'">'+esc(nm)+' · '+lab+'</span>';
    }
    // IG Story: Instagram's API can't add a link sticker, so the post is reshared to the Story by hand.
    if(p==="story") return '<span class="apl '+(it.storyAt?"posted":"man")+'" title="'+(it.storyAt?"Reshared to the Story":"After the post goes out, reshare it to the Story and add the link sticker")+'">'+esc(nm)+' · '+(it.storyAt?"Shared ✓":"Reshare")+'</span>';
    // Pictures ticked for IG Carousel go up by themselves; anywhere else pictures are posted by hand.
    // FB Story goes up by itself for videos and pictures alike.
    const car=autoOn&&(p==="carousel"&&pics||p==="fbstory");
    if(!car&&(!autoOn||!AUTO_P.includes(p)||pics)) return '<span class="apl man" title="'+(pics?"Pictures go up by themselves only as an IG Carousel or FB Story; post this one yourself":p==="carousel"?"IG Carousel posts pictures; this one is a video":"Post this one yourself")+'">'+esc(nm)+' · You</span>';
    const j=(p==="reel"?job.ig:p==="carousel"?job.carousel:p==="fbstory"?job.fbstory:job.fb)||{}, st=j.state;
    const lab=st==="posted"?"Posted ✓":st==="uploaded"||st==="scheduled"?"Ready ✓":st==="failed"?"Failed":"Auto";
    return '<span class="apl '+(st||"auto")+'" title="'+esc(st==="failed"?(j.error||""):st==="uploaded"||st==="scheduled"?"Uploaded, goes out at the time":p==="fbstory"?"Uploads 3 hours before; videos of 3 to 60 seconds, or up to 10 pictures":"Uploads up to a day before")+'">'+esc(nm)+' · '+lab+'</span>';
  }).join("")+'</div>'+(autoOn&&job.error==="nofile"?'<p class="waitnote pubnote">Final video not found on the NAS.</p>':"");
  if(tt&&["approved","scheduled"].includes(it.status)){
    const cv=it.cover;
    if(cv) ttCoverPrep(it);            // fetched ahead, so the phone's share sheet can open on the tap itself
    html+='<div class="tthelp"><div><b>For TikTok</b><span class="hint">The video lands in each account’s TikTok drafts at the time. Open it there, check the caption, set the cover and post.</span></div>'+
      '<div class="tthelp-b"><button class="btn sm" type="button" data-ttcap>Copy caption</button>'+(cv?'<button class="btn sm" type="button" data-ttcover>Save cover to phone</button>':'<span class="hint">No cover photo yet</span>')+'</div></div>';
  }
  if(it.platforms.includes("story")){
    const perm=job.ig&&job.ig.permalink||job.carousel&&job.carousel.permalink||it.postUrl||"";
    const feed=it.platforms.some(p=>p==="reel"||p==="carousel");
    html+='<div class="tthelp sthelp"><div><b>For IG Story</b><span class="hint">'+(it.storyAt
        ?"Reshared "+esc(fmtTime(it.storyAt))+"."
        :feed?"After the post goes out, open it on your phone: ✈︎ Share → Add to story → Sticker → Link → paste the link → Your story."
        :"Tick IG Reels or IG Carousel (Post) so there’s a post to reshare.")+'</span></div>'+
      stProductHtml(it,can)+
      '<div class="pubdone sthelp-l"><input type="url" id="storyLink" value="'+esc(it.storyLink||"")+'" placeholder="CTA link (or pick the product above)" aria-label="Link for the Story’s link sticker"'+(can?"":" disabled")+'></div>'+
      '<div class="tthelp-b"><button class="btn sm" type="button" data-stcopy>Copy link</button>'+
      (perm?'<a class="btn sm" href="'+esc(perm)+'" target="_blank" rel="noopener">Open post ↗</a>':'<span class="hint">The post’s link shows here once it’s out</span>')+
      (can&&feed?(it.storyAt?'<button class="btn ghost sm" type="button" data-stdone="0">Not shared yet</button>':'<button class="btn go sm" type="button" data-stdone="1">Story shared ✓</button>'):"")+'</div></div>';
  }
  if(it.platforms.includes("story")&&can) stAutofill(it);
  html+='<div class="pubacts">'+(latest&&latest.link?'<button class="btn sm" type="button" data-copy="'+esc(latest.link)+'">Copy v'+latest.n+' path</button>':"")+
    (ig||!tt?'<a class="btn sm" href="https://business.facebook.com/" target="_blank" rel="noopener">Meta ↗</a>':"")+(tt?'<a class="btn sm" href="https://www.tiktok.com/tiktokstudio" target="_blank" rel="noopener">TikTok ↗</a>':"")+'</div>';
  setHTML(box,html);
}
$("pubInfo").addEventListener("click",e=>{
  const b=e.target.closest("[data-pub]"); if(!b||!editingId) return;
  if(readOnly||!isMk()){ toast("Marketing schedules and posts."); return }
  const id=editingId, prev=items.get(id); if(!prev) return;
  const base=formData(prev,id), act=b.dataset.pub;
  if(act==="schedule"){
    const d=$("pubDate").value, t=$("pubTime").value; if(!d||!t){ toast("Pick a date and time."); return }
    const at=new Date(d+"T"+t+":00").getTime(); if(!(at>Date.now()-60000)){ toast("That time has already passed."); return }
    if(!base.platforms.length){ toast("Pick at least one platform in Plan first."); setTab("plan"); return }
    const next={...base,status:"scheduled",postAt:at,date:ymd(new Date(at)),remindedAt:0,scheduledBy:myId||"",scheduledAt:Date.now()};
    $("fStatus").value="scheduled"; $("fDate").value=next.date;
    persist(id,next); toast((prev.status==="scheduled"?"Moved to ":"Scheduled for ")+postWhen(at)+".");
  }else if(act==="unschedule"){
    $("fStatus").value="approved"; persist(id,{...base,status:"approved",postAt:0,remindedAt:0}); toast("Unscheduled.");
  }else if(act==="undone"){
    reopenDone(id); renderPublish();
  }else if(act==="tohq"){
    sendToHQ(id); renderPublish();
  }else if(act==="hqok"){
    hqDecide(id,true); renderPublish();
  }else if(act==="hqno"){
    if(!fbFor(id).filter(f=>!f.done).length){ toast("Write what MLL HQ wants changed in Review > Feedback first."); return }
    hqDecide(id,false); renderPublish();
  }else if(act==="posted"||act==="redate"){
    // The date and time it went out (back-dating allowed, the future not); empty boxes = now
    const pd=($("pubPDate")||{}).value||"", pt=($("pubPTime")||{}).value||"";
    const at=pd?new Date(pd+"T"+(pt||"12:00")+":00").getTime():Date.now();
    if(!(at>0)){ toast("Pick a date."); return }
    if(at>Date.now()+60000){ toast("That time is still to come. Schedule it instead."); return }
    if(act==="redate"){ persist(id,{...base,postedAt:at,date:ymd(new Date(at))}); toast((base.team==="ecomm"?"Went live ":"Went out ")+postWhen(at)+"."); return }
    const url=($("pubLink").value||"").trim(); if(url&&!/^https?:\/\/\S+$/i.test(url)){ toast("The link should start with https://"); return }
    $("fStatus").value="posted"; $("fDate").value=ymd(new Date(at));
    persist(id,{...base,status:"posted",...stamp("posted",id),postedAt:at,date:ymd(new Date(at)),postUrl:url||base.postUrl||""}); catMove("hop");
    toast((base.team==="ecomm"?"Marked live, ":"Marked as posted, ")+postWhen(at)+".");
  }
});
/* TikTok helpers: the caption to paste and the cover to pick from the phone's photos */
let ttCover={id:"",file:null};
async function ttCoverPrep(it){
  const cv=it.cover; if(!cv||ttCover.id===cv.id) return;
  ttCover={id:cv.id,file:null};
  try{ const r=await fetch("/_blob/"+cv.id); if(!r.ok) return; const b=await r.blob();
    let fn=String(cv.name||((it.code||"GZ")+" cover")); if(!/\.[a-z0-9]{2,5}$/i.test(fn)) fn+="."+(EXT_BY_TYPE[b.type]||"jpg");
    if(ttCover.id===cv.id) ttCover.file=new File([b],fn,{type:b.type||cv.type||"image/jpeg"}) }catch(e){}
}
$("pubInfo").addEventListener("click",async e=>{
  if(e.target.closest("[data-ttcap]")){ const it=editingId&&items.get(editingId); const c=($("fCaption").value||(it&&it.caption)||"").trim(); if(!c){ toast("No caption yet."); return } copyText(c); return }
  if(!e.target.closest("[data-ttcover]")) return;
  const it=editingId&&items.get(editingId), cv=it&&it.cover; if(!cv) return;
  const f=ttCover.id===cv.id?ttCover.file:null;
  // On a phone the share sheet offers "Save Image", which puts it in Photos where TikTok's cover picker looks.
  if(f&&navigator.canShare&&navigator.canShare({files:[f]})){
    try{ await navigator.share({files:[f]}); return }catch(err){ if(err&&err.name==="AbortError") return }
  }
  dlFile("/_blob/"+cv.id,f?f.name:(cv.name||"cover"));
});
/* IG Story CTA from the related product: gearizo.com (Shopify catalog, read by the server) or its Shopee page.
   Shopee has no public catalog, so each product's Shopee link is pasted once and kept for the whole team. */
let shop={list:null,loading:false,error:""};
const SHOP_FROM=[{id:"web",s:"gearizo.com"},{id:"shopee",s:"Shopee"}];
async function loadShop(force){
  if(!window.gzShop||mode!=="db"||shop.loading||(shop.list&&!force)) return;
  shop.loading=true;
  try{ const r=await window.gzShop.products(); shop.list=r.products||[]; shop.error=r.error||"" }catch(e){ shop.error=e.message; shop.list=shop.list||[] }
  shop.loading=false; if($("dlg").open&&editingId) renderPublish();
}
const shopBy=h=>(shop.list||[]).find(p=>p.handle===h);
const STOP=new Set(["michelin","gearizo","the","and","for","with","of","a","car","set","new","video","reel","post","ep","part"]);
const toks=t=>String(t||"").toLowerCase().replace(/&/g," ").split(/[^a-z0-9]+/).filter(w=>w.length>1&&!STOP.has(w));
// The catalog product that best matches the item's product or title; none if nothing clearly fits.
function shopMatch(it){
  const words=new Set([...toks(it.product),...toks(it.title)]); if(!words.size) return null;
  let best=null, top=0, tie=false;
  for(const p of shop.list||[]){
    let sc=0; new Set(toks(p.title)).forEach(w=>{ if(words.has(w)) sc+=/\d/.test(w)?3:w.length>3?2:1 });
    if(sc>top){ top=sc; best=p; tie=false } else if(sc===top&&sc>0) tie=true;
  }
  return top>=3&&!tie?best:null;
}
function shopUrl(p,from,it){
  if(!p) return "";
  if(from==="shopee") return p.shopee||"";
  return p.url+"?utm_source=instagram&utm_medium=story&utm_campaign="+encodeURIComponent((it.code||"story").toLowerCase());
}
function lastFrom(){ try{ const v=localStorage.getItem("gz.storyFrom"); return v==="shopee"?"shopee":"web" }catch(e){ return "web" } }
// A Story with no CTA yet gets the matched product's link once; after that only what someone picks changes it.
const stTried=new Set();
function stAutofill(it){
  if(!shop.list){ loadShop(); return }
  if(it.storyLink||it.storyProduct||it.storyFrom||stTried.has(it.id)) return;
  stTried.add(it.id);
  const p=shopMatch(it); if(!p) return;
  const from=lastFrom();
  setTimeout(()=>{ const cur=items.get(it.id); if(!cur||cur.storyLink||cur.storyProduct) return;
    persist(it.id,{...cur,storyProduct:p.handle,storyFrom:from,storyLink:shopUrl(p,from,cur)}); renderPublish() },0);
}
function stProductHtml(it,can){
  if(!window.gzShop||mode!=="db") return "";
  if(!shop.list) return '<div class="sthelp-l stprod"><span class="hint">'+(shop.loading?"Loading gearizo.com products…":"")+'</span></div>';
  const p=shopBy(it.storyProduct), from=it.storyFrom;
  let h='<div class="sthelp-l stprod"><select id="storyProd" aria-label="Related product"'+(can?"":" disabled")+'><option value="">'+(shop.list.length?"Related product…":"No products found on gearizo.com")+'</option>'+
    shop.list.map(x=>'<option value="'+esc(x.handle)+'"'+(x.handle===it.storyProduct?" selected":"")+'>'+esc(x.title)+'</option>').join("")+'</select>'+
    '<div class="toggles stfrom" role="group" aria-label="Link to">'+SHOP_FROM.map(f=>'<button type="button" class="btn sm'+(from===f.id?" on":"")+'" data-stfrom="'+f.id+'" aria-pressed="'+(from===f.id)+'"'+(can&&p?"":" disabled")+'>'+f.s+'</button>').join("")+'</div></div>';
  if(p&&from==="shopee"&&!p.shopee&&can)
    h+='<div class="pubdone sthelp-l"><input type="url" id="shopeeLink" placeholder="Paste this product’s Shopee link once, it’s kept for next time" aria-label="Shopee link for '+esc(p.title)+'"><button class="btn sm" type="button" data-stshopee>Save</button></div>';
  if(shop.error) h+='<p class="hint sthelp-l">gearizo.com: '+esc(shop.error)+'</p>';
  return h;
}
function stSet(patch){
  const prev=editingId&&items.get(editingId); if(!prev) return;
  persist(editingId,{...prev,...patch}); renderPublish();
}
$("pubInfo").addEventListener("change",e=>{
  const s=e.target.closest("#storyProd"); if(!s||!editingId) return;
  if(readOnly||!isMk()) return;
  const it=items.get(editingId); if(!it) return;
  const p=shopBy(s.value), from=it.storyFrom==="shopee"||it.storyFrom==="web"?it.storyFrom:lastFrom();
  stSet(p?{storyProduct:p.handle,storyFrom:from,storyLink:shopUrl(p,from,it)}:{storyProduct:"",storyFrom:"",storyLink:""});
});
$("pubInfo").addEventListener("click",async e=>{
  const f=e.target.closest("[data-stfrom]");
  if(f&&editingId){
    if(readOnly||!isMk()) return;
    const it=items.get(editingId), p=it&&shopBy(it.storyProduct); if(!p) return;
    const from=f.dataset.stfrom; try{ localStorage.setItem("gz.storyFrom",from) }catch(err){}
    stSet({storyFrom:from,storyLink:shopUrl(p,from,it)}); return;
  }
  const sv=e.target.closest("[data-stshopee]"); if(!sv||!editingId) return;
  const it=items.get(editingId), p=it&&shopBy(it.storyProduct); if(!p) return;
  const u=(($("shopeeLink")||{}).value||"").trim();
  if(!/^https:\/\/(\S+\.)?(shopee\.com\.my|shopee\.sg|shp\.ee)\/\S*$/i.test(u)){ toast("Paste a Shopee link (https://shopee.com.my/…)."); return }
  sv.disabled=true;
  try{ await window.gzShop.link(p.handle,u); p.shopee=u; stSet({storyFrom:"shopee",storyLink:u}); toast("Shopee link saved for "+p.title+".") }
  catch(err){ sv.disabled=false; toast(err.message||"Couldn’t save the Shopee link.") }
});
/* IG Story: the CTA link to paste into the link sticker, and "shared" once it's on the Story */
$("pubInfo").addEventListener("click",e=>{
  if(e.target.closest("[data-stcopy]")){ const v=(($("storyLink")||{}).value||"").trim(); if(!v){ toast("Add the CTA link first."); return } copyText(v); return }
  const b=e.target.closest("[data-stdone]"); if(!b||!editingId) return;
  if(readOnly||!isMk()){ toast("Marketing posts the Story."); return }
  const prev=items.get(editingId); if(!prev) return;
  const on=b.dataset.stdone==="1";
  persist(editingId,{...prev,storyAt:on?Date.now():0,storyBy:on?(myId||""):""}); toast(on?"Story marked as shared.":"Story marked as not shared."); renderPublish();
});
$("pubInfo").addEventListener("change",e=>{
  const l=e.target.closest("#storyLink"); if(!l||!editingId) return;
  if(readOnly||!isMk()) return;
  const v=l.value.trim(); if(v&&!/^https?:\/\/\S+$/i.test(v)){ toast("The link should start with https://"); return }
  const prev=items.get(editingId); if(!prev||prev.storyLink===v) return;
  persist(editingId,{...prev,storyLink:v,storyFrom:v?"other":""}); toast(v?"CTA link saved.":"CTA link removed."); renderPublish();
});
$("pubInfo").addEventListener("change",e=>{
  const c=e.target.closest("[data-plat]"); if(!c||!editingId) return;
  if(readOnly||!isMk()){ c.checked=!c.checked; toast("Marketing picks the platforms."); return }
  const id=editingId, prev=items.get(id); if(!prev) return;
  const platforms=c.checked?[...new Set([...prev.platforms,c.dataset.plat])]:prev.platforms.filter(p=>p!==c.dataset.plat);
  if(prev.status==="scheduled"&&!platforms.length){ c.checked=true; toast("A scheduled post needs somewhere to go. Unschedule it first."); return }
  const box=$("fPlatforms").querySelector('input[value="'+c.dataset.plat+'"]'); if(box) box.checked=c.checked;
  persist(id,{...prev,platforms}); renderPublish();
});
async function copyText(t){
  try{ await navigator.clipboard.writeText(t); toast("Copied."); return }catch(e){}
  const ta=document.createElement("textarea"); ta.value=t; ta.style.position="fixed"; ta.style.opacity="0"; $("dlg").appendChild(ta); ta.select();
  try{ document.execCommand("copy"); toast("Copied.") }catch(e){ toast("Couldn’t copy. Select the text and copy it yourself.") }
  ta.remove();
}

/* Notifications: built from versions, feedback and status stamps */
const NT={scheduled:"var(--sched)",shoot:"var(--pink)",shootreply:"var(--ready)",task:"var(--pink)",taskdone:"var(--ready)",planned:"var(--ink-2)",version:"var(--ink-3)",submit:"var(--review)",feedback:"var(--blue)",changes:"var(--edit)",approve:"var(--ready)",posted:"var(--blue)"};
function events(){
  const ev=[];
  versions.forEach(v=>{ const it=items.get(v.item); if(it) ev.push({id:"v:"+v.id,at:v.at,by:v.by,item:it,type:"version",n:v.n}) });
  feedback.forEach(f=>{ const it=items.get(f.item); if(it) ev.push({id:"f:"+f.id,at:f.at,by:f.by,item:it,type:"feedback",n:f.version,t:f.t,text:f.text||(f.files.length?"Attached "+f.files.length+" file"+(f.files.length>1?"s":""):"")}) });
  items.forEach(it=>{
    if(it.createdBy&&it.created) ev.push({id:"n:"+it.id,at:it.created,by:it.createdBy,item:it,type:"planned"});
    if(it.submittedAt) ev.push({id:"s:"+it.id+":"+it.submittedAt,at:it.submittedAt,by:it.submittedBy,item:it,type:"submit",n:it.submittedV});
    if(it.changesAt) ev.push({id:"c:"+it.id+":"+it.changesAt,at:it.changesAt,by:it.changesBy,item:it,type:"changes"});
    if(it.approvedAt) ev.push({id:"a:"+it.id+":"+it.approvedAt,at:it.approvedAt,by:it.approvedBy,item:it,type:"approve"});
    if(it.scheduledAt&&it.postAt&&["scheduled","posted"].includes(it.status)) ev.push({id:"sc:"+it.id+":"+it.scheduledAt,at:it.scheduledAt,by:it.scheduledBy,item:it,type:"scheduled"});
    if(it.postedAt) ev.push({id:"p:"+it.id+":"+it.postedAt,at:it.postedAt,by:it.postedBy,item:it,type:"posted"});
  });
  tasks.forEach(t=>{
    if(t.at) ev.push({id:"k:"+t.id,at:t.at,by:t.by,item:null,type:"task",text:t.text,for:t.for});
    if(t.done&&t.doneAt) ev.push({id:"kd:"+t.id+":"+t.doneAt,at:t.doneAt,by:t.doneBy,item:null,type:"taskdone",text:t.text});
  });
  shoots.forEach(x=>{
    if(x.at) ev.push({id:"sh:"+x.id+":"+x.at,at:x.at,by:x.by,item:null,type:"shoot",shoot:x});
    if(x.respondedAt) ev.push({id:"shr:"+x.id+":"+x.respondedAt,at:x.respondedAt,by:x.respondedBy,item:null,type:"shootreply",shoot:x});
  });
  return ev.filter(e=>e.at).sort((a,b)=>b.at-a.at);
}
const isUnread=e=>(!myId||e.by!==myId)&&e.at>nRead.floor&&!nRead.ids.has(e.id);
function nText(e){
  const t=e.item?'<b>'+esc(e.item.title)+'</b>':'', w='<b>'+esc(who(e.by))+'</b>', v=e.n?' v'+e.n:'';
  if(e.type==="shoot") return w+' booked a shoot with '+esc(e.shoot.talent.map(who).join(", "))+': '+esc(shootWhen(e.shoot))+(e.shoot.title?' · '+esc(e.shoot.title):'');
  if(e.type==="shootreply") return w+(e.shoot.status==="declined"?' can’t make the shoot on ':e.shoot.movedFrom?' changed the shoot to ':' confirmed the shoot on ')+esc(shootWhen(e.shoot));
  if(e.type==="task") return w+' added a task for '+ROLE_SHORT[e.for]+': '+esc(e.text);
  if(e.type==="taskdone") return w+' finished: '+esc(e.text);
  if(e.type==="planned") return w+(["marketing","ecomm"].includes(team[e.by])?' assigned ':' planned ')+t+(e.item.date?' for '+esc(shortDate(e.item.date)):'');
  if(e.type==="version") return w+' added v'+e.n+' of '+t;
  if(e.type==="submit") return w+' sent '+t+v+' for review';
  if(e.type==="feedback") return w+' left feedback on '+t+v+(e.t!=null?' at '+fmtSec(e.t):'');
  if(e.type==="changes") return w+' asked for changes on '+t;
  if(e.type==="approve") return w+' approved '+t;
  if(e.type==="scheduled") return w+' scheduled '+t+' for '+esc(postWhen(e.item.postAt));
  if(e.by==="auto") return t+' was posted automatically';
  if(e.item&&e.item.team==="ecomm") return w+' marked '+t+' live';
  return w+' marked '+t+' as posted';
}
function renderNotifs(){
  const list=$("nList");
  const ev=live.items?events():[], unread=ev.filter(isUnread).length;
  $("homeBadge").hidden=!unread; $("homeBadge").textContent=unread>99?"99+":unread;
  if(!live.items){ $("nAll").hidden=true; $("nCount").hidden=true; list.innerHTML='<div class="empty">'+(mode==="db"?"Loading…":"Sign in to see updates.")+'</div>'; return }
  $("nCount").hidden=!unread; $("nCount").textContent=unread; $("nAll").hidden=!unread;
  if(!ev.length){ list.innerHTML='<div class="empty">Nothing yet.</div>'; return }
  list.innerHTML=ev.slice(0,nShow).map(e=>'<button type="button" class="nitem'+(isUnread(e)?" unread":"")+'" data-n="'+esc(e.id)+'" data-item="'+esc(e.item?e.item.id:"")+'" data-kind="'+e.type+'"><span class="dot" style="--k:'+NT[e.type]+'"></span><span><span class="nt">'+nText(e)+'</span>'+
    (e.type==="feedback"&&e.text?'<span class="q">“'+esc(e.text)+'”</span>':"")+'<time>'+esc(fmtTime(e.at))+'</time></span></button>').join("")+
    (ev.length>nShow?'<button type="button" class="btn sm ghost more" id="nMore">Show older</button>':"");
}
function openNotif(b){
  nRead.ids.add(b.dataset.n); saveRead(nRead);
  if($("nDlg").open) $("nDlg").close();
  if(b.dataset.item) goReview(b.dataset.item); else if(/^shoot/.test(b.dataset.kind)) location.hash="shoots"; else goTasks();
  render();
}
function openUpdates(){ nShow=20; renderNotifs(); if(!$("nDlg").open) $("nDlg").showModal() }
$("nList").addEventListener("click",e=>{
  if(e.target.closest("#nMore")){ nShow+=20; renderNotifs(); return }
  const b=e.target.closest(".nitem"); if(b) openNotif(b);
});
$("nAll").onclick=()=>{ nRead={floor:Date.now(),ids:new Set()}; saveRead(nRead); render(); toast("All caught up.") };
$("nClose").onclick=()=>$("nDlg").close();
$("nDlg").addEventListener("click",e=>{ if(e.target===$("nDlg")) $("nDlg").close() });

/* Home: a few big numbers, one word each; tap a tile for the details */
const DOW_LONG=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const ic=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const IC={
  fix:ic('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>'),
  posted:ic('<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>'),
  tasks:ic('<path d="M4 6.5l1.6 1.6L8.8 5"/><path d="M4 12.5l1.6 1.6 3.2-3.1"/><path d="M4 18.5l1.6 1.6 3.2-3.1"/><path d="M12 7h8M12 13h8M12 19h8"/>'),
  shoot:ic('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>'),
  review:ic('<rect x="3" y="4.5" width="18" height="13" rx="2"/><path d="M10.2 8.4v5.2l4.3-2.6z" fill="currentColor"/><path d="M8 21h8M12 17.5V21"/>'),
  ready:ic('<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  booked:ic('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>'),
  pulse:ic('<path d="M3 12h4l3-7 4 14 3-7h4"/>'),
  next:ic('<path d="M5 12h14M13 6l6 6-6 6"/>')
};
const ST1={idea:"Idea",script:"Script",shoot:"Shoot",edit:"Edit",review:"Review",changes:"Fix",approved:"Ready",scheduled:"Scheduled",posted:"Live"};
const ST_K={idea:"var(--ink-3)",script:"var(--ink-3)",shoot:"var(--ink-3)",edit:"var(--edit)",changes:"var(--edit)",review:"var(--review)",approved:"var(--ready)",hq:"var(--sched)",scheduled:"var(--sched)",posted:"var(--pink)",done:"var(--blue)"};
const ago=ms=>{ const m=Math.max(0,Math.round((Date.now()-ms)/60000)); return m<1?"now":m<60?m+"m":m<1440?Math.round(m/60)+"h":Math.round(m/1440)+"d" };
const byDue=(a,b)=>(a.due||a.date||"9999").localeCompare(b.due||b.date||"9999")||(a.date||"9999").localeCompare(b.date||"9999");
function nextUp(){
  const rank=isEc()?{review:0,approved:1}:isMk()?{review:0}:{changes:0,edit:1,shoot:2,script:3,idea:4};
  return [...items.values()].filter(i=>i.status in rank).sort((a,b)=>rank[a.status]-rank[b.status]||byDue(a,b));
}
function tile(cls,icon,word,n,o){
  o=o||{};
  return '<button type="button" class="tile '+cls+'" data-go="'+esc(o.go||"")+'">'+
    '<span class="th"><span class="ti">'+icon+'</span><span>'+esc(word)+'</span>'+(o.pill?'<span class="tp">'+esc(o.pill)+'</span>':"")+'</span>'+
    '<span class="dn">'+n+'</span>'+(o.ticks!=null?'<span class="ticks" style="--p:'+o.ticks+'"></span>':"")+(o.cap?'<span class="cap">'+esc(o.cap)+'</span>':"")+'</button>';
}
function renderHome(){
  const all=[...items.values()], t0=new Date(), nowMs=t0.getTime(), pm=ymd(t0).slice(0,7), today=ymd(t0), r=myRole();
  const cnt=sts=>all.filter(i=>sts.includes(i.status));
  const inMonth=all.filter(i=>i.date.startsWith(pm)), postedM=inMonth.filter(i=>i.status==="posted").length;
  const myT=tasks.filter(t=>!t.done&&(!r||t.for===r)).sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999")||a.at-b.at), lateT=myT.filter(t=>t.due&&t.due<today).length;
  const myShoots=shoots.filter(x=>x.end>nowMs&&x.status!=="cancelled"&&(!isHr()||x.talent.includes(myId))).sort((a,b)=>a.start-b.start);
  const first=list=>list.slice().sort(byDue)[0];
  const tasksTile=tile("c"+(isHr()?" solo":""),IC.tasks,"Tasks",myT.length,{go:"view:tasks",pill:lateT?lateT+" late":"",cap:myT.length?myT[0].text:"All done"});
  const toPost=cnt(["approved","scheduled"]).filter(i=>i.team!=="ecomm"), sched=toPost.filter(i=>i.status==="scheduled"&&i.postAt).sort((a,b)=>a.postAt-b.postAt), noTime=toPost.length-sched.length, dueN=sched.filter(i=>i.postAt<=nowMs).length, nextP=sched.find(i=>i.postAt>nowMs);
  const postedTile=tile("b green",IC.posted,"To post",toPost.length,{go:"scroll:posting",pill:dueN?dueN+" due":noTime?noTime+" no time":"",cap:nextP?"Next · "+postWhen(nextP.postAt):toPost.length?"No times yet":"All posted"});
  let tiles;
  if(isHr()){
    const ask=myShoots.filter(x=>x.status==="proposed"), conf=myShoots.filter(x=>x.status==="confirmed");
    tiles=tile("a pink",IC.shoot,"To confirm",ask.length,{go:"view:shoots",cap:ask.length?shootWhen(ask[0]):"All replied"})+
      tile("b green",IC.booked,"Booked",conf.length,{go:"view:shoots",cap:conf.length?shootWhen(conf[0]):"Nothing booked"})+tasksTile;
  }else if(isEc()){
    const rv=cnt(["review"]), ap=cnt(["approved","scheduled"]), wip=cnt(["idea","script","shoot","edit","changes"]), f=first(rv), g=first(ap), w=first(wip);
    tiles=tile("a pink",IC.review,"To review",rv.length,{go:f?"item:"+f.id:"view:review",cap:f?f.title:"All clear"})+
      tile("b green",IC.ready,"Approved",ap.length,{go:g?"publish:"+g.id:"view:review",cap:g?g.title:"Nothing to upload"})+tasksTile+
      tile("d",IC.next,"Requests",wip.length,{go:"view:pipeline",cap:w?w.title+(w.due||w.date?" · "+shortDate(w.due||w.date):""):"None open"});
  }else if(isMk()){
    const rv=cnt(["review"]), ap=cnt(["approved"]), f=first(rv), g=first(ap);
    tiles=tile("a pink",IC.review,"To review",rv.length,{go:f?"item:"+f.id:"view:review",cap:f?f.title:"All clear"})+postedTile+tasksTile+
      tile("d",IC.ready,"To schedule",ap.length,{go:g?"publish:"+g.id:"scroll:posting",cap:g?g.title:"All set"});
  }else{
    const ch=cnt(["changes"]), f=first(ch), wait=myShoots.filter(x=>x.status==="proposed").length, upS=myShoots.filter(x=>x.status!=="declined");
    tiles=tile("a pink",IC.fix,"To fix",ch.length,{go:f?"item:"+f.id:"view:review",pill:inbox.length?inbox.length+" new file"+(inbox.length>1?"s":""):"",cap:f?f.title:"All clear"})+postedTile+tasksTile+
      tile("d",IC.shoot,"Shoots",upS.length,{go:"view:shoots",pill:wait?wait+" waiting":"",cap:upS.length?shootWhen(upS[0]):"None booked"});
  }
  const strip=isHr()?"":isEc()?'<div class="hstrip">'+EC_PIPE.map(g=>'<button type="button" class="hs" data-go="'+(g.id==="review"?"view:review":"view:pipeline")+'"><span class="dn">'+cnt(g.sts).length+'</span><span class="pl" style="--k:'+g.k+'"><i></i>'+g.name+'</span></button>').join("")+'</div>':'<div class="hstrip">'+[
    ["Ideas",cnt(["idea","script"]).length,"var(--ink-3)","view:pipeline"],
    ["Making",cnt(["shoot","edit","changes"]).length,"var(--edit)","view:pipeline"],
    ["Review",cnt(["review"]).length,"var(--review)","view:review"],
    ["To post",cnt(["approved","scheduled"]).length,"var(--sched)","scroll:posting"],
    ["Posted",cnt(["posted"]).length,"var(--pink)","view:pipeline"]
  ].map(([w,n,k,go])=>'<button type="button" class="hs" data-go="'+go+'"><span class="dn">'+n+'</span><span class="pl" style="--k:'+k+'"><i></i>'+w+'</span></button>').join("")+'</div>';
  /* Updates: last 14 days as a dot timeline, plus the latest three */
  const ev=live.items?events():[], unread=ev.filter(isUnread).length;
  const days=[]; for(let i=13;i>=0;i--) days.push(ymd(new Date(t0.getFullYear(),t0.getMonth(),t0.getDate()-i)));
  const byDay={}; ev.forEach(e=>{ const k=ymdOf(e.at); (byDay[k]=byDay[k]||[]).push(e) });
  const dots=days.map((d,i)=>{ const list=byDay[d]||[]; let h=""; for(let j=0;j<6;j++){ const e=list[j]; h+=e?'<i class="on" style="--k:'+NT[e.type]+'"></i>':'<i></i>' }
    return '<div class="tl-col'+(i===13?" today":"")+'" title="'+esc(shortDate(d)+": "+list.length+" update"+(list.length===1?"":"s"))+'">'+h+'</div>' }).join("");
  const labs=days.map((d,i)=>'<span>'+(i===0||i===7?esc(shortDate(d)):i===13?"Today":"")+'</span>').join("");
  const glass='<button type="button" class="glass" data-go="updates">'+(unread?'<span class="dn">'+unread+'</span><span><b>new</b></span>':'<span><b>All read</b></span>')+'</button>';
  const theirs=ev.filter(e=>!myId||e.by!==myId);
  const rows=(theirs.length?theirs:ev).slice(0,3).map(e=>'<button type="button" class="ur'+(isUnread(e)?" unread":"")+'" data-n="'+esc(e.id)+'" data-item="'+esc(e.item?e.item.id:"")+'" data-kind="'+e.type+'"><span class="dot" style="--k:'+NT[e.type]+'"></span><span class="tx">'+nText(e)+'</span><time>'+ago(e.at)+'</time></button>').join("");
  const upd='<section class="hcard upd"><h2 class="ch"><span class="ti">'+IC.pulse+'</span>Updates<button type="button" class="btn sm see" data-go="updates">See all</button></h2>'+
    '<div class="tl">'+glass+'<div class="tl-dots">'+dots+'</div><div class="tl-lab">'+labs+'</div></div>'+
    '<div class="ul">'+(rows||'<div class="empty">'+(live.items?"Nothing yet.":mode==="db"?"Loading…":"Sign in to see updates.")+'</div>')+'</div></section>';
  /* Next up */
  let nrows, more;
  if(isHr()){
    nrows=myShoots.slice(0,4).map(x=>'<button type="button" class="nx" data-go="view:shoots"><span class="dot" style="--k:var(--pink)"></span><span class="tx">'+esc(x.title||"Shoot")+'</span><span class="pl" style="--k:'+(x.status==="confirmed"?"var(--ready)":"var(--review)")+'"><i></i>'+esc(shootWhen(x).split(",")[0])+'</span></button>').join("");
    more=myShoots.length>4?"view:shoots":"";
  }else{
    const list=nextUp();
    nrows=list.slice(0,4).map(i=>{ const d=["review","approved"].includes(i.status)?i.date:(i.due||i.date);
      return '<button type="button" class="nx" data-go="item:'+esc(i.id)+'"><span class="dot" style="--k:'+sMap[i.series].c+'"></span><span class="tx">'+esc(i.title)+'</span><span class="pl" style="--k:'+ST_K[i.status]+'"><i></i>'+esc(ST1[i.status])+(d?" · "+esc(shortDate(d)):"")+'</span></button>' }).join("");
    more=list.length>4?"view:pipeline":"";
  }
  const nxCard='<section class="hcard"><h2 class="ch"><span class="ti">'+IC.next+'</span>Next'+(more?'<button type="button" class="btn sm see" data-go="'+more+'">See all</button>':"")+'</h2><div class="ul">'+(nrows||'<div class="empty">All clear.</div>')+'</div></section>';
  const newCard=(readOnly||isHr())?"":'<button type="button" class="newc" data-go="new"><span class="plus" aria-hidden="true">+</span><span><b>'+(isMk()?"New request":"New")+'</b><small>Video or design</small></span><span class="stack" aria-hidden="true"><i></i><i></i><i></i></span></button>';
  /* Posting: a 14-day ruler (3 days back, 10 ahead) with a dot per post; the pill shows the chosen one */
  let posting="";
  if(!isHr()&&!isEc()){
    const DAYS=14, start=new Date(t0.getFullYear(),t0.getMonth(),t0.getDate()-3).getTime();
    const dayIdx=ms=>{ const d=new Date(ms); d.setHours(0,0,0,0); return Math.round((d.getTime()-start)/864e5) };
    const evs=[...sched.map(i=>({i,at:i.postAt,k:i.postAt<=nowMs?"due":"sch"})),...cnt(["posted"]).filter(i=>i.postedAt>=start).map(i=>({i,at:i.postedAt,k:"done"}))];
    const cols=Array.from({length:DAYS},()=>[]); let later=0;
    evs.forEach(e=>{ const d=dayIdx(e.at); if(d>=DAYS) later++; else if(d>=0) cols[d].push(e) });
    const pick=evs.find(e=>e.i.id===postSel)||evs.filter(e=>e.k==="due").sort((a,b)=>a.at-b.at)[0]||evs.filter(e=>e.k==="sch").sort((a,b)=>a.at-b.at)[0]||evs.slice().sort((a,b)=>b.at-a.at)[0];
    const ruler='<div class="pt-rail">'+cols.map((c,d)=>{ const day=new Date(start+d*864e5);
      return '<div class="pt-col'+(d===3?" today":d<3?" past":"")+'"><div class="pt-dots">'+c.sort((a,b)=>a.at-b.at).slice(0,3).map(e=>'<button type="button" class="pt-dot '+e.k+(pick&&e.i.id===pick.i.id?" sel":"")+'" data-psel="'+esc(e.i.id)+'" title="'+esc(e.i.title+" · "+postWhen(e.at))+'" aria-label="'+esc(e.i.title+", "+postWhen(e.at))+'"></button>').join("")+'</div>'+
        '<i class="pt-tick"></i><span class="pt-lab">'+(d===3?"Today":day.getDate())+'</span></div>' }).join("")+(later?'<span class="pt-later">+'+later+' later</span>':"")+'</div>';
    const pill=pick?'<button type="button" class="pt-pill '+pick.k+'" data-go="'+(isMk()&&pick.k!=="done"?"publish:":"item:")+esc(pick.i.id)+'"><span class="pt-ic">'+IC.posted+'</span><span class="pt-tx"><b>'+esc(pick.i.title)+'</b><span>'+esc(postWhen(pick.at))+(pick.i.platforms.length?" · "+esc(pick.i.platforms.map(x=>pMap[x].s).join(", ")):"")+'</span></span><span class="pt-st">'+(pick.k==="done"?"Posted":pick.k==="due"?"Due now":(metaState&&metaState.connected&&pick.i.platforms.length&&pick.i.platforms.every(p=>AUTO_P.includes(p))?"Auto":"Scheduled"))+'</span></button>'
      :'<div class="pt-pill empty"><span class="pt-ic">'+IC.posted+'</span><span class="pt-tx"><b>Nothing scheduled</b><span>'+(toPost.length?toPost.length+" waiting for a time":"All posted")+'</span></span></div>';
    const nt=toPost.filter(i=>!(i.status==="scheduled"&&i.postAt));
    const ntRow=nt.length?'<div class="pt-nt"><span class="pt-ntl">No time</span>'+nt.slice(0,6).map(i=>'<button type="button" class="pt-chip" data-go="'+(isMk()?"publish:":"item:")+esc(i.id)+'" style="--c:'+sMap[i.series].c+'">'+esc(i.title)+'</button>').join("")+(nt.length>6?'<span class="pt-ntl">+'+(nt.length-6)+'</span>':"")+'</div>':"";
    posting='<section class="hcard posting" id="posting"><h2 class="ch"><span class="ti">'+IC.posted+'</span>Posting'+
      '<span class="pl" style="--k:var(--sched)"><i></i>'+toPost.length+' to post</span>'+(dueN?'<span class="pl" style="--k:var(--pink)"><i></i>'+dueN+' due</span>':"")+
      '<span class="pmonth" title="Posted this month">'+postedM+' / '+inMonth.length+' in '+MONTHS[t0.getMonth()].slice(0,3)+'<span class="pticks" style="--p:'+(inMonth.length?(postedM/inMonth.length).toFixed(3):0)+'"></span></span></h2>'+
      '<div class="pt">'+ruler+pill+ntRow+'</div></section>';
  }
  setHTML($("homeView"),strip+'<div class="hgrid">'+tiles+'</div>'+posting+'<div class="hrow">'+upd+'<div class="hside">'+nxCard+newCard+'</div></div>');
}
let postSel=null;
$("homeView").addEventListener("click",e=>{
  const n=e.target.closest("[data-n]"); if(n){ openNotif(n); return }
  const ps=e.target.closest("[data-psel]");
  if(ps){ const it=items.get(ps.dataset.psel); if(postSel===ps.dataset.psel&&it){ if(isMk()&&it.status!=="posted"){ openItem(it.id); setTab("publish") } else goReview(it.id); return } postSel=ps.dataset.psel; renderHome(); return }
  const b=e.target.closest("[data-go]"); if(!b||!b.dataset.go) return;
  const i=b.dataset.go.indexOf(":"), k=i<0?b.dataset.go:b.dataset.go.slice(0,i), v=i<0?"":b.dataset.go.slice(i+1);
  if(k==="view"){ if(v==="tasks") taskOpen.add(myRole()||"content"); window.scrollTo(0,0); location.hash=v }
  else if(k==="item") goReview(v);
  else if(k==="publish"){ openItem(v); setTab("publish") }
  else if(k==="new") openItem(null,"");
  else if(k==="updates") openUpdates();
  else if(k==="scroll"){ const el=document.getElementById(v); if(el) el.scrollIntoView({behavior:"smooth",block:"start"}) }
});

/* Tasks: its own page in the rail, one column per role */
const ROLE_SHORT={content:"Content",marketing:"Marketing",ecomm:"E-commerce",hr:"HR"};
const tkShowDone={}, taskOpen=new Set();
const taskCols=()=>{ const r=myRole(); return !r||r==="content"?["content","marketing","ecomm","hr"]:[r,"content"] };
function taskRow(t){
  const late=!t.done&&t.due&&t.due<todayStr, today=!t.done&&t.due===todayStr;
  const meta=[t.due?'<span class="'+(late?"late":"")+'">'+(late?"Overdue, ":today?"Today, ":"Due ")+esc(shortDate(t.due))+'</span>':"",
    t.done&&t.doneBy?'<span>Done by '+esc(who(t.doneBy))+'</span>':(t.by&&t.by!==myId?'<span>from '+esc(who(t.by))+'</span>':"")].filter(Boolean).join("");
  return '<div class="tk'+(t.done?" done":"")+'" data-id="'+esc(t.id)+'"><button type="button" class="tkchk" role="checkbox" aria-checked="'+t.done+'" aria-label="'+(t.done?"Mark not done: ":"Mark done: ")+esc(t.text)+'"></button>'+
    '<div><span class="tkt">'+esc(t.text)+'</span>'+(meta?'<span class="tkm">'+meta+'</span>':"")+'</div>'+
    (readOnly?"":'<button type="button" class="tkx" aria-label="Delete task: '+esc(t.text)+'">×</button>')+'</div>';
}
function renderTasks(){
  const r=myRole();
  const myOpen=r?tasks.filter(t=>t.for===r&&!t.done).length:0;
  $("tkBadge").hidden=!myOpen; $("tkBadge").textContent=myOpen;
  if(view!=="tasks") return;
  const ready=mode==="db"&&live.tasks, cols=taskCols();
  $("tkForm").hidden=!ready||readOnly;
  const sel=$("tkFor"), opts=cols.map(k=>'<option value="'+k+'">→ '+esc(ROLE_SHORT[k])+'</option>').join("");
  if(sel._opts!==opts){ sel.innerHTML=opts; sel._opts=opts; sel.dataset.touched="" }
  if(!sel.dataset.touched) sel.value="content";
  $("tkCols").innerHTML=cols.map(role=>{
    if(!ready) return '<section class="qg tkg" style="--k:'+ROLES[role].k+'">'+qbtn(role,ROLE_SHORT[role],0,false,"data-tg",{can:false})+'</section>';
    const all=tasks.filter(t=>t.for===role);
    const open=all.filter(t=>!t.done).sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999")||a.at-b.at);
    const done=all.filter(t=>t.done).sort((a,b)=>b.doneAt-a.doneAt).slice(0,20);
    const show=!!tkShowDone[role];
    const isOpen=taskOpen.has(role)&&all.length>0, late=open.some(t=>t.due&&t.due<todayStr);
    return '<section class="qg tkg'+(isOpen?" open":"")+(role===r?" mine":"")+'" style="--k:'+ROLES[role].k+'">'+qbtn(role,role===r&&r!=="content"?"Yours":ROLE_SHORT[role],open.length,isOpen,"data-tg",{can:all.length>0,hot:late})+
      (isOpen?'<div class="qlist tklist"><div class="list">'+(open.length?open.map(taskRow).join(""):'<div class="empty">All done.</div>')+'</div>'+
      (done.length?'<button class="tkdone-t" type="button" data-for="'+role+'">'+(show?"Hide":"Show")+' done ('+done.length+')</button>'+(show?'<div class="list">'+done.map(taskRow).join("")+'</div>':""):"")+'</div>':"")+'</section>';
  }).join("");
}
$("tkFor").addEventListener("change",()=>{ $("tkFor").dataset.touched="1" });
$("tasks").addEventListener("click",e=>{ const g=e.target.closest("[data-tg]"); if(g){ const k=g.dataset.tg; taskOpen.has(k)?taskOpen.delete(k):taskOpen.add(k); renderTasks(); return } const b=e.target.closest(".tkdone-t"); if(b){ tkShowDone[b.dataset.for]=!tkShowDone[b.dataset.for]; renderTasks() } });
$("tkForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const text=$("tkText").value.trim(); if(!text||!db){ $("tkText").focus(); return }
  const f=$("tkFor").value;
  const t={text:text.slice(0,200),for:ROLES[f]?f:"content",due:$("tkDue").value||"",done:false,doneBy:"",doneAt:0,by:myId||"",at:Date.now()};
  $("tkText").value=""; $("tkDue").value=""; $("tkText").focus();
  try{ await db.collection("tasks").add(t); toast(t.for===myRole()?"Task added.":"Task sent to "+ROLE_SHORT[t.for]+".") }
  catch(err){ $("tkText").value=text; writeErr(err,"tasks") }
});
async function taskClick(e){
  const row=e.target.closest(".tk"); if(!row||!db) return;
  const t=tasks.find(x=>x.id===row.dataset.id); if(!t) return;
  const ref=db.collection("tasks").doc(t.id);
  if(e.target.closest(".tkchk")){
    if(readOnly){ toast("This plan is view only for you."); return }
    const done=!t.done;
    e.target.closest(".tkchk").setAttribute("aria-checked",done); if(done) row.classList.add("leaving");
    try{ await ref.update(done?{done:true,doneBy:myId||"",doneAt:Date.now()}:{done:false,doneBy:"",doneAt:0}); if(done) toast("Done: "+t.text) }
    catch(err){ writeErr(err,"tasks"); renderTasks() }
    return;
  }
  const x=e.target.closest(".tkx");
  if(x){ if(!x.dataset.armed){ x.dataset.armed="1"; x.textContent="Delete?"; return } try{ await ref.delete() }catch(err){ writeErr(err,"tasks") } }
}
$("tasks").addEventListener("click",taskClick);
function goTasks(){ taskOpen.add(myRole()||"content"); window.scrollTo(0,0); if(view!=="tasks") location.hash="tasks"; else render() }

/* Roles: set by the studio owner in the Team screen */
const ROLE_HINT={content:"Sees and makes everything.",marketing:"Asks for videos, reviews and approves its own work.",ecomm:"Asks for designs and videos, reviews and approves its own work.",hr:"Sees their shoots with the scripts, and their tasks."};
function maybeAskRole(){}
async function renderRoleDlg(){
  const r=myRole();
  $("myRoleLine").textContent=r?("You’re "+ROLES[r].name+"."+(amOwner?"":" The owner can change it.")):"No role yet. Ask the owner to add you.";
  $("teamBox").hidden=!amOwner;
  renderSocial();
  if(!amOwner||!window.gzTeam) return;
  const roleOpts=v=>Object.entries(ROLES).map(([k,x])=>'<option value="'+k+'"'+(v===k?" selected":"")+'>'+esc(x.name)+'</option>').join("");
  $("teamRole").innerHTML=roleOpts("ecomm");
  let list=[];
  try{ list=await window.gzTeam.list() }catch(e){ $("teamList").innerHTML='<p class="empty">Couldn’t load the team.</p>'; return }
  $("teamList").innerHTML=list.map(m=>'<div class="teamrow"><span class="tm"><b>'+esc(m.email)+'</b>'+(m.is_owner?' <i>owner</i>':"")+'</span>'+
    (m.is_owner?'<span class="tmr">'+esc(ROLES[m.role].name)+'</span>':'<span class="tmr"><select data-email="'+esc(m.email)+'" aria-label="Role for '+esc(m.email)+'">'+roleOpts(m.role)+'</select>'+
    '<button type="button" class="btn ghost sm" data-rm="'+esc(m.email)+'">Remove</button></span>')+'</div>').join("");
}
function openRole(){ renderRoleDlg(); $("roleDlg").showModal() }
/* Social: connect Facebook & Instagram so Reels and Page posts go out by themselves */
async function loadMeta(){
  if(!window.gzMeta||mode!=="db") return;
  try{ metaState=await window.gzMeta.status() }catch(e){ metaState={connected:false,error:e.message} }
  if($("roleDlg").open) renderSocial(); if(view==="home") renderHome(); if($("dlg").open&&editingId) renderPublish();
}
function renderSocial(){
  const can=!!window.gzMeta&&!previewRole&&(amOwner||isMk());
  $("socialBox").hidden=!can; if(!can) return;
  const m=metaState;
  if(!m){ $("socialLine").textContent="Checking…"; $("socialSetup").hidden=true; $("socialActs").innerHTML=""; loadMeta(); return }
  const on=!!m.connected;
  const brandNote=brandsOn()?'<br><span class="hint">These accounts are MLL’s. Hofmann and Tayarlo aren’t connected yet; until then their posts are posted by hand.</span>':"";
  $("socialLine").innerHTML=(on?'<b class="ok">✓ Connected</b> '+esc([m.page,m.ig?"@"+m.ig:""].filter(Boolean).join(" · "))+(m.error?'<br><span class="err">'+esc(m.error)+'</span>':"")
    :(m.error?'<span class="err">'+esc(m.error)+'</span>':"Not connected. Once connected, Reels and Facebook posts go out by themselves."))+brandNote;
  $("socialSetup").hidden=on;
  $("metaSteps").innerHTML='<li>Instagram must be a <b>Business</b> account linked to the Gearizo <b>Facebook Page</b>, and you must be an admin of that Page.</li>'+
    '<li>On <b>developers.facebook.com</b>: My Apps → <b>Create app</b> → <b>Other</b> → <b>Business</b>.</li>'+
    '<li>In the app, add <b>Facebook Login for Business</b> and <b>Instagram</b> (API setup with Facebook login).</li>'+
    '<li>Facebook Login for Business → Settings → <b>Valid OAuth Redirect URIs</b>: paste this, then Save.<div class="row"><code>'+esc(m.callback||"")+'</code><button class="btn ghost sm" type="button" data-copy="'+esc(m.callback||"")+'">Copy</button></div></li>'+
    '<li>App settings → <b>Basic</b>: copy the <b>App ID</b> and <b>App Secret</b> into the boxes above.</li>'+
    '<li>Press <b>Connect</b>, sign in, tick the Gearizo Page and Instagram account, and allow everything.</li>';
  renderTT();
  $("socialActs").innerHTML=on?'<button class="btn sm" type="button" data-meta="check">Check</button><button class="btn ghost sm danger" type="button" data-meta="off">Disconnect</button>'
    :'<button class="btn primary sm" type="button" data-meta="go">Connect Facebook &amp; Instagram</button>';
}
$("socialBox").addEventListener("click",async e=>{
  const cp=e.target.closest("[data-copy]"); if(cp){ copyText(cp.dataset.copy); return }
  const b=e.target.closest("[data-meta]"); if(!b||!window.gzMeta) return;
  const act=b.dataset.meta;
  try{
    if(act==="go"){ b.disabled=true; b.textContent="Opening Facebook…"; await window.gzMeta.start($("metaAppId").value.trim(),$("metaSecret").value.trim()); return }
    if(act==="check"){ b.disabled=true; b.textContent="Checking…"; const r=await window.gzMeta.check(); toast(r.ok?"Working: "+[r.page,r.ig?"@"+r.ig:""].filter(Boolean).join(" · "):"Problem: "+r.error) }
    if(act==="off"){ if(!b.dataset.armed){ b.dataset.armed="1"; b.textContent="Tap again to disconnect"; return } await window.gzMeta.disconnect(); toast("Disconnected. Posts go back to reminders.") }
  }catch(err){ toast("Couldn’t do that: "+err.message); b.disabled=false }
  metaState=null; loadMeta();
});
/* TikTok: each Gearizo account is connected on its own, so its videos land in its own drafts */
const TT_NAMES={tt_gz:"@gearizo",tt_my:"@gearizomy",tt_sg:"@gearizo.sg"};
const ttOn=slot=>!!(ttState&&ttState.accounts&&ttState.accounts[slot]&&ttState.accounts[slot].connected);
async function loadTT(){
  if(!window.gzTT||mode!=="db") return;
  try{ ttState=await window.gzTT.status() }catch(e){ ttState={hasApp:false,accounts:{},error:e.message} }
  if($("roleDlg").open) renderSocial(); if($("dlg").open&&editingId) renderPublish();
}
function renderTT(){
  const t=ttState, box=$("ttBox"); if(!box) return;
  if(!t){ $("ttLine").textContent="Checking…"; $("ttRows").innerHTML=""; $("ttSetup").hidden=true; loadTT(); return }
  const keys=!t.hasApp||box.dataset.keys==="1";
  $("ttSetup").hidden=!keys;
  $("ttLine").innerHTML=t.error?'<span class="err">'+esc(t.error)+'</span>':(t.hasApp?"Videos go to each account’s TikTok drafts at the scheduled time. You add the caption and post in TikTok.":"Add the TikTok app’s Client key and Client secret, then connect each account.");
  $("ttSteps").innerHTML='<li>On <b>developers.tiktok.com</b>: the <b>Gearizo Studio</b> app → <b>Sandbox</b> (until TikTok approves the app).</li>'+
    '<li>Login Kit → <b>Redirect URI</b> (Web): paste this.<div class="row"><code>'+esc(t.callback||"")+'</code><button class="btn ghost sm" type="button" data-copy="'+esc(t.callback||"")+'">Copy</button></div></li>'+
    '<li>Copy the <b>Client key</b> and <b>Client secret</b> into the boxes above.</li>'+
    '<li>Press <b>Connect</b> next to each account and sign in to <b>that</b> account. If TikTok shows “HTTP ERROR 431”, do it in a private (incognito) window.</li>';
  $("ttRows").innerHTML=Object.keys(TT_NAMES).map(slot=>{
    const a=(t.accounts||{})[slot]||{}, nm=TT_NAMES[slot];
    return '<div class="ttrow"><span class="tt-l"><b>'+esc(pMap[slot].s)+'</b> <span class="hint">'+esc(nm)+'</span></span>'+
      (a.connected?'<span class="tt-a">'+(a.avatar?'<img src="'+esc(a.avatar)+'" alt="" referrerpolicy="no-referrer">':"")+'<b class="ok">✓</b> '+esc(a.name||"Connected")+(a.error?' <span class="err">'+esc(a.error)+'</span>':"")+'</span>'+
        '<span class="tt-b"><button class="btn ghost sm" type="button" data-tt="go:'+slot+'">Reconnect</button><button class="btn ghost sm danger" type="button" data-tt="off:'+slot+'">Disconnect</button></span>'
      :'<span class="tt-b"><button class="btn primary sm" type="button" data-tt="go:'+slot+'"'+(t.hasApp||keys?"":" disabled")+'>Connect</button></span>')+'</div>';
  }).join("")+(t.hasApp&&!keys?'<button class="btn ghost sm" type="button" data-tt="keys">Change app keys</button>':"");
}
$("ttBox").addEventListener("click",async e=>{
  const cp=e.target.closest("[data-copy]"); if(cp){ copyText(cp.dataset.copy); return }
  const b=e.target.closest("[data-tt]"); if(!b||!window.gzTT) return;
  const [act,slot]=b.dataset.tt.split(":");
  if(act==="keys"){ $("ttBox").dataset.keys="1"; renderTT(); return }
  try{
    if(act==="go"){ b.disabled=true; b.textContent="Opening TikTok…"; await window.gzTT.start(slot,$("ttKey").value.trim(),$("ttSecret").value.trim()); return }
    if(act==="off"){ if(!b.dataset.armed){ b.dataset.armed="1"; b.textContent="Tap again to disconnect"; return } await window.gzTT.disconnect(slot); toast(pMap[slot].s+" disconnected.") }
  }catch(err){ toast("Couldn’t do that: "+err.message); b.disabled=false; b.textContent=act==="go"?"Connect":"Disconnect" }
  ttState=null; loadTT();
});
/* Back from TikTok sign-in */
(function(){ const q=new URLSearchParams(location.search); if(!q.has("tiktok")) return;
  const ok=q.get("tiktok")==="ok", why=q.get("why")||"", slot=q.get("slot")||"";
  history.replaceState(null,"",location.pathname+location.hash);
  setTimeout(()=>{ toast(ok?((pMap[slot]?pMap[slot].s:"TikTok")+" connected."):"Couldn’t connect TikTok: "+why); if(ok) openRole() },1500);
})();
/* Back from Facebook sign-in */
(function(){ const q=new URLSearchParams(location.search); if(!q.has("meta")) return;
  const ok=q.get("meta")==="ok", why=q.get("why")||"";
  history.replaceState(null,"",location.pathname+location.hash);
  setTimeout(()=>{ toast(ok?"Facebook & Instagram connected.":"Couldn’t connect: "+why); if(ok) openRole() },1500);
})();
$("roleBtn").onclick=openRole;
function applyCat(){ document.body.classList.toggle("nocat",!catOn); if($("catPref")) $("catPref").checked=catOn; if(!catOn){ stopWalk(); $("catSay").hidden=true } }
function setCat(on,save){
  catOn=!!on; try{ localStorage.setItem(CAT_KEY,catOn?"on":"off") }catch(e){} applyCat();
  if(save&&db&&myId&&mode==="db"&&!previewRole) db.collection("data/users/"+myId).doc("prefs").set({cat:catOn}).catch(()=>{});
}
if($("catPref")) $("catPref").addEventListener("change",e=>{ setCat(e.target.checked,true); if(catOn){ catMove("hop"); catSays("Meow, I’m back!","Tap me any time to see what’s waiting for you.") } });
$("roleClose").onclick=()=>$("roleDlg").close();
$("roleDlg").addEventListener("click",async e=>{
  if(e.target===$("roleDlg")){ $("roleDlg").close(); return }
  const rm=e.target.closest("[data-rm]"); if(!rm) return;
  if(!rm.dataset.armed){ rm.dataset.armed="1"; rm.textContent="Tap again to remove"; return }
  try{ await window.gzTeam.remove(rm.dataset.rm); toast(rm.dataset.rm+" removed from the studio."); renderRoleDlg() }catch(err){ toast("Couldn’t remove: "+err.message) }
});
$("teamList").addEventListener("change",async e=>{
  const sel=e.target.closest("select[data-email]"); if(!sel) return;
  try{ await window.gzTeam.setRole(sel.dataset.email,sel.value); toast(sel.dataset.email+" is now "+ROLES[sel.value].name+".") }catch(err){ toast("Couldn’t change the role: "+err.message) }
});
$("teamAdd").addEventListener("submit",async e=>{
  e.preventDefault();
  const email=$("teamEmail").value.trim().toLowerCase(), role=$("teamRole").value;
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ toast("Enter a full email address."); $("teamEmail").focus(); return }
  try{ await window.gzTeam.add(email,role); $("teamEmail").value=""; toast(email+" added as "+ROLES[role].name+". They can sign up now."); renderRoleDlg() }
  catch(err){ toast(/duplicate|already/i.test(err.message)?"That email is already on the team.":"Couldn’t add: "+err.message) }
});

/* Instant heads-up while the page is open: a soft chime and the cat pops up */
let audioCtx=null, seenTasks=null;
document.addEventListener("pointerdown",()=>{ if(!audioCtx){ try{ audioCtx=new (window.AudioContext||window.webkitAudioContext)() }catch(e){} } },{once:true});
function chime(){
  if(!audioCtx) return;
  try{
    const t0=audioCtx.currentTime;
    [[880,0],[1318.5,.14]].forEach(([f,d])=>{
      const o=audioCtx.createOscillator(), g=audioCtx.createGain();
      o.type="sine"; o.frequency.value=f; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0,t0+d); g.gain.linearRampToValueAtTime(.18,t0+d+.02); g.gain.exponentialRampToValueAtTime(.001,t0+d+.5);
      o.start(t0+d); o.stop(t0+d+.55);
    });
  }catch(e){}
}
function taskWatch(){
  const ids=new Set(tasks.map(t=>t.id));
  if(seenTasks===null){ seenTasks=ids; return }
  const fresh=tasks.filter(t=>!seenTasks.has(t.id)&&!t.done&&t.by&&t.by!==myId&&(!myRole()||t.for===myRole()));
  seenTasks=ids;
  if(!fresh.length) return;
  const t=fresh[0];
  chime(); catMove("hop");
  catSays("New task from "+who(t.by),t.text+(t.due?" (due "+shortDate(t.due)+")":"")+(fresh.length>1?" +"+(fresh.length-1)+" more":""),{label:"Open Tasks",fn:goTasks});
}

/* Studio cat */
let catT, catGo=null;
function catSays(title,text,go){
  if(!catOn) return;
  const b=$("catSay");
  b.innerHTML='<b>'+esc(title)+'</b>'+esc(text)+(go?'<br><button type="button" class="go">'+esc(go.label)+' →</button>':"");
  catGo=go||null; b.hidden=false;
  clearTimeout(catT); catT=setTimeout(()=>{ b.hidden=true },7000);
}
function catMove(cls){ if(!catOn) return; stopWalk(); const c=$("cat"); c.classList.remove("hop","poke"); void c.offsetWidth; c.classList.add(cls) }
const CHEERS=["Meow. Keep going.","Good videos take a few tries.","Stretch break? Then one more cut.","Hooks in the first 2 seconds!","You’re doing great."];
function catSummary(){
  const r=myRole(), all=[...items.values()], first=a=>a.slice().sort((x,y)=>(x.due||x.date||"9999").localeCompare(y.due||y.date||"9999"))[0];
  const cheer=CHEERS[Math.floor(Math.random()*CHEERS.length)];
  const late=tasks.filter(t=>!t.done&&t.for===myRole()&&t.due&&t.due<todayStr);
  if(late.length) return catSays(late.length+" task"+(late.length>1?"s":"")+" overdue","“"+late[0].text+"” was due "+shortDate(late[0].due)+".",{label:"See tasks",fn:goTasks});
  if(!live.items) return catSays("Meow!","Sign in to claude.ai and I’ll keep track of your videos.");
  if(!r) return catSays("Meow! Who are you?","Pick your role and I’ll tell you what’s waiting for you.",{label:"Choose your role",fn:openRole});
  if(r==="content"){
    if(inbox.length) return catSays(inbox.length+" new in Checking","“"+inbox[0].name+"” needs to know which content it belongs to.",{label:"Pick it",fn:()=>goReview(selId)});
    const ch=all.filter(i=>i.status==="changes"), wip=all.filter(i=>["idea","script","shoot","edit"].includes(i.status));
    if(ch.length){ const f=first(ch); return catSays(ch.length+" to fix","“"+f.title+"” needs changes"+(ch.length>1?", plus "+(ch.length-1)+" more":"")+". "+cheer,{label:"Open it",fn:()=>goReview(f.id)}) }
    if(wip.length){ const f=first(wip); return catSays(wip.length+" in progress","Next up: “"+f.title+"”"+(f.due?", first cut due "+shortDate(f.due):f.date?", posting "+shortDate(f.date):"")+". "+cheer,{label:"Open it",fn:()=>goReview(f.id)}) }
    return catSays("All clear!","Nothing to make or fix right now. Nap time?");
  }
  const dueP=all.filter(i=>i.status==="scheduled"&&i.postAt&&i.postAt<=Date.now());
  if(dueP.length){ const f=dueP[0]; return catSays("Time to post","“"+f.title+"” was set for "+postWhen(f.postAt)+".",{label:"Open Publish",fn:()=>{ openItem(f.id); setTab("publish") }}) }
  const rv=all.filter(i=>i.status==="review"), ap=all.filter(i=>i.status==="approved");
  if(rv.length){ const f=first(rv); return catSays(rv.length+" to review","“"+f.title+"” is waiting for you"+(ap.length?". "+ap.length+" approved and ready to post.":"."),{label:"Watch it",fn:()=>goReview(f.id)}) }
  if(ap.length){ const f=first(ap); return catSays(ap.length+(isEc()?" approved":" to schedule"),"“"+f.title+"” is approved. "+(isEc()?"Mark it live once it’s up.":"Pick a posting time."),{label:"Open Publish",fn:()=>{ openItem(f.id); setTab("publish") }}) }
  return catSays("All clear!","Nothing to review. Maybe assign the next video?");
}
function catWatch(before,after){
  for(const [id,it] of after){
    const old=before.get(id); if(!old||old.status===it.status) continue;
    const by=it.status==="scheduled"?it.scheduledBy:it.status==="approved"?it.approvedBy:it.status==="posted"?it.postedBy:it.status==="changes"?it.changesBy:it.status==="review"?it.submittedBy:"";
    const name=by?who(by):"Someone";
    const ding=()=>{ if(by&&by!==myId) chime() };
    if(it.status==="approved"){ ding(); catMove("hop"); catSays("Approved!",name+" approved “"+it.title+"”. Nice work.",{label:"Open it",fn:()=>goReview(id)}); return }
    if(it.status==="scheduled"&&isCr()){ ding(); catMove("hop"); catSays("Scheduled",name+" will post “"+it.title+"” "+postWhen(it.postAt)+".",{label:"Open it",fn:()=>goReview(id)}); return }
    if(it.status==="posted"){ ding(); catMove("hop"); catSays("It’s live!","“"+it.title+"” is posted. Meow!"); return }
    if(it.status==="changes"&&isCr()){ ding(); catMove("poke"); catSays("Changes asked",name+" left notes on “"+it.title+"”. You got this.",{label:"See notes",fn:()=>goReview(id)}); return }
    if(it.status==="review"&&isMk()){ ding(); catMove("poke"); catSays("New video to watch",name+" sent “"+it.title+"” for review.",{label:"Watch it",fn:()=>goReview(id)}); return }
  }
}
$("cat").onclick=()=>{ if(!$("catSay").hidden&&!walking){ $("catSay").hidden=true; return } catMove("poke"); catSummary() };
$("catSay").addEventListener("click",e=>{ if(e.target.closest(".go")&&catGo){ const g=catGo; $("catSay").hidden=true; g.fn() } });

/* The cat goes for a stroll every minute or so, then walks home */
const calmMotion=window.matchMedia("(prefers-reduced-motion: reduce)");
let walking=null;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function catHome(){
  const c=$("cat");
  if(walking) walking.anims.forEach(a=>{ try{a.cancel()}catch(e){} });
  c.classList.remove("walking","rest"); c.style.left=c.style.top="";
  walking=null;
}
function stopWalk(){ if(walking){ walking.stop=true; catHome() } }
async function catWalk(){
  const c=$("cat");
  if(!catOn||walking||calmMotion.matches||document.hidden||!$("catSay").hidden||$("dlg").open||$("roleDlg").open||typeof c.animate!=="function") return;
  const r=c.getBoundingClientRect(); if(!r.width) return;
  const vw=document.documentElement.clientWidth, minX=16, maxX=vw-16-r.width;
  if(maxX-minX<160) return;
  let tx=r.left; for(let i=0;i<8&&Math.abs(tx-r.left)<140;i++) tx=minX+Math.random()*(maxX-minX);
  if(Math.abs(tx-r.left)<140) return;
  const dx=Math.round(tx-r.left), ms=Math.abs(dx)/65*1000, face=d=>d<0?" scaleX(-1)":"";
  const state={stop:false,anims:[]}; walking=state;
  c.classList.add("walking"); c.style.left=r.left+"px"; c.style.top=r.top+"px";
  try{
    const out=c.animate([{transform:"translateX(0)"+face(dx)},{transform:"translateX("+dx+"px)"+face(dx)}],{duration:ms,easing:"linear",fill:"forwards"});
    state.anims.push(out); await out.finished; if(state.stop) return;
    c.classList.add("rest"); await pause(2400); if(state.stop) return; c.classList.remove("rest");
    const back=c.animate([{transform:"translateX("+dx+"px)"+face(-dx)},{transform:"translateX(0)"+face(-dx)}],{duration:ms,easing:"linear",fill:"forwards"});
    state.anims.push(back); await back.finished;
  }catch(e){}
  finally{ if(walking===state) catHome() }
}
(function strollLater(first){ setTimeout(()=>{ catWalk(); strollLater(false) }, first?6000:30000) })(true);
window.addEventListener("resize",stopWalk);
applyCat();

/* Focus products */
const monthKey=()=>cursor.getFullYear()+"-"+pad(cursor.getMonth()+1);
function renderFocus(){
  const list=$("fpList"), mk=monthKey(), label=MONTHS[cursor.getMonth()];
  $("fpTitle").textContent="Focus · "+label.slice(0,3);
  $("fpSub").textContent=narrow.matches?"Tap a product to plan a video for it.":"Drag a product onto a day to plan it, or tap it to open the form.";
  if(!live.focus){ $("fpForm").hidden=true; list.innerHTML='<div class="empty">'+(mode==="db"?"Loading…":"Sign in to claude.ai to see focus products.")+'</div>'; return }
  $("fpForm").hidden=focusRO;
  const mine=focus.filter(f=>f.month===mk);
  if($("fpCount")){ $("fpCount").hidden=!mine.length; $("fpCount").textContent=mine.length }
  if(!mine.length){ list.innerHTML='<div class="empty">None yet.</div>'; return }
  list.innerHTML=mine.map(f=>{
    const n=[...items.values()].filter(i=>i.product===f.name&&i.date.startsWith(mk)).length;
    return '<div class="pchip" draggable="'+(!readOnly)+'" data-name="'+esc(f.name)+'" data-id="'+esc(f.id)+'" tabindex="0" role="button"><span class="pn">'+esc(f.name)+'</span><span class="pc">'+(n?n+" planned":"–")+'</span>'+(focusRO?"":'<button type="button" class="px" aria-label="Remove '+esc(f.name)+'">×</button>')+'</div>';
  }).join("");
}
async function addFocus(){
  if(!db) return;
  const name=$("fpText").value.trim(); if(!name){$("fpText").focus();return}
  if(focus.some(f=>f.month===monthKey()&&f.name.toLowerCase()===name.toLowerCase())){toast("That product is already on this month’s list.");return}
  try{ await db.collection("focus").add({name,month:monthKey(),created:Date.now()}); $("fpText").value="" }
  catch(e){ if(writeErr(e,"focus products")){focusRO=true;renderFocus()} }
}
$("fpAdd").onclick=addFocus;
$("fpText").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addFocus()}});
$("fpList").addEventListener("click",async e=>{
  const p=e.target.closest(".pchip"); if(!p) return;
  const x=e.target.closest(".px");
  if(x){ if(!x.dataset.armed){x.dataset.armed="1";x.textContent="Remove?";return} try{await db.collection("focus").doc(p.dataset.id).delete()}catch(err){if(writeErr(err,"focus products")){focusRO=true;renderFocus()}} return }
  openItem(null,"",p.dataset.name);
});
$("fpList").addEventListener("keydown",e=>{ if(e.key==="Enter"&&e.target.classList.contains("pchip")) openItem(null,"",e.target.dataset.name) });
/* Fold the side trays (remembered on this device) */
const FOLD_KEY="gearizo-fold-v1";
let folds={}; try{ folds=JSON.parse(localStorage.getItem(FOLD_KEY)||"{}")||{} }catch(e){}
function applyFolds(){ document.querySelectorAll("[data-fold]").forEach(b=>{ const shut=!!folds[b.dataset.fold]; b.setAttribute("aria-expanded",String(!shut)); $(b.getAttribute("aria-controls")).hidden=shut }) }
document.querySelectorAll("[data-fold]").forEach(b=>b.addEventListener("click",()=>{ folds[b.dataset.fold]=!folds[b.dataset.fold]; try{ localStorage.setItem(FOLD_KEY,JSON.stringify(folds)) }catch(e){} applyFolds() }));
applyFolds();

/* Ideas: written down before anyone plans them. No date and no GZ code until someone starts one. */
function renderIdeas(){
  const box=$("ideas"); if(!box) return;
  const show=isCr()&&!previewRole&&mode==="db"&&liveIdeas;
  box.hidden=!show; if(!show) return;
  $("idCount").hidden=!ideas.length; $("idCount").textContent=ideas.length;
  box.querySelector(".idsub").textContent=narrow.matches?"No date, no code. Tap one and press Start when you begin.":"No date, no code. Drag one onto a day when you start it.";
  $("idList").innerHTML=ideas.length?ideas.map(x=>'<div class="ichip" draggable="'+(!readOnly)+'" data-idea="'+esc(x.id)+'" tabindex="0" role="button" title="Open idea"><span class="pn">'+esc(x.title)+'</span>'+(x.notes.trim()?'<span class="pc">notes</span>':"")+'</div>').join(""):'<div class="empty">None yet.</div>';
}
async function addIdea(){
  if(!db||readOnly) return;
  const title=$("idText").value.trim(); if(!title){ $("idText").focus(); return }
  try{ await db.collection("ideas").add({title,notes:"",by:myId||"",at:Date.now()}); $("idText").value="" }
  catch(e){ writeErr(e,"ideas") }
}
let ideaOpen=null;
function openIdea(id){
  const x=ideas.find(i=>i.id===id); if(!x) return;
  ideaOpen=id; $("ideaTitle").value=x.title; $("ideaNotes").value=x.notes;
  $("ideaDel").textContent="Delete"; $("ideaDel").dataset.armed=""; $("ideaDel").hidden=readOnly; $("ideaStart").hidden=readOnly;
  $("ideaDlg").showModal();
}
async function keepIdea(){
  const x=ideas.find(i=>i.id===ideaOpen); if(!x||readOnly||!db) return x;
  const title=$("ideaTitle").value.trim()||x.title, notes=$("ideaNotes").value;
  if(title!==x.title||notes!==x.notes){ try{ await db.collection("ideas").doc(x.id).update({title,notes}) }catch(e){ writeErr(e,"ideas") } }
  return {...x,title,notes};
}
/* Start: the normal new-item form, filled in from the idea. The idea leaves the list once that item is saved. */
function startIdea(x,date){
  openItem(null,date||"");
  $("fTitle").value=x.title; $("fNotes").value=x.notes; if(x.notes.trim()) $("fMore").open=true;
  ideaFrom=x.id;
  if(!date) setTimeout(()=>{ $("fDate").focus() },60);
  toast(date?"Check the details, then Save. It gets its code then.":"Pick a date, then Save. It gets its code then.");
}
if($("ideas")&&$("ideaDlg")){
$("idAdd").onclick=addIdea;
$("idText").addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); addIdea() } });
$("idList").addEventListener("click",e=>{ const c=e.target.closest("[data-idea]"); if(c) openIdea(c.dataset.idea) });
$("idList").addEventListener("keydown",e=>{ if(e.key==="Enter"&&e.target.dataset.idea) openIdea(e.target.dataset.idea) });
$("ideaClose").onclick=async()=>{ await keepIdea(); $("ideaDlg").close() };
$("ideaForm").addEventListener("submit",async e=>{ e.preventDefault(); if(readOnly) return; const x=await keepIdea(); $("ideaDlg").close(); if(x) startIdea(x,"") });
$("ideaDel").onclick=async()=>{
  const b=$("ideaDel");
  if(!b.dataset.armed){ b.dataset.armed="1"; b.textContent="Tap again to delete"; return }
  try{ await db.collection("ideas").doc(ideaOpen).delete(); $("ideaDlg").close(); toast("Idea deleted.") }catch(e){ writeErr(e,"ideas") }
};
$("ideaDlg").addEventListener("cancel",()=>{ keepIdea() });
}
function addProductItem(name,date){
  if(!date) return;
  const id=newId();
  persist(id,{id,title:name,series:"product",status:"idea",platforms:["reel"],langs:[],kind:"",date,due:"",code:nextCode(brandsOn()&&brandF?brandF:"mll"),brand:brandsOn()&&brandF?brandF:"mll",team:isMk()?myRole():"marketing",notes:"",caption:"",product:name,approvedBy:"",approvedAt:0,postedAt:0,createdBy:myId||"",created:Date.now()});
  toast("Planned "+name+" on "+shortDate(date)+".");
}

/* Events */
$("prev").onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()-1,1);render()};
$("next").onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()+1,1);render()};
$("todayBtn").onclick=()=>{cursor=new Date(now.getFullYear(),now.getMonth(),1);render()};
$("newBtn").onclick=()=>openItem(null,"");
$("vHome").onclick=()=>{location.hash="home"};
$("vCal").onclick=()=>{location.hash="calendar"};
$("vRev").onclick=()=>{ $("desk").classList.remove("phone-detail"); location.hash="review" };
$("dBack").onclick=()=>{ $("desk").classList.remove("phone-detail"); window.scrollTo(0,0) };
$("vPipe").onclick=()=>{location.hash="pipeline"};
$("vTask").onclick=()=>{location.hash="tasks"};
$("vShoot").onclick=()=>{location.hash="shoots"};
$("vEdit").onclick=()=>{location.hash="edit"};
$("vPosted").onclick=()=>{location.hash="posted"};
/* The Posted page (posted.js) reads the studio's data through this; it changes nothing. */
window.gzPostedCtx=()=>({items,stats,jobs,sMap,LANGS,fmtN,esc,db,myId,mode,openItem:id=>{ openItem(id); setTab("publish") },
  // The picture for a post: its cover photo, else the first picture of the posted version (picture posts)
  coverOf:it=>{ if(it.cover&&it.cover.id) return it.cover.id; const vs=vFor(it.id), v=vs.find(x=>it.submittedV&&x.n===it.submittedV)||vs[0];
    const f=v&&(v.files||[]).find(x=>String(x.type||"").startsWith("image/")); return f?f.id:"" }});
window.addEventListener("hashchange",()=>{ const h=hashView(); view=h.v; if(h.v==="review"&&h.a){ wantSel=h.a; selId=null; $("desk").classList.toggle("phone-detail",narrow.matches) } render(); window.scrollTo(0,0) });
narrow.addEventListener("change",render);
$("main").addEventListener("input",e=>{ if(e.target.id==="plQ"){ pipe.q=e.target.value; renderPipeList() } });
$("main").addEventListener("change",e=>{ if(e.target.id==="plStage"){ pipe.stage=e.target.value; savePipe(); renderPipeList() } });
$("filters").addEventListener("click",e=>{const b=e.target.closest(".fchip"); if(!b) return; const s=b.dataset.series; filters.has(s)?filters.delete(s):filters.add(s); render()});
$("main").addEventListener("click",e=>{
  const pg=e.target.closest("[data-pg]"); if(pg){ const k=pg.dataset.pg; pipeOpen.has(k)?pipeOpen.delete(k):pipeOpen.add(k); renderColumns(STATUSES); return }
  const pm=e.target.closest("[data-pm]"); if(pm){ pipe.mode=pm.dataset.pm; savePipe(); $("plBar").remove(); renderPipeline(); return }
  const ps=e.target.closest("[data-ps]"); if(ps){ const k=ps.dataset.ps; if(pipe.sort===k) pipe.dir=-pipe.dir; else { pipe.sort=k; pipe.dir=1 } savePipe(); renderPipeList(); return }
  const pl=e.target.closest("[data-pl]"); if(pl){ const id=pl.dataset.pl, it=items.get(id);
    if(it&&!fileLink(it)&&!postLinks(it).length&&it.status!=="posted"&&!stats[id]){ pipe.menu=null; openItem(id); return }
    pipe.menu=pipe.menu===id?null:id; renderPipeList(); return }
  const cpy=e.target.closest(".plmenu [data-copy]"); if(cpy){ copyText(cpy.dataset.copy); return }
  const pr=e.target.closest("[data-open]"); if(pr){ pipe.menu=null; openItem(pr.dataset.open); return }
  if(e.target.closest(".shootchip")){ location.hash="shoots"; return }
  const c=e.target.closest(".chip"); if(c){openItem(c.dataset.id);return}
  const cell=e.target.closest(".cell"); if(cell&&!readOnly) openItem(null,cell.dataset.date);
});
document.querySelector(".tabs").addEventListener("click",e=>{
  const b=e.target.closest("button[data-tab]"); if(!b) return;
  if(b.dataset.tab==="video"){ if(!editingId){ toast("Save it first, then add videos and feedback in Review."); return } const id=editingId; $("dlg").close(); goReview(id); return }
  setTab(b.dataset.tab);
});
$("fSeries").onchange=tint;
$("fClearDate").onclick=()=>{$("fDate").value=""};
$("fClearDue").onclick=()=>{$("fDue").value=""};
$("fCancel").onclick=()=>$("dlg").close();
$("fSave").onclick=()=>saveItem(true);
$("fTitle").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();saveItem(true)}});
$("fDelete").onclick=()=>{
  const b=$("fDelete");
  if(!b.dataset.armed){b.dataset.armed="1";b.textContent="Tap again to delete";return}
  const id=editingId; $("dlg").close(); if(selId===id) selId=null; persist(id,null); toast("Deleted.");
  if(db){ vFor(id).forEach(v=>db.collection("versions").doc(v.id).delete().catch(()=>{})); fbFor(id).forEach(f=>db.collection("feedback").doc(f.id).delete().catch(()=>{})) }
};
$("dlg").addEventListener("click",e=>{
  if(e.target===$("dlg")){ $("dlg").close(); return }
  const cp=e.target.closest("[data-copy]"); if(cp){ copyText(cp.dataset.copy); return }
  const a=e.target.closest("[data-act]");
  if(a&&a.dataset.act==="posted"&&editingId){ setStatusFor(editingId,"posted",true); toast("Marked as posted."); }
});
$("desk").addEventListener("click",e=>{
  const c=e.target.closest(".chip");
  if(c){ selId=c.dataset.id; render();
    if(narrow.matches){ $("desk").classList.add("phone-detail"); window.scrollTo(0,0) }   /* phone: list → full-screen video */
    else if(window.matchMedia("(max-width: 860px)").matches) $("detail").scrollIntoView({block:"start"});
    return }
  const cp=e.target.closest("[data-copy]"); if(cp){ copyText(cp.dataset.copy); return }
  const ib=e.target.closest("[data-inb]");
  if(ib){
    const card=ib.closest(".inb"), xid=card.dataset.id;
    if(ib.dataset.inb==="add"){ const v=card.querySelector("select").value; if(!v){ toast("Pick which content this video belongs to."); card.querySelector("select").focus(); return } assignInbox(xid,v); return }
    if(!ib.dataset.armed){ ib.dataset.armed="1"; ib.textContent="Tap again to remove"; return }
    const x=inbox.find(v=>v.id===xid);
    db&&db.collection("inbox").doc(xid).delete().then(()=>{ toast("Removed. The file stays in Checking."); if(assets&&x&&x.asset) assets.delete(x.asset).catch(()=>{}) }).catch(err=>writeErr(err,"this video"));
    return;
  }
  const cp2=e.target.closest("[data-cap]"); if(cp2){ captureFrame(cp2); return }
  const ce=e.target.closest("[data-cover-edit]"); if(ce){ openItem(ce.dataset.coverEdit); setTab("publish"); return }
  const ib2=e.target.closest("[data-img]");
  if(ib2&&selId){ const v=vFor(selId).find(x=>x.n===Number(ib2.dataset.v))||vFor(selId)[0]; const f=v&&(v.files||[]).filter(x=>x.type.startsWith("image/"))[Number(ib2.dataset.img)-1]; if(f) openLb("/_blob/"+f.id,f.name); else toast("That image isn’t in this version any more."); return }
  const ts=e.target.closest(".ts"); if(ts){ seek(Number(ts.dataset.t),ts); return }
  const mkb=e.target.closest("[data-mk]"); if(mkb){ const f=pending.fb[Number(mkb.dataset.mk)]; if(f) markInto(f,f.name,f); return }
  const rm=e.target.closest("[data-rm]"); if(rm){ const [k,i]=rm.dataset.rm.split(":"); pending[k].splice(Number(i),1); renderPending(k); return }
  const id=selId; if(!id) return;
  const a=e.target.closest("[data-act]");
  if(a){
    const act=a.dataset.act;
    if(["approve","changes","reopen","gopub","undone","hqok","hqno","unhq","tohq"].includes(act)&&isCr()){ toast("Only the team that asked for it can do that."); return }
    if(act==="submit"&&isMk()){ toast("The content team sends videos for review."); return }
    if(act==="submit"){ setStatusFor(id,"review"); toast("Sent for review. "+(TEAMS[(items.get(id)||{}).team]||"Marketing")+(((items.get(id)||{}).team==="both")?" get":" gets")+" a notification."); }
    else if(act==="approve"){ const to=approveTo(items.get(id)), dz=to!=="approved"; setStatusFor(id,"approved");
      toast((to==="hq"?"Approved. Now it waits for MLL HQ":"Approved")+". The "+(dz||(items.get(id)||{}).type==="design"?"pictures move":"file moves")+" to "+approveRel(items.get(id)||{}).split("/").pop()+" shortly."); }
    else if(act==="hqok"){ hqDecide(id,true); }
    else if(act==="hqno"){
      if(!fbFor(id).filter(f=>!f.done).length){ toast("Write what MLL HQ wants changed in Feedback first."); $("fbText").focus(); return }
      hqDecide(id,false);
    }
    else if(act==="unhq"){ hqDecide(id,null); }
    else if(act==="tohq"){ sendToHQ(id); }
    else if(act==="undone"){ reopenDone(id); }
    else if(act==="changes"){
      if(!fbFor(id).filter(f=>!f.done).length){ toast("Write what needs to change in Feedback first."); $("fbText").focus(); return }
      setStatusFor(id,"changes"); toast("Sent back for changes.");
    }
    else if(act==="reopen"){ setStatusFor(id,"edit"); }
    else if(act==="gopub"){ openItem(id); setTab("publish"); }
    return;
  }
  const fb=e.target.closest("[data-fb]");
  if(fb&&db){
    const fid=fb.closest(".fb").dataset.id, f=feedback.find(x=>x.id===fid); if(!f) return;
    const ref=db.collection("feedback").doc(fid);
    (async()=>{ try{
      if(fb.dataset.fb==="done") await ref.update({done:!f.done});
      else{ if(!fb.dataset.armed){fb.dataset.armed="1";fb.textContent="Tap again to delete";return} await ref.delete() }
    }catch(err){ writeErr(err,"feedback") } })();
  }
});
$("dEdit").onclick=()=>{ if(selId) openItem(selId) };
$("queue").addEventListener("click",e=>{ const b=e.target.closest("[data-qg]"); if(!b) return; qOpen=qOpen===b.dataset.qg?null:b.dataset.qg; renderDesk() });
function setFbTime(sec){
  const now=fmtSec(sec);
  if(!$("fbAt").value.trim()||$("fbTo").value.trim()) { $("fbAt").value=now; $("fbTo").value=""; }
  else if(parseTime($("fbAt").value)<Math.floor(sec)) $("fbTo").value=now;
  else { $("fbAt").value=now; $("fbTo").value=""; }
}
$("fbTime").onclick=()=>{
  const v=$("vLatest").querySelector("video");
  if(!v){ toast("There’s no preview video to take the time from. Type it in, e.g. 0:05."); $("fbAt").focus(); return }
  setFbTime(v.currentTime); $("fbText").focus();
};
async function captureFrame(btn){
  const v=btn.closest(".ver")&&btn.closest(".ver").querySelector("video");
  if(!v||!v.videoWidth){ toast("Play the video first, then pause where you want the frame."); return }
  if(!assets){ toast("You can’t attach files here."); return }
  v.pause();
  const t=v.currentTime, c=document.createElement("canvas");
  const scale=Math.min(1,1280/Math.max(v.videoWidth,v.videoHeight));
  c.width=Math.round(v.videoWidth*scale); c.height=Math.round(v.videoHeight*scale);
  try{
    c.getContext("2d").drawImage(v,0,0,c.width,c.height);
    const blob=await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error("empty")),"image/jpeg",0.88));
    const name="frame "+fmtSec(t).replace(":","m")+"s.jpg";
    if($("mkDlg")){ if(!await markInto(blob,name)) return }
    else addPending("fb",[new File([blob],name,{type:"image/jpeg"})]);
    setFbTime(t);
    $("fbForm").scrollIntoView({block:"nearest"}); $("fbText").focus();
    toast("Frame at "+fmtSec(t)+" added. Write what to change, then post.");
  }catch(e){ toast("Couldn’t capture this video. Take a screenshot and paste it into the feedback box instead.") }
}
/* Mark up a picture before it goes into feedback: box, circle, arrow, pen.
   The clean picture and the shapes stay on the pending file, so tapping the pen again lets you change them. */
const MK_KEY="gearizo-mk-v1", MK_HINT={rect:"Drag on the picture to draw a box",oval:"Drag on the picture to draw a circle",arrow:"Drag towards the spot to draw an arrow",pen:"Draw on the picture",text:"Tap the picture to type · drag text to move it · tap it to change it"};
let mk=null, mkTool="rect", mkCol="#FF3B30";
try{ const s=JSON.parse(localStorage.getItem(MK_KEY)||"{}"); if(MK_HINT[s.t]) mkTool=s.t; if(/^#[0-9A-F]{6}$/.test(s.c||"")) mkCol=s.c }catch(e){}
function mkSync(){
  if(!$("mkDlg")) return;
  document.querySelectorAll("#mkDlg [data-mt]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mt===mkTool)));
  document.querySelectorAll("#mkDlg [data-mc]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mc===mkCol)));
  const n=mk?mk.shapes.length:0;
  $("mkUndo").disabled=!n; $("mkHint").textContent=MK_HINT[mkTool]; $("mkHint").hidden=!(mk&&!mk.edit&&(mk.hint||!n));
  $("mkCv").style.cursor=mkTool==="text"?"text":"";
}
const MK_FONT="700 {px}px -apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Helvetica Neue',Arial,sans-serif";
// Text box in canvas pixels: top-left at s.a, font size s.f × picture width.
function mkTextBox(ctx,s,W,H){
  const fs=s.f*W, lines=String(s.s||"").split("\n"); ctx.save(); ctx.font=MK_FONT.replace("{px}",fs);
  const w=Math.max(fs*.5,...lines.map(l=>ctx.measureText(l).width)); ctx.restore();
  return {x:s.a[0]*W,y:s.a[1]*H,w,h:lines.length*fs*1.25,fs,lines};
}
const mkEdge=c=>c==="#FFFFFF"||c==="#FFD60A"?"rgba(0,0,0,.78)":"#FFFFFF";
function mkShape(ctx,s,W,H,lw){
  if(s.t==="text"){ if(!s.s) return; const b=mkTextBox(ctx,s,W,H); ctx.save(); ctx.font=MK_FONT.replace("{px}",b.fs); ctx.textBaseline="top"; ctx.lineJoin="round";
    ctx.lineWidth=Math.max(2,b.fs*.2); ctx.strokeStyle=mkEdge(s.c); ctx.fillStyle=s.c;
    b.lines.forEach((l,i)=>{ const y=b.y+i*b.fs*1.25+b.fs*.1; ctx.strokeText(l,b.x,y); ctx.fillText(l,b.x,y) }); ctx.restore(); return }
  ctx.save(); ctx.strokeStyle=ctx.fillStyle=s.c; ctx.lineWidth=lw; ctx.lineCap="round"; ctx.lineJoin="round";
  ctx.shadowColor="rgba(0,0,0,.45)"; ctx.shadowBlur=lw; ctx.beginPath();
  if(s.t==="pen"){
    if(s.p.length===1){ ctx.arc(s.p[0][0]*W,s.p[0][1]*H,lw*.8,0,Math.PI*2); ctx.fill(); ctx.restore(); return }
    s.p.forEach((q,i)=>i?ctx.lineTo(q[0]*W,q[1]*H):ctx.moveTo(q[0]*W,q[1]*H));
  }else{
    const x1=s.a[0]*W,y1=s.a[1]*H,x2=s.b[0]*W,y2=s.b[1]*H;
    if(s.t==="rect") ctx.rect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1));
    else if(s.t==="oval") ctx.ellipse((x1+x2)/2,(y1+y2)/2,Math.abs(x2-x1)/2,Math.abs(y2-y1)/2,0,0,Math.PI*2);
    else{ const ang=Math.atan2(y2-y1,x2-x1), hd=Math.min(Math.hypot(x2-x1,y2-y1)*.5,lw*5);
      ctx.moveTo(x1,y1); ctx.lineTo(x2,y2);
      ctx.moveTo(x2-hd*Math.cos(ang-.5),y2-hd*Math.sin(ang-.5)); ctx.lineTo(x2,y2); ctx.lineTo(x2-hd*Math.cos(ang+.5),y2-hd*Math.sin(ang+.5)) }
  }
  ctx.stroke(); ctx.restore();
}
function mkPaint(){
  if(!mk) return; mk.raf=0;
  const {ctx,cv,im}=mk, W=cv.width, H=cv.height;
  ctx.fillStyle="#FFFFFF"; ctx.fillRect(0,0,W,H); ctx.drawImage(im,0,0,W,H);
  mk.shapes.forEach((s,i)=>{ if(!(mk.edit&&mk.edit.i===i)) mkShape(ctx,s,W,H,mk.lw) }); if(mk.cur) mkShape(ctx,mk.cur,W,H,mk.lw);
}
const mkReq=()=>{ if(mk&&!mk.raf) mk.raf=requestAnimationFrame(mkPaint) };
function mkFinish(out){
  if(!mk) return; const m=mk; mk=null;
  if(m.raf) cancelAnimationFrame(m.raf); URL.revokeObjectURL(m.url);
  if($("mkDlg").open) $("mkDlg").close();
  m.res(out);
}
// Opens the editor on a picture (File, Blob or link). Resolves to {blob, shapes, src} or null when cancelled.
async function markUp(src,opts){
  const dlg=$("mkDlg"); if(!dlg) return null; opts=opts||{};
  if(mk) mkFinish(null);
  let blob=src;
  if(typeof src==="string"){ try{ const r=await fetch(src); if(!r.ok) throw new Error("fetch"); blob=await r.blob() }catch(e){ toast("Couldn’t open this picture. Check your connection and try again."); return null } }
  const url=URL.createObjectURL(blob);
  let im; try{ im=await new Promise((res,rej)=>{ const x=new Image(); x.onload=()=>res(x); x.onerror=rej; x.src=url }) }catch(e){ im=null }
  const w=im&&(im.naturalWidth||im.width), h=im&&(im.naturalHeight||im.height);
  if(!w||!h){ URL.revokeObjectURL(url); toast("Couldn’t open this picture."); return null }
  // Keep the picture's own pixels (long shop images stay sharp); only shrink past what a phone canvas can hold.
  const sc=Math.min(1,16000/Math.max(w,h),Math.sqrt(16e6/(w*h))), cv=$("mkCv");
  cv.width=Math.max(1,Math.round(w*sc)); cv.height=Math.max(1,Math.round(h*sc));
  return new Promise(res=>{
    const shapes=(opts.shapes||[]).map(x=>JSON.parse(JSON.stringify(x)));
    mk={im,url,blob,cv,ctx:cv.getContext("2d"),shapes,cur:null,pid:null,raf:0,edit:null,sel:-1,tdown:null,hint:!shapes.length,lw:Math.max(3,Math.round(Math.min(cv.width,cv.height)/120)),res};
    $("mkDone").textContent=opts.done||"Add to feedback";
    mkPaint(); mkSync(); if(!dlg.open) dlg.showModal(); MKZ.reset(cv.width,cv.height);
  });
}
// Marks up a picture and puts the result in the feedback attachments (replacing `prev` when re-editing).
async function markInto(src,name,prev){
  const o=prev&&prev._mk;
  const r=await markUp(o?o.src:src,{shapes:o?o.shapes:[],done:prev?"Save":"Add to feedback"});
  if(!r) return false;
  const f=new File([r.blob],String(name||"picture").replace(/\.[A-Za-z0-9]{2,5}$/,"")+".jpg",{type:"image/jpeg"});
  f._mk={src:r.src,shapes:r.shapes};
  const i=prev?pending.fb.indexOf(prev):-1;
  if(i>=0){ if(prev._u) URL.revokeObjectURL(prev._u); pending.fb[i]=f; renderPending("fb") } else addPending("fb",[f]);
  return true;
}
let MKZ=null;
if($("mkDlg")){
  const cv=$("mkCv");
  MKZ=zoomer(cv.parentElement,cv,$("mkZoom"),{draw:true});
  // Two fingers move and zoom the picture; a shape started by the first finger is dropped.
  ["pointerdown","pointermove","pointerup","pointercancel"].forEach(t=>cv.parentElement.addEventListener(t,e=>{
    const was=MKZ.busy(), ok=t==="pointerdown"?MKZ.down(e):t==="pointermove"?MKZ.move(e):MKZ.up(e);
    if(ok&&t==="pointerdown"&&mk&&mk.cur){ mk.cur=null; mk.pid=null; mkReq() }
    if(ok||was) e.stopImmediatePropagation();
  },true));
  const pt=e=>{ const r=cv.getBoundingClientRect(); return [Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))] };
  /* Text: tap empty space to type a new line of text, tap a text to change it, drag a text to move it. */
  const tx=$("mkTxt");
  const hitText=p=>{ const W=cv.width,H=cv.height,x=p[0]*W,y=p[1]*H;
    for(let i=mk.shapes.length-1;i>=0;i--){ const s=mk.shapes[i]; if(s.t!=="text") continue; const b=mkTextBox(mk.ctx,s,W,H), pad=b.fs*.3;
      if(x>=b.x-pad&&x<=b.x+b.w+pad&&y>=b.y-pad&&y<=b.y+b.h+pad) return i } return -1 };
  const txSize=()=>{ if(!mk||!mk.edit) return; const k=cv.clientWidth/cv.width, b=mkTextBox(mk.ctx,{...mk.edit,s:tx.value||" "},cv.width,cv.height);
    tx.style.fontSize=(b.fs*k)+"px"; tx.style.width=(b.w*k+b.fs*k*1.2)+"px"; tx.style.height=(b.h*k+b.fs*k*.4)+"px" };
  const txOpen=(i,p)=>{
    // New text is about 22 px tall on screen at the current zoom (never more than a quarter of the picture's width).
    const s=i>=0?mk.shapes[i]:null, fs=Math.min(cv.width/4,22*cv.width/cv.clientWidth);
    mk.edit={i,a:s?s.a.slice():[p[0],Math.max(0,p[1]-fs*.6/cv.height)],f:s?s.f:fs/cv.width,c:s?s.c:mkCol};
    tx.value=s?s.s:""; tx.style.color=mk.edit.c; tx.style.setProperty("--edge",mkEdge(mk.edit.c));
    tx.style.left=(cv.offsetLeft+mk.edit.a[0]*cv.clientWidth-4)+"px"; tx.style.top=(cv.offsetTop+mk.edit.a[1]*cv.clientHeight-2)+"px";
    tx.hidden=false; txSize(); mkReq(); mkSync(); tx.focus(); if(s) tx.select();
  };
  // Keep a text inside the picture: shift it left/up when it runs past the right or bottom edge.
  const txKeep=sh=>{ const W=cv.width,H=cv.height,b=mkTextBox(mk.ctx,sh,W,H);
    sh.a=[Math.max(0,Math.min(sh.a[0],(W-b.w-b.fs*.15)/W)),Math.max(0,Math.min(sh.a[1],(H-b.h)/H))] };
  const txClose=save=>{
    if(!mk||!mk.edit) return; const ed=mk.edit, v=tx.value.replace(/\s+$/,"").replace(/^\n+/,""); mk.edit=null; tx.hidden=true;
    if(save){ if(v){ const sh={t:"text",c:ed.c,a:ed.a,f:ed.f,s:v}; txKeep(sh); if(ed.i>=0) mk.shapes[ed.i]=sh; else { mk.shapes.push(sh); mk.hint=false } mk.sel=ed.i>=0?ed.i:mk.shapes.length-1 }
      else if(ed.i>=0){ mk.shapes.splice(ed.i,1); mk.sel=-1 } }
    mkReq(); mkSync();
  };
  tx.addEventListener("input",txSize);
  tx.addEventListener("blur",()=>txClose(true));
  tx.addEventListener("keydown",e=>{ e.stopPropagation();
    if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){ e.preventDefault(); tx.blur() }
    else if(e.key==="Escape"){ e.preventDefault(); txClose(false) } });
  $("mkDlg").addEventListener("cancel",e=>{ if(mk&&mk.edit){ e.preventDefault(); txClose(false) } });
  cv.addEventListener("pointerdown",e=>{
    if(!mk||mk.cur||MKZ.busy()||(e.pointerType==="mouse"&&e.button!==0)) return; e.preventDefault();
    try{ cv.setPointerCapture(e.pointerId) }catch(_){}
    if(mkTool==="text"){ if(mk.edit){ tx.blur(); mk.tdown=null; return } const p=pt(e), i=hitText(p); mk.sel=i;
      mk.tdown={pid:e.pointerId,p,i,a0:i>=0?mk.shapes[i].a.slice():null,moved:false}; return }
    const p=pt(e); mk.pid=e.pointerId; mk.cur=mkTool==="pen"?{t:"pen",c:mkCol,p:[p]}:{t:mkTool,c:mkCol,a:p,b:p}; mkReq();
  });
  cv.addEventListener("pointermove",e=>{
    const td=mk&&mk.tdown; if(td&&e.pointerId===td.pid){ const p=pt(e);
      if(Math.hypot((p[0]-td.p[0])*cv.clientWidth,(p[1]-td.p[1])*cv.clientHeight)>5) td.moved=true;
      if(td.i>=0&&td.moved){ const sh=mk.shapes[td.i]; sh.a=[td.a0[0]+p[0]-td.p[0],td.a0[1]+p[1]-td.p[1]]; txKeep(sh); mkReq() } return }
    if(!mk||!mk.cur||e.pointerId!==mk.pid) return; const p=pt(e), s=mk.cur;
    if(s.t==="pen"){ const q=s.p[s.p.length-1]; if(s.p.length<3000&&Math.hypot((p[0]-q[0])*cv.width,(p[1]-q[1])*cv.height)>=2) s.p.push(p) } else s.b=p;
    mkReq();
  });
  const up=e=>{
    const td=mk&&mk.tdown; if(td&&e.pointerId===td.pid){ mk.tdown=null; if(e.type==="pointerup"&&!td.moved) txOpen(td.i,td.p); return }
    if(!mk||!mk.cur||e.pointerId!==mk.pid) return; const s=mk.cur; mk.cur=null; mk.pid=null;
    const big=s.t==="pen"||Math.hypot((s.b[0]-s.a[0])*cv.width,(s.b[1]-s.a[1])*cv.height)>=mk.lw*3;
    if(e.type==="pointerup"&&big){ mk.shapes.push(s); mk.hint=false }
    mkReq(); mkSync();
  };
  cv.addEventListener("pointerup",up); cv.addEventListener("pointercancel",up);
  $("mkDlg").addEventListener("click",e=>{
    const t=e.target.closest("[data-mt]"), c=e.target.closest("[data-mc]");
    if(t){ mkTool=t.dataset.mt; if(mk){ mk.hint=true; mk.sel=-1 } }
    else if(c){ mkCol=c.dataset.mc; const s=mk&&mkTool==="text"&&mk.shapes[mk.sel]; if(s&&s.t==="text"){ s.c=mkCol; mkReq() } }
    else return;
    try{ localStorage.setItem(MK_KEY,JSON.stringify({t:mkTool,c:mkCol})) }catch(_){}
    mkSync();
  });
  $("mkDlg").addEventListener("keydown",e=>{ if(e.target===tx) return; if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==="z"){ e.preventDefault(); $("mkUndo").click() } });
  $("mkDlg").addEventListener("close",()=>{ if(mk) mkFinish(null); if(!$("mkDlg").open) MKZ.reset(0,0) });
  $("mkUndo").onclick=()=>{ if(mk&&mk.edit) txClose(false); if(mk&&mk.shapes.length){ mk.shapes.pop(); mkReq(); mkSync() } };
  $("mkCancel").onclick=()=>{ if(mk&&mk.edit){ mk.edit=null; tx.hidden=true } mkFinish(null) };
  $("mkDone").onclick=async()=>{
    if(!mk) return; if(mk.edit) txClose(true); const m=mk; m.cur=null; mkPaint();
    try{ const b=await new Promise((res,rej)=>m.cv.toBlob(x=>x?res(x):rej(new Error("empty")),"image/jpeg",0.95)); if(mk===m) mkFinish({blob:b,shapes:m.shapes,src:m.blob}) }
    catch(e){ toast("Couldn’t save the marked picture. Try again.") }
  };
}
$("fbAtt").addEventListener("change",e=>{ addPending("fb",e.target.files); e.target.value="" });
$("vAtt").addEventListener("change",e=>{ addPending("v",e.target.files); e.target.value="" });
$("fbText").addEventListener("paste",e=>{
  if(!assets) return;
  const fs=[...((e.clipboardData&&e.clipboardData.files)||[])].filter(f=>f.type.startsWith("image/"));
  if(!fs.length) return;
  e.preventDefault(); addPending("fb",fs); toast("Screenshot attached.");
});
$("vAdd").onclick=addVersion;
$("vOpen").onclick=()=>{ vOpenFor=selId; renderDesk(); $("vNote").focus() };
$("fbAdd").onclick=addFeedback;
$("copyCap").onclick=()=>{ const t=$("fCaption").value.trim(); if(!t){toast("No caption yet.");return} copyText(t) };
$("fCaption").addEventListener("blur",()=>{ if(editingId&&!readOnly){ const prev=items.get(editingId); if(prev&&prev.caption!==$("fCaption").value) persist(editingId,{...prev,caption:$("fCaption").value}) } });

/* Drag and drop */
let dragId=null, dragProduct=null, dragIdea=null;
document.addEventListener("dragstart",e=>{
  const ic=e.target.closest&&e.target.closest(".ichip");
  if(ic){ if(readOnly) return; dragIdea=ic.dataset.idea; e.dataTransfer.effectAllowed="copy"; try{e.dataTransfer.setData("text/plain",dragIdea)}catch(_){} return }
  const pc=e.target.closest&&e.target.closest(".pchip");
  if(pc){ if(readOnly) return; dragProduct=pc.dataset.name; e.dataTransfer.effectAllowed="copy"; try{e.dataTransfer.setData("text/plain",dragProduct)}catch(_){} return }
  const c=e.target.closest&&e.target.closest(".chip"); if(!c||readOnly) return;
  dragId=c.dataset.id; c.classList.add("dragging");
  e.dataTransfer.effectAllowed="move"; try{e.dataTransfer.setData("text/plain",dragId)}catch(_){}
});
document.addEventListener("dragend",()=>{dragId=null;dragProduct=null;dragIdea=null;document.querySelectorAll(".dragging,.over").forEach(el=>el.classList.remove("dragging","over"))});
const target=e=>e.target.closest&&e.target.closest(".cell,.col");
document.addEventListener("dragover",e=>{
  const t=target(e); if(!t||!(dragId||((dragProduct||dragIdea)&&t.classList.contains("cell")))) return; e.preventDefault();
  document.querySelectorAll(".over").forEach(el=>{if(el!==t)el.classList.remove("over")}); t.classList.add("over");
});
document.addEventListener("drop",e=>{
  const t=target(e); if(!t) return;
  if(dragProduct){ if(!t.classList.contains("cell")) return; e.preventDefault(); addProductItem(dragProduct,t.dataset.date); return }
  if(dragIdea){ if(!t.classList.contains("cell")) return; e.preventDefault(); const x=ideas.find(i=>i.id===dragIdea); dragIdea=null; if(x) startIdea(x,t.dataset.date); return }
  if(!dragId) return; e.preventDefault();
  const it=items.get(dragId); if(!it) return;
  const next={...it};
  if(t.classList.contains("col")){ if(it.status===t.dataset.status) return;
    if(t.dataset.status==="scheduled"){ if(isMk()&&!readOnly){ openItem(it.id); setTab("publish"); toast("Pick a time to schedule it.") } else toast("Marketing sets the posting time."); return }
    if(isCr()&&["approved","hq","posted","done"].includes(t.dataset.status)){ toast("Only the team that asked for it can approve or mark it posted."); return }
    const to=t.dataset.status==="approved"?approveTo(it):t.dataset.status; if(it.status===to) return;
    Object.assign(next,{status:to},stamp(to,it.id)); if(to==="done") next.doneFrom=it.status; }
  else { const d=t.dataset.date; if(!d||it.date===d) return; next.date=d;
    if(it.status==="scheduled"&&it.postAt){ if(!isMk()){ toast("Marketing sets the posting time."); return } const o=new Date(it.postAt), nd=parse(d); nd.setHours(o.getHours(),o.getMinutes(),0,0); Object.assign(next,{postAt:nd.getTime(),remindedAt:0,scheduledBy:myId||"",scheduledAt:Date.now()}) } }
  persist(it.id,next);
});

/* ===== Shoots: book HR for filming, see their free and busy times ===== */
const DAY_FROM=8, DAY_TO=20;                       // board shows 8am–8pm
const hrPeople=()=>Object.keys(team).filter(id=>team[id]==="hr");
const ymdOf=ms=>ymd(new Date(ms));
const hm=ms=>{ const d=new Date(ms); let h=d.getHours(); const ap=h>=12?"pm":"am"; h=h%12||12; return h+(d.getMinutes()?":"+pad(d.getMinutes()):"")+ap };
const hmParts=ms=>{ const d=new Date(ms); let h=d.getHours(); const ap=h>=12?"pm":"am"; h=h%12||12; return [h+":"+pad(d.getMinutes()),ap] };
const postWhen=ms=>{ const d=new Date(ms); return DOW[(d.getDay()+6)%7]+" "+d.getDate()+" "+MONTHS[d.getMonth()].slice(0,3)+", "+hm(ms) };
/* Marketing gets a nudge in the open app when a scheduled post is due (the server also sends a push) */
const remindedLocal=new Set();
function postWatch(){
  if(view==="home") renderHome();
  if(!isMk()||readOnly) return;
  const now=Date.now(), due=[...items.values()].filter(i=>i.status==="scheduled"&&i.postAt&&i.postAt<=now&&i.postAt>now-6*3600e3&&!remindedLocal.has(i.id+":"+i.postAt));
  due.forEach(i=>remindedLocal.add(i.id+":"+i.postAt));
  if(!due.length) return;
  const f=due[0]; chime(); catMove("hop");
  catSays("Time to post","“"+f.title+"”"+(f.platforms.length?" on "+f.platforms.map(p=>pMap[p].s).join(", "):"")+(due.length>1?" +"+(due.length-1)+" more":""),{label:"Open Publish",fn:()=>{ openItem(f.id); setTab("publish") }});
}
setInterval(postWatch,60000);
function shootWhen(x){ const d=new Date(x.start); return DOW[(d.getDay()+6)%7]+" "+d.getDate()+" "+MONTHS[d.getMonth()].slice(0,3)+", "+hm(x.start)+"–"+hm(x.end) }
const gcalUtc=ms=>new Date(ms).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
function gcalLink(x){ return "https://calendar.google.com/calendar/render?action=TEMPLATE&text="+encodeURIComponent("Gearizo shoot"+(x.title?": "+x.title:""))+"&dates="+gcalUtc(x.start)+"/"+gcalUtc(x.end)+"&details="+encodeURIComponent(x.notes||"")+"&location="+encodeURIComponent(x.location||"") }
function shootChips(ds){
  if(!isCr()) return "";
  return shoots.filter(x=>x.status!=="cancelled"&&ymdOf(x.start)===ds).sort((a,b)=>a.start-b.start).map(x=>'<button class="chip shootchip" type="button" draggable="false" title="Shoot"><span class="t">Shoot '+esc(hm(x.start))+'</span><span class="m">'+esc(x.talent.map(who).join(", ")+" · "+({proposed:"Waiting",confirmed:"Confirmed",declined:"Can’t make it"}[x.status]||""))+'</span></button>').join("");
}
/* A shoot can cover several videos. It keeps a copy of each video's script (the item's Notes) and reference
   files, because HR can't open items themselves. The hub's app refreshes that copy when a script changes. */
const shScripts=a=>Array.isArray(a)?a.filter(s=>s&&typeof s==="object").slice(0,12).map(s=>({id:String(s.id||""),title:String(s.title||"").slice(0,200),script:String(s.script||"").slice(0,20000),refs:normFiles(s.refs)})):[];
const shLabel=i=>(i.code?i.code+" ":"")+i.title;
function shScriptsFor(ids,old){ return shScripts(ids.map(id=>{ const i=items.get(id); return i?{id,title:shLabel(i),script:i.notes,refs:i.refs}:(old||[]).find(s=>s.id===id) }).filter(Boolean)) }
let shSyncT=0; const shSyncing=new Set();
function syncShootScripts(){
  if(!isCr()||previewRole||readOnly||mode!=="db"||!db||!live.items||!live.shoots) return;
  clearTimeout(shSyncT);
  shSyncT=setTimeout(()=>{
    const now=Date.now();
    shoots.filter(x=>x.items.length&&x.end>now&&["proposed","confirmed"].includes(x.status)&&!shSyncing.has(x.id)).forEach(x=>{
      const sc=shScriptsFor(x.items,x.scripts), title=sc.map(s=>s.title).join(" · ")||x.title;
      if(JSON.stringify(sc)===JSON.stringify(x.scripts)&&title===x.title) return;
      shSyncing.add(x.id);
      db.collection("shoots").doc(x.id).update({scripts:sc,title}).catch(()=>{}).finally(()=>shSyncing.delete(x.id));
    });
  },1500);
}
function shootScriptsHtml(x){
  const list=x.scripts.length?x.scripts:shScriptsFor(x.items,[]);
  if(!list.length) return "";
  return '<div class="shscripts">'+list.map(s=>(s.script||s.refs.length)?
    '<details class="shscript"><summary><span class="spill">Script</span>'+esc(s.title)+'</summary>'+(s.script?'<div class="sctext">'+esc(s.script)+'</div>':"")+attHtml(s.refs)+'</details>':
    '<div class="shscript none"><span class="spill">Script</span>'+esc(s.title)+' · not written yet</div>').join("")+'</div>';
}
function shootCard(x,forHr){
  const d=new Date(x.start), past=x.end<Date.now();
  const pill='<span class="spill '+x.status+'">'+({proposed:forHr?"Reply":"Waiting",confirmed:"Confirmed",declined:"Can’t",cancelled:"Cancelled"}[x.status])+'</span>';
  let acts="";
  if(!readOnly&&!past){
    if(forHr&&x.status==="proposed") acts='<button class="btn go sm" type="button" data-sh="confirm" data-id="'+x.id+'">Confirm</button><input type="text" data-reply="'+x.id+'" placeholder="Reason or new time (optional)" aria-label="Reason or another time (optional)"><button class="btn sm" type="button" data-sh="decline" data-id="'+x.id+'">Can’t make it</button>';
    if(!forHr&&x.status!=="cancelled") acts='<button class="btn sm" type="button" data-sh="edit" data-id="'+x.id+'">Change</button><button class="btn ghost sm danger" type="button" data-sh="cancel" data-id="'+x.id+'">Cancel</button>';
    if(forHr&&x.status==="confirmed") acts='<button class="btn sm" type="button" data-sh="undo" data-id="'+x.id+'">Can’t make it</button>';
    if(forHr&&["proposed","confirmed"].includes(x.status)) acts+='<button class="btn sm" type="button" data-sh="move" data-id="'+x.id+'">Change time</button>'+shMoveRow(x);
  }
  if(x.status==="confirmed"&&!past) acts+='<a class="btn sm" href="'+esc(gcalLink(x))+'" target="_blank" rel="noopener" title="Add to Google Calendar">+ Google Calendar</a>';
  return '<div class="shcard"><div class="when"><small>'+DOW[(d.getDay()+6)%7]+'</small>'+d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3)+'<small>'+esc(hm(x.start))+'</small></div>'+
    '<div class="what"><b>'+esc(x.title||"Shoot")+' '+pill+'</b><span>'+esc(hm(x.start)+"–"+hm(x.end))+(forHr?"":" · with "+esc(x.talent.map(who).join(", ")))+(x.location?" · "+esc(x.location):"")+'</span>'+
    (x.notes?'<span>'+esc(x.notes)+'</span>':"")+(x.movedFrom?'<span class="moved">'+(forHr?"You":esc(who(x.respondedBy)))+' changed the time · was '+esc(shootWhen({start:x.movedFrom,end:x.movedTo||x.movedFrom+(x.end-x.start)}))+'</span>':"")+(x.reply?'<span><b>'+(x.movedFrom?"Note":"Reply")+':</b> '+esc(x.reply)+'</span>':"")+'</div>'+shootScriptsHtml(x)+(acts?'<div class="acts">'+acts+'</div>':"")+'</div>';
}
/* HR can't make the asked time → they pick one that works; it's confirmed at once and the hub is told */
function shMoveRow(x){
  const d=new Date(x.start), t=ms=>pad(new Date(ms).getHours())+":"+pad(new Date(ms).getMinutes());
  return '<div class="shmove" data-move="'+x.id+'" hidden><span class="hint">A time that works for you:</span>'+
    '<input type="date" data-mv="date" aria-label="Date" value="'+ymd(d)+'"><input type="time" data-mv="from" step="900" aria-label="From" value="'+t(x.start)+'"><span>to</span><input type="time" data-mv="to" step="900" aria-label="To" value="'+t(x.end)+'">'+
    '<input type="text" data-mv="note" placeholder="Note (optional)" aria-label="Note (optional)"><button class="btn go sm" type="button" data-sh="movesave" data-id="'+x.id+'">Send new time</button></div>';
}
function dayBar(uid,day){
  const d0=new Date(day+"T00:00:00").getTime(), from=d0+DAY_FROM*3600e3, to=d0+DAY_TO*3600e3, span=to-from;
  const seg=(s,e,cls)=>{ const a=Math.max(s,from), b=Math.min(e,to); if(b<=a) return ""; return '<i class="'+cls+'" style="left:'+((a-from)/span*100).toFixed(2)+'%;width:'+((b-a)/span*100).toFixed(2)+'%"></i>' };
  return '<div class="bar" data-user="'+esc(uid)+'" data-day="'+day+'" title="Tap a time to book">'+
    avail.filter(a=>a.user===uid).map(a=>seg(a.start,a.end,"free")).join("")+
    busy.filter(b=>b.user===uid).map(b=>seg(b.start,b.end,"busy")).join("")+
    shoots.filter(x=>x.talent.includes(uid)&&["proposed","confirmed"].includes(x.status)).map(x=>seg(x.start,x.end,"sh "+x.status)).join("")+'</div>';
}
let calState=null;
async function loadCal(){ if(!window.gzCal) return; try{ await window.gzCal.ensure(); calState=(await window.gzCal.get())||{} }catch(e){ calState={error:e.message} } if(view==="shoots") renderShoots() }
function renderShoots(){
  const box=$("shoots"), now=Date.now();
  if(isHr()){
    const mine=previewRole?shoots:shoots.filter(x=>x.talent.includes(myId));
    const ask=mine.filter(x=>x.status==="proposed"&&x.end>now).sort((a,b)=>a.start-b.start);
    const up=mine.filter(x=>x.status==="confirmed"&&x.end>now).sort((a,b)=>a.start-b.start);
    if(!previewRole&&calState===null){ calState={loading:true}; loadCal() }
    const c=previewRole?{preview:true}:(calState||{});
    const mineFree=avail.filter(a=>a.user===myId&&a.end>now).sort((a,b)=>a.start-b.start);
    box.innerHTML=
      '<div class="shsec"><h2>Requests'+(ask.length?'<span class="ncount">'+ask.length+'</span>':"")+'</h2>'+(ask.length?ask.map(x=>shootCard(x,true)).join(""):'<p class="empty">None.</p>')+'</div>'+
      '<div class="shsec"><h2>Coming up</h2>'+(up.length?up.map(x=>shootCard(x,true)).join(""):'<p class="empty">None yet.</p>')+'</div>'+
      '<div class="shsec calbox"><h2>Google Calendar</h2>'+
        (c.preview?'<p class="hint">HR connects their own calendar here.</p>':c.loading?'<p class="hint">Loading…</p>':
        '<p class="calstat '+(c.error||c.holiday?"err":c.connected?"ok":"")+'">'+(c.holiday?"Wrong calendar: this is Google’s holidays calendar, not yours. Paste your own calendar’s address below.":c.error&&c.publicLink&&/404/.test(c.error)?"Not public yet. In Google Calendar → your calendar → Access permissions, tick “Make available to public” and choose “See only free/busy”.":c.error?"Couldn’t read it: "+esc(c.error):c.connected?"✓ Connected"+(c.lastSync?" · read "+esc(fmtTime(Date.parse(c.lastSync))):""):"Not connected")+'</p>'+
        '<div class="row"><input type="url" id="calUrl" placeholder="Secret iCal address" aria-label="Secret address in iCal format" autocomplete="off"><button class="btn primary sm" type="button" data-sh="calsave">'+(c.connected?"Replace link":"Connect")+'</button>'+(c.connected?'<button class="btn sm" type="button" data-sh="calsync">Read now</button><button class="btn ghost sm danger" type="button" data-sh="calremove">Disconnect</button>':"")+'</div>'+
        '<details><summary class="hint">How?</summary><ol><li>On a computer, open <b>calendar.google.com</b>.</li><li>Click ⚙ <b>Settings</b>, then your calendar’s name on the left under “Settings for my calendars”.</li><li>Scroll to <b>Integrate calendar</b> and copy <b>Secret address in iCal format</b>.</li><li>Paste it above and press Connect. You can reset that address in Google any time to cut the link.</li></ol><p class="hint"><b>No “Secret address”?</b> Company accounts often hide it. Then, on the same page, open <b>Access permissions for events</b>, tick <b>Make available to public</b> and choose <b>See only free/busy (hide details)</b>. Copy <b>Public address in iCal format</b> instead. Others then see only when you’re busy, never what.</p><p class="hint">Only start and end times are read, never titles or guests. Busy times update about every 15 minutes.</p></details>'+
        (c.feedUrl?'<details><summary class="hint">Shoots in Google Calendar automatically</summary><p class="hint">In Google Calendar choose <b>Other calendars → + → From URL</b> and paste this. Google refreshes it every few hours.</p><div class="row"><code>'+esc(c.feedUrl)+'</code><button class="btn ghost sm" type="button" data-copy="'+esc(c.feedUrl)+'">Copy</button></div></details>':""))+
      '</div>'+
      '<div class="shsec"><h2>Free times</h2>'+
        '<div class="freeform"><input type="date" id="frDate" aria-label="Date"><input type="time" id="frFrom" step="900" aria-label="From" value="10:00"><span>to</span><input type="time" id="frTo" step="900" aria-label="To" value="12:00"><button class="btn sm" type="button" data-sh="freeadd">Add</button></div>'+
        '<div class="freelist">'+mineFree.map(a=>'<div><span>'+esc(DOW[(new Date(a.start).getDay()+6)%7]+" "+new Date(a.start).getDate()+" "+MONTHS[new Date(a.start).getMonth()].slice(0,3)+", "+hm(a.start)+"–"+hm(a.end))+'</span><button class="btn ghost sm" type="button" data-sh="freedel" data-id="'+a.id+'" aria-label="Remove">×</button></div>').join("")+'</div></div>';
    return;
  }
  const people=hrPeople();
  const up=shoots.filter(x=>x.end>now-3600e3&&x.status!=="cancelled").sort((a,b)=>a.start-b.start);
  let board="";
  if(!people.length) board='<p class="empty">No HR yet. Add them in Team.</p>';
  else{
    board='<div class="blegend"><span><i style="background:color-mix(in srgb,var(--ready) 28%,#fff)"></i>Free</span><span><i style="background:repeating-linear-gradient(135deg,#D9E1DD 0 4px,#E7EDEA 4px 8px)"></i>Busy</span><span><i style="background:var(--pink)"></i>Shoot</span><span class="hint">Tap to book</span></div>'+
      '<div class="bscale"><span></span><span></span><span class="ticks">'+[8,10,12,14,16,18,20].map(h=>'<span>'+(h%12||12)+(h<12?"am":"pm")+'</span>').join("")+'</span></div><div class="board">';
    for(let i=0;i<14;i++){
      const dt=new Date(); dt.setHours(0,0,0,0); dt.setDate(dt.getDate()+i); const day=ymd(dt);
      board+='<div class="bday'+(i===0?" today":"")+'"><div class="dl">'+DOW[(dt.getDay()+6)%7]+' '+dt.getDate()+'<small>'+MONTHS[dt.getMonth()].slice(0,3)+(i===0?", today":"")+'</small></div><div class="bpeople">'+
        people.map(uid=>'<div class="bp"><span class="nm">'+esc(who(uid))+'</span>'+dayBar(uid,day)+'</div>').join("")+'</div></div>';
    }
    board+='</div>';
  }
  box.innerHTML='<div class="shhead">'+(readOnly?"":'<button class="btn primary" type="button" data-sh="book">+ Book</button>')+'</div>'+
    '<div class="shsec"><h2>Upcoming</h2>'+(up.length?up.map(x=>shootCard(x,false)).join(""):'<p class="empty">Nothing booked.</p>')+'</div>'+
    '<div class="shsec"><h2>Who’s free</h2>'+board+'</div>';
}
let editingShoot=null;
function openShoot(pre){
  pre=pre||{};
  const people=hrPeople();
  if(!people.length){ toast("Add someone with the HR role in the Team screen first."); return }
  editingShoot=pre.id||null;
  $("shH").textContent=editingShoot?"New time":"Book a shoot";
  $("shSave").textContent="Send";
  $("shWho").innerHTML=people.map(id=>'<option value="'+esc(id)+'">'+esc(who(id))+'</option>').join("");
  const ex=editingShoot?shoots.find(x=>x.id===editingShoot):null, picked=new Set(ex?ex.items:[]);
  const stage={shoot:0,script:1,idea:2}, vids=[...items.values()].filter(i=>picked.has(i.id)||(i.type!=="design"&&i.status!=="posted"))
    .sort((a,b)=>(stage[a.status]??3)-(stage[b.status]??3)||(a.code||"~").localeCompare(b.code||"~")||a.title.localeCompare(b.title));
  $("shItems").innerHTML=vids.length?vids.map(i=>'<label><input type="checkbox" value="'+esc(i.id)+'"'+(picked.has(i.id)?" checked":"")+'><span>'+esc(shLabel(i))+(i.notes.trim()?"":' <em>no script</em>')+'</span></label>').join(""):'<p class="hint">No videos to shoot yet.</p>';
  const start=ex?ex.start:pre.start||null;
  $("shWho").value=ex?ex.talent[0]:(pre.user||people[0]);
  $("shDate").value=start?ymdOf(start):(pre.day||todayStr);
  $("shStart").value=start?pad(new Date(start).getHours())+":"+pad(new Date(start).getMinutes()):"10:00";
  $("shLen").value=ex?String(Math.round((ex.end-ex.start)/60000)):"60"; if(!$("shLen").value) $("shLen").value="60";
  $("shLoc").value=ex?ex.location:""; $("shNotes").value=ex?ex.notes:"";
  shootWarn(); $("shootDlg").showModal();
}
function shootTimes(){
  const d=$("shDate").value, t=$("shStart").value; if(!d||!t) return null;
  const s=new Date(d+"T"+t+":00").getTime(); return {start:s,end:s+Number($("shLen").value||60)*60000};
}
function shootWarn(){
  const tm=shootTimes(), uid=$("shWho").value, w=$("shWarn");
  if(!tm){ w.hidden=true; return }
  const clash=busy.some(b=>b.user===uid&&b.start<tm.end&&b.end>tm.start)?"Busy on their calendar then.":
    shoots.some(x=>x.id!==editingShoot&&x.talent.includes(uid)&&["proposed","confirmed"].includes(x.status)&&x.start<tm.end&&x.end>tm.start)?"Already has a shoot then.":"";
  w.hidden=!clash; w.textContent=clash?clash+" You can still send it.":"";
}
["shWho","shDate","shStart","shLen"].forEach(k=>$(k).addEventListener("change",shootWarn));
$("shClose").onclick=()=>$("shootDlg").close();
$("shootForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const tm=shootTimes(); if(!tm){ toast("Pick a date and start time."); return }
  if(tm.end<Date.now()){ toast("That time has already passed."); return }
  const ids=[...$("shItems").querySelectorAll("input:checked")].map(c=>c.value).filter(id=>items.has(id));
  const sc=shScriptsFor(ids,[]);
  const data={talent:[$("shWho").value],item:ids[0]||"",items:ids,scripts:sc,title:sc.length?sc.map(s=>s.title).join(" · "):"Shoot",start:tm.start,end:tm.end,location:$("shLoc").value.trim(),notes:$("shNotes").value.trim(),status:"proposed",reply:"",by:myId||"",at:Date.now(),respondedBy:"",respondedAt:0};
  try{
    if(editingShoot) await db.collection("shoots").doc(editingShoot).update({start:data.start,end:data.end,item:data.item,items:data.items,scripts:data.scripts,title:data.title,location:data.location,notes:data.notes,talent:data.talent,status:"proposed",reply:"",respondedBy:"",respondedAt:0,movedFrom:0});
    else await db.collection("shoots").add(data);
    $("shootDlg").close(); toast(editingShoot?"New time sent. They’ll get a notification.":"Request sent. "+who(data.talent[0])+" gets a notification to confirm.");
  }catch(err){ writeErr(err,"the shoot") }
});
$("shoots").addEventListener("click",async e=>{
  const bar=e.target.closest(".bar");
  if(bar&&!readOnly){ const r=bar.getBoundingClientRect(); let h=DAY_FROM+(e.clientX-r.left)/r.width*(DAY_TO-DAY_FROM); h=Math.min(DAY_TO-1,Math.max(DAY_FROM,Math.round(h*2)/2));
    const s=new Date(bar.dataset.day+"T00:00:00").getTime()+h*3600e3; openShoot({user:bar.dataset.user,day:bar.dataset.day,start:s}); return }
  const b=e.target.closest("[data-sh]"); if(!b||!db) return;
  const act=b.dataset.sh, id=b.dataset.id, ref=id?db.collection(b.dataset.sh.startsWith("free")?"availability":"shoots").doc(id):null;
  try{
    if(act==="book") openShoot();
    else if(act==="edit") openShoot({id});
    else if(act==="cancel"){ if(!b.dataset.armed){ b.dataset.armed="1"; b.textContent="Tap again to cancel"; return } await ref.update({status:"cancelled"}); toast("Shoot cancelled. They’ll get a notification.") }
    else if(act==="confirm"){ await ref.update({status:"confirmed",reply:"",respondedBy:myId||"",respondedAt:Date.now(),movedFrom:0}); toast("Confirmed. Add it to your Google Calendar with the button.") }
    else if(act==="decline"||act==="undo"){ const inp=document.querySelector('[data-reply="'+id+'"]'); await ref.update({status:"declined",reply:inp?inp.value.trim().slice(0,200):"",respondedBy:myId||"",respondedAt:Date.now(),movedFrom:0}); toast("Sent. The content team will find another time.") }
    else if(act==="move"){ const row=b.closest(".shcard").querySelector(".shmove"); if(row){ row.hidden=!row.hidden; if(!row.hidden) row.querySelector('[data-mv="date"]').focus() } }
    else if(act==="movesave"){ const row=b.closest(".shmove"), x=shoots.find(s=>s.id===id), g=k=>row.querySelector('[data-mv="'+k+'"]').value;
      if(!x) return; if(!g("date")||!g("from")||!g("to")){ toast("Pick a date and times."); return }
      const s=new Date(g("date")+"T"+g("from")+":00").getTime(), en=new Date(g("date")+"T"+g("to")+":00").getTime();
      if(!(en>s)){ toast("The end time must be after the start."); return } if(en<Date.now()){ toast("That time has already passed."); return }
      if(s===x.start&&en===x.end){ toast("That’s the same time."); return }
      await ref.update({start:s,end:en,status:"confirmed",movedFrom:x.movedFrom||x.start,movedTo:x.movedFrom?x.movedTo:x.end,reply:g("note").trim().slice(0,200),respondedBy:myId||"",respondedAt:Date.now()});
      toast("New time sent. The content team gets a notification.") }
    else if(act==="freeadd"){ const d=$("frDate").value, f=$("frFrom").value, t=$("frTo").value; if(!d||!f||!t){ toast("Pick a date and times."); return }
      const s=new Date(d+"T"+f+":00").getTime(), en=new Date(d+"T"+t+":00").getTime(); if(!(en>s)){ toast("The end time must be after the start."); return }
      await db.collection("availability").add({user:myId||"",start:s,end:en}); toast("Free time added.") }
    else if(act==="freedel"){ await db.collection("availability").doc(id).delete() }
    else if(act==="calsave"){ const u=$("calUrl").value.trim(); if(!/^(https|webcal):\/\/\S+\.ics(\?|$)|^(https|webcal):\/\/calendar\.google\.com\/\S+/i.test(u)){ toast("Paste the “Secret address in iCal format” from Google Calendar settings (it ends in .ics)."); return }
      if(/(#|%23)holiday(@|%40)|group\.v\.calendar\.google\.com/i.test(decodeURIComponent(u))){ toast("That’s Google’s holidays calendar, not yours. Open your own calendar (your name) in Google Calendar settings and copy its iCal address."); return }
      b.disabled=true; b.textContent="Connecting…"; await window.gzCal.save(u); calState=await window.gzCal.get(); renderShoots(); toast(calState.error&&calState.publicLink&&/404/.test(calState.error)?"Saved, but Google says it isn’t public yet. Tick “Make available to public” → “See only free/busy”, then press Read now.":calState.error?"Couldn’t read that calendar: "+calState.error:"Connected. Your busy times are shared with the studio.") }
    else if(act==="calsync"){ b.disabled=true; b.textContent="Reading…"; await window.gzCal.sync(); calState=await window.gzCal.get(); renderShoots(); toast("Calendar read.") }
    else if(act==="calremove"){ if(!b.dataset.armed){ b.dataset.armed="1"; b.textContent="Tap again to disconnect"; return } await window.gzCal.save(""); calState=await window.gzCal.get(); renderShoots(); toast("Disconnected. Your busy times were removed.") }
  }catch(err){ b.disabled=false; if(/calsave|calsync|calremove/.test(act)) toast("Something went wrong: "+(err.message||err)); else writeErr(err,"the shoot") }
});
let seenShoots=null;
function shootWatch(){
  const ids=new Set(shoots.map(x=>x.id+":"+x.status+":"+x.start));
  if(seenShoots===null){ seenShoots=ids; return }
  const fresh=shoots.filter(x=>!seenShoots.has(x.id+":"+x.status+":"+x.start)&&x.by!==myId&&x.status==="proposed"&&x.talent.includes(myId));
  seenShoots=ids;
  const n=shoots.filter(x=>x.talent.includes(myId)&&x.status==="proposed"&&x.end>Date.now()).length;
  $("shBadge").hidden=!n||!isHr(); $("shBadge").textContent=n;
  if(fresh.length){ chime(); catMove("hop"); catSays("Shoot request",who(fresh[0].by)+" wants to film with you "+shootWhen(fresh[0])+".",{label:"Reply",fn:()=>{location.hash="shoots"}}) }
}

/* Phase 2 wiring: type fields, references, team filter, owner preview */
$("fType").addEventListener("change",typeFields);
/* Content switching a request's team: swap social platforms for Shopee/Lazada/Website and back */
$("brandSw").addEventListener("click",e=>{ const b=e.target.closest("[data-brand]"); if(!b) return;
  brandF=b.dataset.brand; try{ localStorage.setItem(BRAND_KEY,brandF) }catch(_){}
  applyPreview(); selId=null; deskFor=undefined; render() });
$("fBrand").addEventListener("change",()=>{ const br=$("fBrand").value;
  $("fPlatforms").querySelectorAll("input").forEach(i=>{ const pb=(pMap[i.value]||{}).brand; if(pb&&pb!==br) i.checked=false });
  platVis() });
$("fTeam").addEventListener("change",()=>{
  const shop=$("fTeam").value==="ecomm", boxes=[...$("fPlatforms").querySelectorAll("input")];
  if($("fTeam").value==="both"){ platVis(); return }
  if(!boxes.some(b=>b.checked&&(shop?SHOP_P.includes(b.value):!SHOP_P.includes(b.value)))) boxes.forEach(b=>{ b.checked=shop?["shopee","lazada"].includes(b.value):b.value==="reel" });
  else boxes.forEach(b=>{ if(shop?!SHOP_P.includes(b.value):SHOP_P.includes(b.value)) b.checked=false });
  platVis();
});
$("refAtt").addEventListener("change",e=>{ addPending("refs",e.target.files); e.target.value="" });
$("dlg").addEventListener("click",e=>{ const rm=e.target.closest("#refsFiles [data-rm]"); if(rm){ const [k,i]=rm.dataset.rm.split(":"); pending[k].splice(Number(i),1); renderPending(k) } });
$("teamFilter").addEventListener("click",e=>{ const b=e.target.closest("button[data-t]"); if(!b) return; teamF=b.dataset.t; selId=null; render() });
const brandsOn=()=>BRANDS_FOR_ALL||(amOwner&&!previewRole);
const brandOk=it=>brandsOn()?(!brandF||it.brand===brandF):it.brand==="mll";
function applyPreview(){
  const r=previewRole;
  if(raw.items) items=new Map([...raw.items].filter(([,it])=>(!r||(["marketing","ecomm"].includes(r)&&(it.team===r||it.team==="both")))&&brandOk(it)));
  const ok=id=>items.has(id);
  if(raw.versions) versions=r?raw.versions.filter(v=>ok(v.item)):raw.versions;
  if(raw.feedback) feedback=r?raw.feedback.filter(f=>ok(f.item)):raw.feedback;
  if(raw.tasks) tasks=r?raw.tasks.filter(t=>t.for===r):raw.tasks;
  if(raw.focus) focus=r==="hr"?[]:raw.focus;
  if(raw.inbox) inbox=r?[]:raw.inbox;
}
function setPreview(r){
  if(r&&!amOwner) return;
  if(r&&!previewRole) realRO=readOnly;
  previewRole=r||"";
  readOnly=previewRole?true:(realRO===null?readOnly:realRO);
  teamF=""; selId=null; deskFor=undefined;
  applyPreview();
  if($("roleDlg").open) $("roleDlg").close();
  if(location.hash!=="#home") location.hash="home";
  render(); window.scrollTo(0,0);
  toast(previewRole?"Previewing as "+ROLES[previewRole].name+".":"Back to your own view.");
}
$("roleDlg").addEventListener("click",e=>{ const b=e.target.closest("[data-pv]"); if(b) setPreview(b.dataset.pv) });
$("pvExit").onclick=()=>setPreview("");

/* ===== 财神庙: walk in, take incense, place it in the burner stick by stick, then draw a fortune stick or throw the moon blocks. ===== */
const TP_KEY="gearizo-temple-v1";
const TP_BLESS=["财源滚滚","生意兴隆","爆款连连","订单多多","流量暴涨","心想事成","大吉大利","招财进宝","步步高升","万事如意","一帆风顺","年年有余"];
const TP_SAYS=["发啊！","继续发片！","流量来咯！","订单来咯！","笑一笑，好运到","先去拿香来"];
// 签: [等级, 四句签诗, 解曰]
const TP_FORTUNES=[
  ["上上签",["旭日东升照海门","一帆顺水到财源","今朝拍下真心话","万户千家点赞喧"],"新片有爆的机会，照自己的想法去拍。"],
  ["上签",["春雨润田苗自青","耐心浇灌莫心惊","三旬过后看收成","满仓金谷笑盈盈"],"慢慢来，坚持一个月就会看到成果。"],
  ["中签",["云遮明月暂无光","风过云开月更亮","手中事务分轻重","先做一件再思量"],"事情有点多，先把最重要的一件做好。"],
  ["上上签",["金龙出水跃天门","四海宾朋送宝珍","贵人就在身边坐","一句提点胜千金"],"贵人就在身边，多听听同事的意见。"],
  ["上签",["良驹千里不须鞭","大路朝天自向前","莫看别家争快慢","自家节奏最安然"],"不用跟别人比快，按自己的节奏走。"],
  ["中签",["池中小鱼欲化龙","还需风雨几番浓","今时且把根基固","他日腾云万里空"],"现在先打好基础，之后自然会起飞。"],
  ["上签",["花开富贵满庭香","客似云来货满仓","只怕仓中货不够","早些备料莫慌忙"],"生意会好起来，记得提早备货。"],
  ["小吉签",["小舟过浪有波涛","稳握船舵莫心焦","风停浪静前程好","回头一笑过江桥"],"会有一点小风浪，稳住就没事。"],
  ["上上签",["九天彩凤落梧桐","喜事连连到门中","所求之事皆如意","财源滚滚似江东"],"好消息接连来，想做的事都会顺。"],
  ["中签",["十步之内有芳草","何须远处苦寻找","旧片重新剪一回","换个角度更美好"],"好点子就在手边，旧素材换个剪法也能红。"],
  ["上签",["明灯一盏照前程","众人同心事易成","今日合力搬山去","明朝平地好筑城"],"团队一起出力，大事也会变简单。"],
  ["小吉签",["天有阴晴月有圆","一时低落莫心烦","歇口热茶重出发","好运就在下一番"],"今天不顺也没关系，休息一下再出发。"]
];
const tpNum=n=>{ const d="一二三四五六七八九"; return n<10?d[n-1]:n===10?"十":"十"+d[n-11] };
// Places on the floor. x: 0 left → 1 right across the floor; z: 0 at the altar (back) → 1 at the front.
// "at" is where the thing stands, "stand" is where you stand to use it.
const TP_ST={
  altar:{at:{x:.5,z:0},stand:{x:.5,z:.07}},
  incense:{at:{x:.27,z:.3},stand:{x:.33,z:.44}},
  fortune:{at:{x:.73,z:.3},stand:{x:.67,z:.44}},
  teller:{at:{x:.4,z:.76},stand:{x:.42,z:.93}}
};
const TP_EL={incense:'[data-go="incense"]',fortune:'[data-go="fortune"]',teller:'[data-go="teller"]'};
const TP_ZOD=[["鼠","🐭"],["牛","🐮"],["虎","🐯"],["兔","🐰"],["龙","🐲"],["蛇","🐍"],["马","🐴"],["羊","🐑"],["猴","🐵"],["鸡","🐔"],["狗","🐶"],["猪","🐷"]];
const TP_YI=["拍新片","剪片","发帖","写脚本","整理素材","回复留言","拍产品照","约拍摄","开会讨论","试新剪法","早点下班","喝杯咖啡"];
const TP_JI=["熬夜剪片","临时改脚本","拖延","乱花钱","跟人吵架","忘记备份","发错文案","空腹开会","删素材","迟到"];
const TP_COLORS=[["红色","#E0262B"],["金色","#E2AC3F"],["粉色","#EC4E8E"],["绿色","#2E8C7A"],["蓝色","#3A6FD8"],["白色","#FFFFFF"],["黑色","#1C1C1E"],["紫色","#8A4FD8"],["橙色","#F08A24"]];
const TP_TALK={5:["今天财星高照，想做的事放胆去做！","贵人运旺，多跟同事聊聊，有惊喜。"],4:["运势不错，按计划走就会顺。","今天适合推进新点子，别犹豫。"],3:["平平稳稳，好运慢慢来。","先把手上的事做好，下午更顺。"],2:["今天低调一点，多休息，明天更好。","小心细节，发帖前多看一眼。"]};
const TP_TUBE='<svg viewBox="0 0 110 150" aria-hidden="true"><g stroke="#7A5A22" stroke-width="1.2" fill="#E8C98A"><rect x="34" y="14" width="5" height="60" transform="rotate(-12 36 74)"/><rect x="44" y="6" width="5" height="68" transform="rotate(-4 46 74)"/><rect x="53" y="2" width="5" height="72"/><rect x="62" y="6" width="5" height="68" transform="rotate(5 64 74)"/><rect x="71" y="12" width="5" height="62" transform="rotate(13 73 74)"/></g><g fill="#C8282E"><rect x="33" y="14" width="5" height="6" transform="rotate(-12 36 74)"/><rect x="53" y="2" width="5" height="6"/><rect x="71" y="12" width="5" height="6" transform="rotate(13 73 74)"/></g><defs><linearGradient id="tpBam" x1="0" x2="1"><stop offset="0" stop-color="#A9822F"/><stop offset=".45" stop-color="#E9C77E"/><stop offset="1" stop-color="#9C7428"/></linearGradient></defs><rect x="24" y="52" width="62" height="94" rx="9" fill="url(#tpBam)" stroke="#5E4212" stroke-width="2"/><path d="M24 72h62M24 128h62" stroke="#7A5A22" stroke-width="2"/><rect x="24" y="86" width="62" height="28" fill="#C8282E"/><text x="55" y="107" font-size="20" text-anchor="middle" fill="#FFD66B" font-weight="900" font-family="\'Songti SC\',\'STSong\',serif">签</text></svg>';
const TP_JIAO='<svg viewBox="0 0 80 44" aria-hidden="true"><g class="f-round"><path d="M4 36Q40-16 76 36Q40 32 4 36Z" fill="#A3141A" stroke="#4A070A" stroke-width="1.5"/><path d="M16 25Q36 8 56 15" stroke="rgba(255,255,255,.35)" stroke-width="4" fill="none" stroke-linecap="round"/></g><g class="f-flat"><path d="M4 36Q40-16 76 36Q40 32 4 36Z" fill="#E4533F" stroke="#4A070A" stroke-width="1.5"/><path d="M9 32Q40 23 71 32" stroke="#8E1A1C" stroke-width="2" fill="none"/><path d="M18 26Q40 13 62 26M27 20Q40 12 53 20" stroke="rgba(110,15,15,.4)" stroke-width="1.5" fill="none"/></g></svg>';
let tp={snd:true,n:0,zod:-1,bday:"",fs:""};
try{ const v=JSON.parse(localStorage.getItem(TP_KEY)||"{}"); if(typeof v.snd==="boolean") tp.snd=v.snd; if(Number(v.n)>0) tp.n=Math.floor(Number(v.n)); if(Number.isInteger(v.zod)&&v.zod>=0&&v.zod<12) tp.zod=v.zod; if(/^\d{4}-\d{2}-\d{2}$/.test(v.bday||"")) tp.bday=v.bday; if(typeof v.fs==="string") tp.fs=v.fs }catch(e){}
const tpSave=()=>{ try{ localStorage.setItem(TP_KEY,JSON.stringify(tp)) }catch(e){} };
let tpLast=-1, tpTimers=[], tpAudio=null, tpSayT=0, tpDraw={n:0,tries:0};
const pl={x:.64,z:.98,keys:new Set(),target:null,then:null,raf:0,last:0,face:false,hold:false,left:0,offered:false,busy:false,moved:false,uiKey:""};
const PL_START={x:.64,z:.98,keys:new Set(),target:null,then:null,raf:0,last:0,face:false,hold:false,left:0,offered:false,busy:false,moved:false,uiKey:""};
const tpLater=(fn,ms)=>{ tpTimers.push(setTimeout(fn,ms)) };
const tpRestart=(el,cls)=>{ el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls) };
const tpLive=t=>{ $("tpLive").textContent=t };
function tpSound(kind){
  if(!tp.snd) return;
  try{
    const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
    tpAudio=tpAudio||new AC(); if(tpAudio.state==="suspended") tpAudio.resume();
    const t0=tpAudio.currentTime, out=tpAudio.createGain(); out.gain.value=.18; out.connect(tpAudio.destination);
    const note=(f,a,d,at,type)=>{ const o=tpAudio.createOscillator(), g=tpAudio.createGain(), st=t0+(at||0);
      o.type=type||"sine"; o.frequency.value=f; g.gain.setValueAtTime(.0001,st); g.gain.exponentialRampToValueAtTime(a,st+.008); g.gain.exponentialRampToValueAtTime(.0001,st+d);
      o.connect(g); g.connect(out); o.start(st); o.stop(st+d+.05) };
    if(kind==="bell"){ note(392,1,3); note(392*2.76,.35,1.6); note(392*5.4,.14,.8); note(196,.3,2.2) }
    else if(kind==="door"){ note(110,.9,.45); note(150,.5,.35,.14) }
    else if(kind==="coins"){ [0,.09,.18,.3,.42,.55,.7,.86].forEach((at,i)=>{ note(1760+(i*317)%900,.5,.35,at+.15); note(2637,.22,.25,at+.17) }) }
    else if(kind==="clack"){ note(330,.8,.09,0,"triangle"); note(250,.7,.12,.11,"triangle") }
    else if(kind==="rattle"){ for(let i=0;i<12;i++) note(900+(i*173)%700,.35,.05,i*.11,"triangle") }
    else note(988,.5,.4);
  }catch(e){}
}
function tpPaintSnd(){ const b=$("tpSnd"); b.setAttribute("aria-pressed",String(tp.snd)); b.setAttribute("aria-label",tp.snd?"声音开着，点一下静音":"声音关了，点一下打开"); b.title=tp.snd?"声音开":"声音关" }

/* walking on a 2.5D floor: things further back are higher up, smaller and drawn behind */
let tpGeo=null;
function tpMeasure(){
  const box=$("tpIn"), W=box.clientWidth||1, H=box.clientHeight||1, ui=document.querySelector("#tpIn .tp-ui");
  const top=H*.54+4, bottom=Math.max(top+60,(ui?ui.offsetTop:H-110)+2);
  tpGeo={W,H,top,bottom,bw:W*.62,fw:W*.98};
}
function tpPos(x,z){
  const g=tpGeo, w=g.bw+(g.fw-g.bw)*z, cam=pl.x-.5;
  return {sx:g.W/2+(x-.5)*w-cam*(8+30*z), sy:g.top+(g.bottom-g.top)*z, sc:.58+.5*z, zi:10+Math.round(z*100)};
}
function tpPlace(el,x,z){ if(!el) return; const p=tpPos(x,z); el.style.setProperty("--sx",p.sx.toFixed(1)+"px"); el.style.setProperty("--sy",p.sy.toFixed(1)+"px"); el.style.setProperty("--sc",p.sc.toFixed(3)); el.style.setProperty("--zi",p.zi) }
function plPaint(){
  if(!tpGeo) tpMeasure();
  $("tpIn").style.setProperty("--cx",(pl.x-.5).toFixed(3));
  tpPlace($("tpMe"),pl.x,pl.z);
  for(const k in TP_EL) tpPlace(document.querySelector("#tpIn "+TP_EL[k]),TP_ST[k].at.x,TP_ST[k].at.z);
}
function tpFloorPoint(cx,cy){   // a tap on the screen → a point on the floor
  const g=tpGeo, r=$("tpIn").getBoundingClientRect(), px=cx-r.left, py=cy-r.top;
  const z=Math.min(1,Math.max(0,(py-g.top)/(g.bottom-g.top))), w=g.bw+(g.fw-g.bw)*z;
  const x=(px+(pl.x-.5)*(8+30*z)-g.W/2)/w+.5;
  return {x:Math.min(.96,Math.max(.04,x)),z};
}
function plNear(){
  let best=null, bd=.11;
  for(const k in TP_ST){ const s=TP_ST[k].stand, d=Math.hypot(pl.x-s.x,(pl.z-s.z)*.8); if(d<bd){ bd=d; best=k } }
  return best;
}
function plStep(t){
  pl.raf=0; if(!tpGeo) tpMeasure();
  const dt=pl.last?Math.min(.05,(t-pl.last)/1000):0; pl.last=t;
  const g=tpGeo, pxW=g.fw, pxD=Math.max(40,g.bottom-g.top), speed=Math.max(150,Math.min(260,g.W*.28));
  let ux=0, uz=0, dist=Infinity, arrived=false;
  if(pl.keys.size){ ux=(pl.keys.has("r")?1:0)-(pl.keys.has("l")?1:0); uz=(pl.keys.has("d")?1:0)-(pl.keys.has("u")?1:0); const n=Math.hypot(ux,uz); if(n){ ux/=n; uz/=n } }
  else if(pl.target){ const dx=(pl.target.x-pl.x)*pxW, dz=(pl.target.z-pl.z)*pxD; dist=Math.hypot(dx,dz); if(dist<1.5){ pl.x=pl.target.x; pl.z=pl.target.z; pl.target=null; arrived=true } else { ux=dx/dist; uz=dz/dist } }
  if(ux||uz){
    const step=speed*dt;
    if(!pl.keys.size&&pl.target&&step>=dist){ pl.x=pl.target.x; pl.z=pl.target.z; pl.target=null; arrived=true }
    else { pl.x=Math.min(.96,Math.max(.04,pl.x+ux*step/pxW)); pl.z=Math.min(1,Math.max(0,pl.z+uz*step/pxD)) }
    if(Math.abs(uz)>Math.abs(ux)*.6) pl.face=uz>0;
  }
  const el=$("tpMe"), moving=(ux||uz)&&!arrived;
  el.classList.toggle("walk",!!moving); el.classList.toggle("face",pl.face);
  if(Math.abs(ux)>.2) el.classList.toggle("left",ux<0);
  plPaint(); tpUi();
  if(arrived&&pl.then){ const fn=pl.then; pl.then=null; fn() }
  if(pl.keys.size||pl.target) pl.raf=requestAnimationFrame(plStep); else pl.last=0;
}
function plGo(){ pl.moved=true; if(!pl.raf){ pl.last=0; pl.raf=requestAnimationFrame(plStep) } }
function walkTo(pt,then){ if(!tpFree()) return; pl.keys.clear(); pl.target={x:Math.min(.96,Math.max(.04,pt.x)),z:Math.min(1,Math.max(0,pt.z))}; pl.then=then||null; plGo() }
function goStation(k,then){ const s=TP_ST[k].stand; walkTo(s,()=>{ pl.face=k==="teller"?false:false; $("tpMe").classList.toggle("face",pl.face); if(then) then() }) }
const tpFree=()=>$("temple").classList.contains("inside")&&$("tpEv").hidden&&$("tpBless").hidden&&!pl.busy;
const canOffer=()=>pl.hold&&pl.left>0&&plNear()==="altar";

/* what you can do where you stand */
function tpUi(){
  const st=plNear(); let hint="", acts=[];
  if(st==="incense"){ if(pl.hold) hint="香拿好了，去中间供桌上香 →"; else acts=[["take","🔥 拿香"]] }
  else if(st==="altar"){ if(pl.hold) hint="点香炉上香，手上还有 "+pl.left+" 支"; else hint=pl.offered?"香上好了，去右边求签 →":"← 先去左边拿香" }
  else if(st==="fortune"){ acts=pl.offered?[["draw","🎋 求签"],["ask","🌙 掷筊问事"]]:[["ask","🌙 掷筊问事"]]; if(!pl.offered) hint="上了香才能求签" }
  else if(st==="teller"){ acts=[["luck","📜 算命"]]; hint="算命先生：来，算一卦？" }
  else hint=pl.hold?"去供桌上香 ↑":pl.offered?"去右边求签，或找前面的算命先生":"← 去左边拿香";
  if(!pl.moved) hint+="<small>点地面或用方向键走路</small>";
  const key=st+"|"+hint+"|"+pl.busy+"|"+acts.map(a=>a.join()).join(";");
  if(key===pl.uiKey) return; pl.uiKey=key;
  $("tpHint").innerHTML=hint;
  $("tpActs").innerHTML=acts.map(a=>'<button type="button" class="tp-act" data-act="'+a[0]+'"'+(pl.busy?" disabled":"")+'>'+a[1]+'</button>').join("");
  document.querySelectorAll("#tpIn [data-go]").forEach(b=>b.classList.toggle("near",b.dataset.go===st));
  document.querySelector(".tp-burner").classList.toggle("ready",st==="altar"&&pl.hold);
}
function tpAct(k){
  if(!tpFree()) return;
  if(k==="take") takeIncense(); else if(k==="draw") drawStick(); else if(k==="ask") askBlocks(); else if(k==="luck") tellerOpen();
}
function takeIncense(){
  if(pl.hold) return;
  pl.hold=true; pl.left=3; const me=$("tpMe"); me.classList.add("holding"); me.dataset.left="3";
  $("tpGod").classList.remove("blessed"); [...$("tpSticks").children].forEach(x=>x.classList.remove("lit"));
  tpSound("ding"); tpLive("拿了三支香，去中间供桌上香"); tpUi();
}
// One tap = one stick from the hand into the burner
function offerStick(){
  if(!tpFree()||!canOffer()) return;
  pl.busy=true; pl.left--; const n=3-pl.left, me=$("tpMe");
  tpSound("bell"); if(!calmMotion.matches){ tpRestart(me,"bowing"); tpLater(()=>tpRestart($("tpGod"),"nod"),350) }
  tpLater(()=>{ me.dataset.left=String(pl.left); const st=$("tpSticks").children[n-1]; if(st) st.classList.add("lit") },calmMotion.matches?0:420);
  tpLive("上了第"+tpNum(n)+"支香");
  tpUi();
  tpLater(()=>{
    me.classList.remove("bowing"); pl.busy=false;
    if(pl.left<=0){ pl.hold=false; me.classList.remove("holding"); delete me.dataset.left; pl.offered=true; pl.busy=true; tpUi(); tpBlessed() }
    else tpUi();
  },calmMotion.matches?250:950);
}
function tpRain(){
  const kinds=["coin","coin","pao","coin","gold"]; let h="";
  for(let k=0;k<44;k++){ const t=kinds[k%kinds.length], sz=t==="pao"?18+Math.random()*8:t==="gold"?30+Math.random()*12:20+Math.random()*12;
    h+='<span class="'+t+'" style="--x:'+(Math.random()*96).toFixed(1)+'%;--s:'+sz.toFixed(0)+'px;--d:'+(1.8+Math.random()*1.6).toFixed(2)+'s;--dl:'+(Math.random()*1.3).toFixed(2)+'s;--r:'+(Math.random()*720-360).toFixed(0)+'deg"></span>' }
  $("tpRain").innerHTML=h; tpLater(()=>{ $("tpRain").innerHTML="" },4800);
}
function tpBlessed(){
  tp.n++; tpSave();
  const calm=calmMotion.matches, g=$("tpGod"); g.classList.remove("nod"); g.classList.add("blessed"); if(!calm) tpRestart(g,"jump");
  tpSound("coins"); if(!calm) tpRain();
  let i=0; do{ i=Math.floor(Math.random()*TP_BLESS.length) }while(i===tpLast&&TP_BLESS.length>1); tpLast=i;
  tpLater(()=>{
    $("tpBlessZh").textContent=TP_BLESS[i]; $("tpBlessN").textContent="第"+tp.n+"次上香";
    $("tpBless").hidden=false; $("tpAgain").focus(); pl.busy=false; pl.uiKey=""; tpUi();
    tpLive("上香完成："+TP_BLESS[i]);
  },calm?250:1400);
}

/* fortune sticks and moon blocks */
function evShow(html){ $("tpEvCard").innerHTML=html; $("tpEv").hidden=false; const b=$("tpEvCard").querySelector("button"); if(b) b.focus() }
function evClose(){ $("tpEv").hidden=true; $("tpMe").classList.remove("shaking"); pl.uiKey=""; tpUi(); const a=$("temple").classList.contains("inside")?$("tpActs").querySelector("button"):$("tpTarot"); if(a) a.focus() }
const evBtns=list=>'<div class="tp-evacts">'+list.map((b,i)=>'<button type="button" data-ev="'+b[0]+'"'+(i===0?' class="pri"':"")+'>'+b[1]+'</button>').join("")+'</div>';
function drawStick(){
  tpDraw={n:1+Math.floor(Math.random()*TP_FORTUNES.length),tries:0};
  if(!calmMotion.matches) tpRestart($("tpMe"),"shaking");
  tpSound("rattle");
  evShow('<h3>求签</h3><div class="tp-tube shaking">'+TP_TUBE+'</div><p class="tp-evt">心里想着你的问题，摇呀摇…</p>');
  tpLater(()=>{
    tpSound("clack"); const n=tpDraw.n;
    evShow('<h3>求签</h3><div class="tp-tube">'+TP_TUBE+'<span class="tp-stickout tp-zh">第'+tpNum(n)+'签</span></div><p class="tp-evt">掉出了第'+tpNum(n)+'签！<br>先掷筊问财神爷是不是这一支。</p>'+evBtns([["confirm","🌙 掷筊确认"]]));
    tpLive("掉出了第"+tpNum(n)+"签");
  },calmMotion.matches?300:1500);
}
function askBlocks(){
  evShow('<h3>掷筊问事</h3><div class="tp-blocks landed"><span class="tp-jiao a flat">'+TP_JIAO+'</span><span class="tp-jiao b">'+TP_JIAO+'</span></div><p class="tp-evt">心里默念一个「是或否」的问题，然后掷筊。</p>'+evBtns([["ask-throw","🌙 掷"],["close","算了"]]));
}
function throwBlocks(mode){
  const r=Math.random(); let res=r<.5?"sheng":r<.75?"xiao":"yin";
  if(mode==="confirm"){ tpDraw.tries++; if(tpDraw.tries>=3) res="sheng" }
  const faces=res==="sheng"?(Math.random()<.5?["flat",""]:["","flat"]):res==="xiao"?["flat","flat"]:["",""];
  const blocks=cls=>'<div class="tp-blocks '+cls+'"><span class="tp-jiao a '+faces[0]+'">'+TP_JIAO+'</span><span class="tp-jiao b '+faces[1]+'">'+TP_JIAO+'</span></div>';
  const head=mode==="confirm"?"<h3>第"+tpNum(tpDraw.n)+"签 · 掷筊确认</h3>":"<h3>掷筊问事</h3>";
  evShow(head+blocks("throwing")+'<p class="tp-evt">掷出去了…</p>');
  tpLater(()=>tpSound("clack"),calmMotion.matches?0:950);
  tpLater(()=>{
    const name={sheng:"圣杯",xiao:"笑杯",yin:"阴杯"}[res], how={sheng:"一平一凸",xiao:"两面都平",yin:"两面都凸"}[res];
    let txt, btns;
    if(mode==="confirm"){
      if(res==="sheng"){ txt="财神爷说：就是这支！"; btns=[["read","📜 看签诗"]] }
      else if(res==="xiao"){ txt="财神爷笑了，还没决定，再掷一次。"; btns=[["confirm","🌙 再掷一次"]] }
      else { txt="不是这一支，重新求签吧。"; btns=[["draw","🎋 重新求签"]] }
    }else{
      txt=res==="sheng"?"是，可以！":res==="xiao"?"财神爷笑而不答，换个问法再问。":"不行，或者时机未到。";
      btns=[["ask","🌙 再问一个"],["close","好"]];
    }
    evShow(head+blocks("landed")+'<b class="tp-evres tp-zh">'+name+'</b><p class="tp-evt" style="margin-top:0;font-size:13px;opacity:.85">'+how+'</p><p class="tp-evt">'+txt+'</p>'+evBtns(btns));
    tpLive(name+"，"+txt);
  },calmMotion.matches?200:1250);
}
function showFortune(){
  const n=tpDraw.n, f=TP_FORTUNES[n-1];
  evShow('<div class="tp-fortune"><small>第'+tpNum(n)+'签</small><b class="tp-lvl tp-zh">'+f[0]+'</b><div class="tp-poem tp-zh">'+f[1].map(l=>'<span>'+l+'</span>').join("")+'</div><p class="tp-jie"><b class="tp-zh">解曰</b>'+f[2]+'</p></div>'+evBtns([["close","好"],["draw","🎋 再求一支"]]));
  if(f[0]==="上上签"){ tpSound("coins"); if(!calmMotion.matches) tpRain() }
  tpLive("第"+tpNum(n)+"签，"+f[0]+"。"+f[2]);
}

/* the fortune teller: today's luck for your zodiac sign, the same all day */
function tpRng(seed){ let h=2166136261; for(const c of seed){ h^=c.charCodeAt(0); h=Math.imul(h,16777619) } return ()=>{ h+=0x6D2B79F5; let t=h; t=Math.imul(t^t>>>15,t|1); t^=t+Math.imul(t^t>>>7,t|61); return ((t^t>>>14)>>>0)/4294967296 } }
const tpStars=n=>'<span class="tp-stars">'+"★".repeat(n)+'<i>'+"★".repeat(5-n)+'</i></span>';
const TP_MENU=[["luck","🐲","今日运势","按生肖看今天"],["ask","💬","问先生","问心里的问题"],["birth","🎂","生日运势","星座和生命灵数"],["word","🀄","抽字测运","翻一张字卡"],["fengshui","🧭","风水","看看座位方位"],["noble","🤝","今日贵人","今天找谁帮忙"],["time","⏰","发帖吉时","今天几点发"],["hit","🔥","爆款预测","下一支谁会爆"]];
const TP_WORDS=[["财","财源广进，今天谈价钱、谈合作都会顺。"],["福","福气满满，做事有人帮，记得说声谢谢。"],["顺","一路顺利，照计划走就好，不用改来改去。"],["新","宜尝试新东西：新剪法、新角度、新开头。"],["稳","稳中求进，先把基本功做好，再求快。"],["爆","有爆款的气场，大胆发，别犹豫！"],["静","静下心来，先把一件事做完再开下一件。"],["合","合作运好，多跟同事一起想点子。"],["勤","多动手多拍，勤快的一天会有收获。"],["喜","有好消息，留意留言和私讯。"],["进","进步的一天，今天学到的东西很快用得上。"],["光","灵感会闪光，想到什么马上记下来。"],["慢","慢一点没关系，细节做好比赶快更重要。"],["笑","多笑一笑，镜头前的笑容最吸人。"]];
const TP_TIMES=[["辰时","早上 8:00–9:00","早起的观众在通勤，适合轻松短片。"],["午时","中午 12:00–13:00","午饭时间大家在滑手机，适合实用小技巧。"],["酉时","傍晚 18:00–19:00","下班路上，适合有趣开场的片。"],["戌时","晚上 20:00–21:00","黄金时段，流量最旺，适合主打片。"],["亥时","晚上 21:00–22:00","睡前放松，适合开箱和 ASMR。"]];
const TP_DIRS=["东","南","西","北","东南","西南","东北","西北"];
const tpDayKey=()=>{ const d=new Date(); return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate() };
const tpMenuBtns=()=>'<div class="tp-menu">'+TP_MENU.map(m=>'<button type="button" data-tell="'+m[0]+'"><span>'+m[1]+'</span><b>'+m[2]+'</b><small>'+m[3]+'</small></button>').join("")+'</div>';
function tellerOpen(){
  evShow('<h3>算命摊</h3><p class="tp-evt">算命先生：来来来，想算什么？</p>'+tpMenuBtns()+evBtns([["close","下次再算"]]));
}
function tellerDo(k){
  if(k==="luck") return tellerZodiac();
  const r=tpRng("gz-"+k+"|"+tpDayKey()+"|"+(myId||"me")), pick=a=>a[Math.floor(r()*a.length)];
  if(k==="ask"){
    evShow('<h3>问先生</h3><p class="tp-evt">算命先生：心里有什么问题，说来听听。</p><textarea id="tpQ" class="tp-q" maxlength="80" rows="2" placeholder="例如：这支片会爆吗？"></textarea>'+evBtns([["q-go","📜 请先生回答"],["teller","算别的"]]));
    setTimeout(()=>{ const q=$("tpQ"); if(q) q.focus() },50);
    return;
  }
  if(k==="fengshui"){
    const cell=d=>'<button type="button" data-fs="'+d+'"'+(tp.fs===d?' class="on"':"")+'>'+d+'</button>';
    evShow('<h3>风水</h3><p class="tp-evt">算命先生：你的座位（办公桌）朝哪个方向？</p><div class="tp-compass">'+
      cell("西北")+cell("北")+cell("东北")+cell("西")+'<span aria-hidden="true">🧭</span>'+cell("东")+cell("西南")+cell("南")+cell("东南")+'</div><p class="tp-jie" style="margin-top:10px">不确定的话，用手机指南针看看你坐着时面对的方向。</p>'+evBtns([["teller","算别的"]]));
    return;
  }
  if(k==="birth"){
    const today=ymd(new Date());
    evShow('<h3>生日运势</h3><p class="tp-evt">报上你的出生日期，先生帮你看看。</p><input type="date" id="tpB" class="tp-q" max="'+today+'" min="1930-01-01" value="'+esc(tp.bday||"")+'" aria-label="出生日期">'+evBtns([["b-go","📜 看运势"],["teller","算别的"]]));
    return;
  }
  if(k==="word"){
    const c=TP_WORDS.slice(), three=[]; while(three.length<3) three.push(c.splice(Math.floor(Math.random()*c.length),1)[0]);
    tpWordSet=three;
    evShow('<h3>抽字测运</h3><p class="tp-evt">心里想着今天最在意的事，翻一张字卡。</p><div class="tp-cards">'+three.map((w,i)=>'<button type="button" data-card="'+i+'" aria-label="第'+(i+1)+'张字卡"><span>?</span></button>').join("")+'</div>');
    return;
  }
  if(k==="noble"){
    const ids=Object.keys(team).filter(id=>id!==myId&&names[id]).sort(), dir=pick(TP_DIRS);
    const id=ids.length?ids[Math.floor(r()*ids.length)]:null, nm=id?names[id]:"";
    evShow('<div class="tp-luck"><small>今日贵人</small><b class="tp-big tp-zh">'+(nm?esc(nm):"你自己")+'</b><p class="tp-evt">'+(nm?"今天有事找 "+esc(nm)+" 商量，会顺很多。":"今天靠自己就行，相信自己的判断。")+'</p><div class="tp-lmeta"><span>贵人方位 <b>'+dir+'</b></span></div></div>'+evBtns([["close","好"],["teller","算别的"]]));
    tpSound("ding"); tpLive("今日贵人："+(nm||"你自己")); return;
  }
  if(k==="time"){
    const t=TP_TIMES[Math.floor(tpRng("gz-time|"+tpDayKey())()*TP_TIMES.length)];
    evShow('<div class="tp-luck"><small>发帖吉时 · 今天</small><b class="tp-big tp-zh">'+t[0]+'</b><p class="tp-evt" style="font-size:18px;margin-top:4px">'+t[1]+'</p><p class="tp-jie">'+t[2]+'</p></div>'+evBtns([["close","好"],["teller","算别的"]]));
    tpSound("ding"); tpLive("今日发帖吉时："+t[0]+" "+t[1]); return;
  }
  if(k==="hit"){
    const list=[...items.values()].filter(it=>it.type!=="design"&&["edit","changes","review","approved","scheduled"].includes(it.status)).sort((a,b)=>(a.code||a.id).localeCompare(b.code||b.id));
    if(!list.length){ evShow('<div class="tp-luck"><small>爆款预测</small><p class="tp-evt">最近没有准备要发的视频，先去拍一支吧！</p></div>'+evBtns([["close","好"],["teller","算别的"]])); return }
    const it=list[Math.floor(r()*list.length)], pct=72+Math.floor(r()*27), why=pick(["开头三秒很抓人","标题有话题","画面节奏刚好","实用到想收藏","会被转发给朋友"]);
    evShow('<div class="tp-luck"><small>爆款预测 · 今天</small><b class="tp-big tp-zh">'+pct+'%</b><p class="tp-evt">'+esc((it.code?it.code+" ":"")+it.title)+'</p><p class="tp-jie"><b class="tp-zh">先生说</b>这支'+why+'，爆的机会很大！</p></div>'+evBtns([["close","好"],["teller","算别的"]]));
    tpSound("coins"); tpLive("爆款预测："+(it.code||"")+" "+it.title+" "+pct+"%");
  }
}
// 问先生: the answer depends on what the question is about, and stays the same for that question all day
const TP_Q=[
  [/钱|财|赚|收入|生意|卖|订单|价|业绩|money|sale|order|income/i,[["大吉","财运很旺，近期会有进账的好消息。今天适合谈价钱。"],["吉","有机会，但要主动去争取，先把报价和资料准备好。"],["中吉","小有收获，细水长流，别冲动消费。"],["小吉","会有进账，只是比预期慢一点，耐心等。"],["再等等","时机还没到，先存着，下个月会更好。"]]],
  [/爆|流量|观看|播放|点赞|粉丝|追踪|红|热门|viral|view|follow|like|reel/i,[["大吉","这次很有爆的机会，开头三秒做好，放心发！"],["吉","会有不错的流量，记得在黄金时段发。"],["中吉","表现稳稳的，多回复留言会更旺。"],["小吉","流量普通，换个标题或封面会更好。"],["再等等","这支先当练习，下一支会更好。"]]],
  [/工作|老板|客户|项目|开会|拍|剪|发|公司|同事|升职|job|boss|client|work|project/i,[["大吉","贵人在身边，事情会很顺，大胆推进。"],["吉","照计划走就会顺，记得把重点先讲清楚。"],["中吉","会有一点小卡关，多跟同事商量就能解决。"],["小吉","先把手上的事收尾，再开新的。"],["再等等","不急着做决定，多收集一点资讯。"]]],
  [/爱|喜欢|感情|恋|约会|对象|结婚|love|date|crush/i,[["大吉","缘分很好，主动一点会有好消息。"],["吉","真心最重要，有话就直说。"],["中吉","慢慢来，相处久了感情更稳。"],["小吉","先把自己照顾好，好的人自然会出现。"],["再等等","时机还没到，别急，顺其自然。"]]],
  [/健康|身体|累|睡|病|减肥|运动|health|tired|sleep/i,[["吉","身体底子不错，保持规律作息就好。"],["中吉","有点累了，今晚早点睡。"],["小吉","多喝水、多走动，别一直坐着剪片。"],["再等等","先休息，身体比工作重要。"]]],
  [/./,[["大吉","这件事会很顺，放心去做。"],["吉","大方向是对的，按步骤来就好。"],["中吉","会有小波折，但最后结果不错。"],["小吉","先做准备，机会快来了。"],["再等等","现在还不是时候，过几天再看看。"]]]
];
function tellerAnswer(){
  const q=($("tpQ")||{}).value||"", t=q.trim();
  if(!t){ const el=$("tpQ"); if(el){ el.focus(); el.placeholder="先写下你的问题…" } return }
  const cat=TP_Q.find(c=>c[0].test(t)), r=tpRng("gz-ask|"+tpDayKey()+"|"+(myId||"me")+"|"+t), a=cat[1][Math.floor(r()*cat[1].length)];
  evShow('<h3>问先生</h3><div class="tp-palm"><span>🀄</span><i></i></div><p class="tp-evt">先生闭上眼睛想了想…</p>');
  tpSound("rattle");
  tpLater(()=>{
    evShow('<div class="tp-luck"><small>你问：「'+esc(t)+'」</small><b class="tp-big tp-zh">'+a[0]+'</b><p class="tp-jie"><b class="tp-zh">先生说</b>'+a[1]+'</p></div>'+evBtns([["q-new","💬 再问一个"],["teller","算别的"],["close","好"]]));
    tpSound(a[0]==="大吉"?"coins":"ding"); tpLive(a[0]+"。"+a[1]);
  },calmMotion.matches?200:1500);
}
// 生日运势: star sign, zodiac animal, life path number, and today's luck from the birthday
const TP_SIGNS=[["摩羯座",1,19,"踏实有目标，交给你的事一定做完。"],["水瓶座",2,18,"点子新奇，适合想新的内容题材。"],["双鱼座",3,20,"感受力强，拍出来的画面特别有温度。"],["白羊座",4,19,"行动派，想到就做，冲劲十足。"],["金牛座",5,20,"稳重可靠，对质感和细节很讲究。"],["双子座",6,21,"反应快、会聊天，镜头前很自然。"],["巨蟹座",7,22,"会照顾人，是团队里的暖心担当。"],["狮子座",8,22,"有存在感，天生适合站在镜头前。"],["处女座",9,22,"细心完美，剪片和检查交给你最放心。"],["天秤座",10,23,"审美好，排版和配色是你的强项。"],["天蝎座",11,22,"专注有洞察力，看得出观众想要什么。"],["射手座",12,21,"乐观爱冒险，适合拍户外和新玩法。"],["摩羯座",12,31,"踏实有目标，交给你的事一定做完。"]];
const TP_LIFE=["","领导者：有主见，适合带头开新项目。","协调者：善解人意，团队合作是你的强项。","表达者：创意和表达力强，镜头前很吸人。","实干家：踏实可靠，细节交给你最放心。","冒险家：爱新鲜，适合尝试新题材。","照顾者：有责任感，大家都喜欢找你帮忙。","思考者：观察力强，做研究和规划很拿手。","成就者：目标感强，商业和数字是你的舞台。","理想家：有感染力，作品容易打动人。"];
function tellerBirth(){
  const v=($("tpB")||{}).value||"";
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){ const el=$("tpB"); if(el) el.focus(); return }
  const [y,m,d]=v.split("-").map(Number), now=new Date();
  if(new Date(y,m-1,d)>now){ return }
  tp.bday=v;
  const sign=TP_SIGNS.find(s=>m<s[1]||(m===s[1]&&d<=s[2])) || TP_SIGNS[0];
  const zy=(m<2||(m===2&&d<4))?y-1:y, zi=((zy-4)%12+12)%12; tp.zod=zi; tpSave();
  let n=String(y)+String(m).padStart(2,"0")+String(d).padStart(2,"0"); n=[...n].reduce((a,c)=>a+Number(c),0); while(n>9) n=[...String(n)].reduce((a,c)=>a+Number(c),0);
  const r=tpRng("gz-birth|"+tpDayKey()+"|"+v), stars=2+Math.floor(r()*4), col=TP_COLORS[Math.floor(r()*TP_COLORS.length)], talk=TP_TALK[stars][Math.floor(r()*TP_TALK[stars].length)];
  const t0=new Date(now.getFullYear(),now.getMonth(),now.getDate()); let nb=new Date(now.getFullYear(),m-1,d); if(nb<t0) nb=new Date(now.getFullYear()+1,m-1,d);
  const left=Math.round((nb-t0)/86400000);
  evShow('<div class="tp-luck"><small>'+y+'年'+m+'月'+d+'日</small><b class="tp-big tp-zh" style="font-size:clamp(28px,8vw,38px)">'+sign[0]+' · 属'+TP_ZOD[zi][0]+' '+TP_ZOD[zi][1]+'</b>'+
    '<div class="tp-palmres"><div><b>星座</b><p>'+sign[0]+'：'+sign[3]+'</p></div><div><b>生命灵数 '+n+'</b><p>'+TP_LIFE[n]+'</p></div><div><b>今日运势</b>'+tpStars(stars)+'<p>'+talk+'</p></div></div>'+
    '<div class="tp-lmeta" style="margin-top:12px"><span>幸运色<i style="background:'+col[1]+'"></i>'+col[0]+'</span><span>'+(left===0?"🎂 今天生日快乐！":"离生日还有 <b>"+left+"</b> 天")+'</span></div></div>'+evBtns([["close","好"],["birth","换个生日"],["teller","算别的"]]));
  tpSound(left===0||stars>=5?"coins":"ding"); if(left===0&&!calmMotion.matches) tpRain();
  tpLive(sign[0]+"，属"+TP_ZOD[zi][0]+"，生命灵数"+n+"。今日运势"+stars+"颗星。"+(left===0?"生日快乐！":"离生日还有"+left+"天。"));
}
// 风水: which way your desk faces → element, what to put on it, today's filming direction
const TP_FS={"东":["木","生机旺盛，适合想新点子、做企划。"],"东南":["木","财气慢慢进来，适合谈合作、做报价。"],"南":["火","人气旺，适合拍片、上镜、做直播。"],"西南":["土","稳定踏实，适合整理素材、收尾。"],"西":["金","执行力强，适合剪片、做细活。"],"西北":["金","贵人方位，适合跟老板或客户沟通。"],"北":["水","思路清楚，适合写脚本、做研究。"],"东北":["土","耐力好，适合需要长时间专注的工作。"]};
const TP_ELEM={"木":[["一盆小绿植","几本书","木头摆件"],["绿色","#2E8C7A"],"别在桌上放太多剪刀、美工刀"],"火":[["暖色台灯","红色小摆件","白天拉开窗帘"],["红色","#E0262B"],"别在桌上放鱼缸或太多水"],"土":[["陶瓷杯","黄色小物","一颗小石头摆件"],["黄色","#E2AC3F"],"别让桌面堆得太乱"],"金":[["金属笔筒","白色摆件","小铃铛"],["白色","#FFFFFF"],"别放干枯的花"],"水":[["一杯清水","蓝色小物","小鱼缸"],["蓝色","#3A6FD8"],"别让仙人掌正对着自己"]};
function showFengshui(dir){
  const f=TP_FS[dir]; if(!f) return;
  tp.fs=dir; tpSave();
  const e=TP_ELEM[f[0]], r=tpRng("gz-fs|"+tpDayKey()+"|"+(myId||"me")+"|"+dir), stars=3+Math.floor(r()*3);
  const dirs=Object.keys(TP_FS), shoot=dirs[Math.floor(tpRng("gz-fs-shoot|"+tpDayKey())()*dirs.length)];
  evShow('<div class="tp-luck"><small>座位朝向 · '+dir+'</small><b class="tp-big tp-zh">'+dir+' · 属'+f[0]+'</b>'+
    '<div class="tp-palmres"><div><b>方位</b><p>'+f[1]+'</p></div><div><b>桌上宜摆</b><p>'+e[0].join("、")+'</p></div><div><b>小心</b><p>'+e[2]+'。</p></div><div><b>今日风水</b>'+tpStars(stars)+'<p>今天拍片面向'+shoot+'方会更顺。</p></div><div><b>财位</b><p>进门的斜对角是财位，保持干净明亮，可以放一盆绿植。</p></div></div>'+
    '<div class="tp-lmeta" style="margin-top:12px"><span>幸运色<i style="background:'+e[1][1]+'"></i>'+e[1][0]+'</span></div></div>'+evBtns([["close","好"],["fengshui","换个方位"],["teller","算别的"]]));
  tpSound(stars>=5?"coins":"ding");
  tpLive("座位朝"+dir+"，属"+f[0]+"。"+f[1]+"桌上宜摆"+e[0].join("、")+"。");
}
let tpWordSet=[];
function tellerCard(i){
  const w=tpWordSet[i]; if(!w) return;
  tpSound("clack");
  evShow('<h3>抽字测运</h3><div class="tp-cards">'+tpWordSet.map((x,j)=>'<div class="tp-cardface'+(j===i?" pick":"")+'"><span class="tp-zh">'+x[0]+'</span></div>').join("")+'</div><p class="tp-evt">你抽到「'+w[0]+'」</p><p class="tp-jie">'+w[1]+'</p>'+evBtns([["close","好"],["word","再抽一次"],["teller","算别的"]]));
  tpLive("抽到"+w[0]+"字。"+w[1]);
}
function tellerZodiac(){
  evShow('<h3>今日运势</h3><p class="tp-evt">算命先生：报上你的生肖，帮你看看今天的运势。</p><div class="tp-zods">'+
    TP_ZOD.map((z,i)=>'<button type="button" data-zod="'+i+'"'+(tp.zod===i?' class="on"':"")+'><span>'+z[1]+'</span>属'+z[0]+'</button>').join("")+'</div>'+evBtns([["teller","算别的"],["close","下次再算"]]));
  if(tp.zod>=0){ const b=$("tpEvCard").querySelector('[data-zod="'+tp.zod+'"]'); if(b) b.focus() }
}
function showLuck(i){
  tp.zod=i; tpSave();
  const d=new Date(), day=d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate(), r=tpRng("gz-luck|"+day+"|"+i);
  const pick=(a,n)=>{ const c=a.slice(), out=[]; while(out.length<n&&c.length) out.push(c.splice(Math.floor(r()*c.length),1)[0]); return out };
  const rows=["财运","事业","流量","人缘"].map(k=>[k,2+Math.floor(r()*4)]);
  const all=Math.max(2,Math.min(5,Math.round(rows.reduce((a,b)=>a+b[1],0)/4+(r()<.3?.5:0))));
  const col=TP_COLORS[Math.floor(r()*TP_COLORS.length)], num=1+Math.floor(r()*9), yi=pick(TP_YI,2), ji=pick(TP_JI,2), talk=pick(TP_TALK[all],1)[0];
  evShow('<div class="tp-luck"><small>'+(d.getMonth()+1)+'月'+d.getDate()+'日 · 属'+TP_ZOD[i][0]+' '+TP_ZOD[i][1]+'</small><b class="tp-lvl tp-zh">今日运势 '+tpStars(all)+'</b>'+
    '<div class="tp-lrows">'+rows.map(x=>'<div><span>'+x[0]+'</span>'+tpStars(x[1])+'</div>').join("")+'</div>'+
    '<div class="tp-lmeta"><span>幸运色<i style="background:'+col[1]+'"></i>'+col[0]+'</span><span>幸运数字 <b>'+num+'</b></span></div>'+
    '<div class="tp-yiji"><p><b class="yi">宜</b>'+yi.join(" · ")+'</p><p><b class="ji">忌</b>'+ji.join(" · ")+'</p></div>'+
    '<p class="tp-jie"><b class="tp-zh">先生说</b>'+talk+'</p></div>'+evBtns([["close","好"],["luck","换个生肖"],["teller","算别的"]]));
  tpSound(all>=4?"coins":"ding");
  tpLive("属"+TP_ZOD[i][0]+"今日运势"+all+"颗星。"+talk);
}

/* tarot booth outside: the 22 major arcana, upright or reversed */
const TT=[["愚者","🎒","大胆开始新的尝试，别想太多，先做再说。","冲动之前先做好准备，计划一下再出发。"],
  ["魔术师","🪄","手上的资源已经够用，动手做就对了。","别只说不做，先拍一支试试看。"],
  ["女祭司","🔮","相信直觉，答案其实已经在心里。","资讯还不够，多观察一下再决定。"],
  ["皇后","🌸","创意丰盛，适合做美美的内容。","别太追求完美，先完成再慢慢调整。"],
  ["皇帝","👑","定好规则和计划，事情会很稳。","太固执容易卡住，听听别人的意见。"],
  ["教皇","📜","跟着经验和方法走，稳稳的就对了。","可以打破常规，试试新玩法。"],
  ["恋人","💞","合作愉快，选择时跟着心走。","沟通要说清楚，避免误会。"],
  ["战车","🏇","冲刺的时候到了，一鼓作气往前冲。","方向先对准，再加速。"],
  ["力量","🦁","温柔的坚持最有力量。","别勉强自己，适时休息一下。"],
  ["隐者","🏮","静下来想清楚，会找到方向。","别一个人闷着，找同事聊聊。"],
  ["命运之轮","🎡","转机来了，好运就在路上。","暂时卡关，耐心等风向转。"],
  ["正义","⚖️","做对的事，就会有回报。","检查细节和数字，避免出错。"],
  ["倒吊人","🙃","换个角度看，会有新灵感。","别一直拖着，该决定就决定。"],
  ["死神","🍂","旧的结束、新的开始，放下过去的做法。","改变有点难，但很值得。"],
  ["节制","🍵","工作和休息平衡，节奏刚刚好。","别一下子做太多，排好先后。"],
  ["恶魔","😈","小心拖延和分心，专注在目标上。","正是摆脱坏习惯的好时机。"],
  ["高塔","🗼","有突发状况，冷静应对就会过去。","只是小风波，提前准备就没事。"],
  ["星星","⭐","希望满满，坚持下去会发光。","别灰心，给自己多一点信心。"],
  ["月亮","🌙","有些事还不明朗，先别急着下定论。","迷雾慢慢散去，答案越来越清楚。"],
  ["太阳","☀️","超级好运，作品会被很多人看见！","好事会来，只是晚一点。"],
  ["审判","📯","好消息到，过去的努力有回报。","回头检查一下，再重新出发。"],
  ["世界","🌍","圆满完成，可以庆祝了！","差最后一步，坚持到底。"]];
const ttRoman=n=>{ if(!n) return "0"; const r=[[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]]; let s=""; for(const [v,c] of r) while(n>=v){ s+=c; n-=v } return s };
let tt={n:1,pos:[],deck:[],picked:[]};
function tarotOpen(){
  if(pl.busy||$("temple").classList.contains("opening")) return;
  evShow('<h3>塔罗占卜</h3><p class="tp-evt">占卜师：静下心来，想着你的问题，选一种牌阵。</p><div class="tp-menu tt-modes"><button type="button" data-tarot="1"><span>🃏</span><b>今日一张</b><small>今天的指引</small></button><button type="button" data-tarot="3"><span>🔮</span><b>过去 · 现在 · 未来</b><small>三张牌</small></button></div>'+evBtns([["close","下次再来"]]));
}
function tarotDeal(n){
  const ids=[...Array(22).keys()];
  for(let i=ids.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [ids[i],ids[j]]=[ids[j],ids[i]] }
  tt={n,pos:n===1?["今日指引"]:["过去","现在","未来"],deck:ids.slice(0,9).map(i=>({i,rev:Math.random()<.3})),picked:[]};
  evShow('<h3>'+(n===1?"今日一张":"过去 · 现在 · 未来")+'</h3><p class="tp-evt" id="ttTip">牌洗好了，凭直觉选 '+n+' 张。</p><div class="tt-fan">'+
    tt.deck.map((c,k)=>'<button type="button" class="tt-back" data-tt="'+k+'" style="--k:'+(k-4)+'" aria-label="第'+(k+1)+'张牌"></button>').join("")+'</div>'+evBtns([["tarot","换牌阵"]]));
  tpSound("rattle");
}
function tarotPick(k,btn){
  if(tt.picked.includes(k)||tt.picked.length>=tt.n) return;
  tt.picked.push(k); btn.classList.add("picked"); tpSound("clack");
  const left=tt.n-tt.picked.length, tip=$("ttTip");
  if(left>0){ if(tip) tip.textContent="还要选 "+left+" 张。"; return }
  if(tip) tip.textContent="翻牌…";
  tpLater(tarotReveal,calmMotion.matches?0:500);
}
function tarotReveal(){
  const cards=tt.picked.map(k=>tt.deck[k]), ups=cards.filter(c=>!c.rev).length;
  const sum=ups===3?"三张都是正位，整体非常顺，放手去做！":ups===2?"大方向是好的，留意逆位那张的提醒。":ups===1?"有些挑战，照着牌的提醒一步步来就好。":"今天适合慢下来，整理好再出发。";
  evShow('<h3>'+(tt.n===1?"今日一张":"过去 · 现在 · 未来")+'</h3><div class="tt-row">'+cards.map((c,j)=>{ const t=TT[c.i]; return '<div class="tt-slot"><small>'+tt.pos[j]+'</small><div class="tt-face'+(c.rev?" rev":"")+'" style="--d:'+(j*.25)+'s"><b>'+ttRoman(c.i)+'</b><span>'+t[1]+'</span><i class="tp-zh">'+t[0]+'</i></div><em>'+(c.rev?"逆位":"正位")+'</em></div>' }).join("")+'</div>'+
    '<div class="tt-read">'+cards.map((c,j)=>{ const t=TT[c.i]; return '<p><b>'+tt.pos[j]+' · '+t[0]+(c.rev?"（逆位）":"（正位）")+'</b>'+(c.rev?t[3]:t[2])+'</p>' }).join("")+'</div>'+
    (tt.n===3?'<p class="tp-jie"><b class="tp-zh">占卜师说</b>'+sum+'</p>':"")+evBtns([["close","好"],["tt-again","再抽一次"],["tarot","换牌阵"]]));
  tpSound(ups===cards.length?"coins":"ding");
  tpLive(cards.map((c,j)=>tt.pos[j]+"："+TT[c.i][0]+(c.rev?"逆位，":"正位，")+(c.rev?TT[c.i][3]:TT[c.i][2])).join(" "));
}

/* opening, walking in, leaving */
function tpReset(){
  tpTimers.forEach(clearTimeout); tpTimers=[];
  if(pl.raf) cancelAnimationFrame(pl.raf);
  Object.assign(pl,PL_START,{keys:new Set()});
  $("temple").classList.remove("opening","zoom","inside");
  $("tpOut").style.transformOrigin=""; $("tpOut").removeAttribute("inert"); $("tpIn").setAttribute("inert","");
  $("tpBless").hidden=true; $("tpEv").hidden=true; $("tpRain").innerHTML=""; $("tpSay").hidden=true;
  $("tpMe").className="tp-me"; delete $("tpMe").dataset.left; document.querySelectorAll(".tp-pad .on").forEach(b=>b.classList.remove("on")); $("tpGod").classList.remove("blessed","jump","nod","wiggle");
  [...$("tpSticks").children].forEach(x=>x.classList.remove("lit"));
}
function openTemple(){
  const d=$("temple"); if(d.open) return;
  const g=$("tpGodImg"); if(!g.getAttribute("src")) g.src=g.dataset.src;
  tpReset(); tpPaintSnd(); $("tpMeName").textContent=(myName||"我").split(/\s+/)[0];
  d.showModal(); $("tpGo").focus();
}
function enterTemple(){
  const d=$("temple"); if(pl.busy||d.classList.contains("inside")) return; pl.busy=true;
  const inside=()=>{ d.classList.add("inside"); $("tpOut").setAttribute("inert",""); $("tpIn").removeAttribute("inert"); tpMeasure(); plPaint();
    tpLive("进庙了。左边拿香，中间供桌上香，右边求签。");
    tpLater(()=>{ pl.busy=false; pl.uiKey=""; tpUi(); const b=document.querySelector(".tp-pad button"); if(b) b.focus() },calmMotion.matches?0:900) };
  if(calmMotion.matches){ inside(); return }
  tpSound("door"); d.classList.add("opening");
  tpLater(()=>{
    const o=$("tpOut"), r=o.getBoundingClientRect(), dr=$("tpDoors").getBoundingClientRect();
    o.style.transformOrigin=(dr.left+dr.width/2-r.left)+"px "+(dr.top+dr.height*.55-r.top)+"px";
    d.classList.add("zoom"); tpLater(inside,420);
  },760);
}
function tpPoke(){
  if(!$("temple").classList.contains("inside")) return;
  if(!calmMotion.matches) tpRestart($("tpGod"),"wiggle");
  const s=$("tpSay"); let t; do{ t=TP_SAYS[Math.floor(Math.random()*TP_SAYS.length)] }while(t===s.textContent&&TP_SAYS.length>1);
  s.textContent=t; s.hidden=true; void s.offsetWidth; s.hidden=false; tpSound("ding");
  clearTimeout(tpSayT); tpSayT=setTimeout(()=>{ s.hidden=true },2400);
}
if($("temple")&&$("templeBtn")&&$("tpMe")&&document.querySelector(".tp-pad")){
  $("templeBtn").onclick=openTemple;
  $("tpGo").onclick=enterTemple; $("tpDoors").addEventListener("click",enterTemple);
  if($("tpTarot")) $("tpTarot").onclick=tarotOpen;
  $("tpGod").onclick=e=>{ e.stopPropagation(); if(!tpFree()) return; if(canOffer()) offerStick(); else if(pl.hold) goStation("altar"); else tpPoke() };
  $("tpActs").addEventListener("click",e=>{ const b=e.target.closest("[data-act]"); if(b) tpAct(b.dataset.act) });
  $("tpIn").addEventListener("click",e=>{
    if(!tpFree()) return;
    const go=e.target.closest("[data-go]");
    if(go){ const k=go.dataset.go; goStation(k,k==="incense"&&!pl.hold?takeIncense:k==="teller"?tellerOpen:null); return }
    if(e.target.closest(".tp-ui,.tp-bless,.tp-ev,button")) return;
    if(e.target.closest(".tp-shrine")){ if(canOffer()) offerStick(); else goStation("altar"); return }
    if(!tpGeo) tpMeasure();
    walkTo(tpFloorPoint(e.clientX,e.clientY));
  });
  document.querySelectorAll(".tp-pad [data-mv]").forEach(b=>{
    const k=b.dataset.mv, stop=()=>{ pl.keys.delete(k); b.classList.remove("on") };
    b.addEventListener("pointerdown",e=>{ if(!tpFree()) return; e.preventDefault(); try{ b.setPointerCapture(e.pointerId) }catch(_){} pl.target=null; pl.then=null; pl.keys.add(k); b.classList.add("on"); plGo() });
    b.addEventListener("pointerup",stop); b.addEventListener("pointercancel",stop); b.addEventListener("lostpointercapture",stop);
    b.addEventListener("click",e=>{ if(e.detail===0){ const d={u:[0,-.15],d:[0,.15],l:[-.12,0],r:[.12,0]}[k]; walkTo({x:pl.x+d[0],z:pl.z+d[1]}) } });
  });
  const KEYMAP={ArrowUp:"u",w:"u",W:"u",ArrowDown:"d",s:"d",S:"d",ArrowLeft:"l",a:"l",A:"l",ArrowRight:"r",d:"r",D:"r"};
  $("temple").addEventListener("keydown",e=>{
    if(!tpFree()) return; const k=e.key, m=KEYMAP[k];
    if(m){ e.preventDefault(); if(e.repeat) return; pl.target=null; pl.then=null; pl.keys.add(m); plGo() }
    else if(k==="e"||k==="E"||(k===" "&&!e.target.closest("button"))){
      if(canOffer()){ e.preventDefault(); offerStick(); return }
      const b=$("tpActs").querySelector("button:not([disabled])"); if(b){ e.preventDefault(); b.click() }
    }
  });
  $("temple").addEventListener("keyup",e=>{ const m=KEYMAP[e.key]; if(m) pl.keys.delete(m) });
  $("tpEvCard").addEventListener("click",e=>{
    const z=e.target.closest("[data-zod]"); if(z){ showLuck(Number(z.dataset.zod)); return }
    const tl=e.target.closest("[data-tell]"); if(tl){ tellerDo(tl.dataset.tell); return }
    const fs=e.target.closest("[data-fs]"); if(fs){ showFengshui(fs.dataset.fs); return }
    const tm=e.target.closest("[data-tarot]"); if(tm){ tarotDeal(Number(tm.dataset.tarot)); return }
    const tc=e.target.closest("[data-tt]"); if(tc){ tarotPick(Number(tc.dataset.tt),tc); return }
    const cd=e.target.closest("[data-card]"); if(cd){ tellerCard(Number(cd.dataset.card)); return }
    const b=e.target.closest("[data-ev]"); if(!b) return; const k=b.dataset.ev;
    if(k==="confirm") throwBlocks("confirm"); else if(k==="ask-throw") throwBlocks("ask"); else if(k==="ask") askBlocks();
    else if(k==="read") showFortune(); else if(k==="draw") drawStick(); else if(k==="teller") tellerOpen(); else if(k==="q-go") tellerAnswer(); else if(k==="q-new") tellerDo("ask"); else if(k==="b-go") tellerBirth(); else if(k==="birth") tellerDo("birth"); else if(k==="fengshui") tellerDo("fengshui"); else if(k==="tarot") tarotOpen(); else if(k==="tt-again") tarotDeal(tt.n); else if(k==="luck") tellerZodiac(); else if(k==="word") tellerDo("word"); else evClose();
  });
  $("tpEvCard").addEventListener("keydown",e=>{ if(e.key!=="Enter"||e.shiftKey||e.isComposing) return; if(e.target.id==="tpQ"){ e.preventDefault(); tellerAnswer() } else if(e.target.id==="tpB"){ e.preventDefault(); tellerBirth() } });
  $("tpAgain").onclick=()=>{ $("tpBless").hidden=true; goStation("fortune") };
  $("tpBye").onclick=()=>{ $("tpBless").hidden=true; pl.uiKey=""; tpUi() };
  $("tpClose").onclick=()=>$("temple").close();
  $("tpSnd").onclick=()=>{ tp.snd=!tp.snd; tpSave(); tpPaintSnd(); tpSound("ding") };
  $("temple").addEventListener("close",()=>{ tpTimers.forEach(clearTimeout); tpTimers=[]; $("tpRain").innerHTML=""; clearTimeout(tpSayT); pl.keys.clear(); pl.target=null; if(pl.raf){ cancelAnimationFrame(pl.raf); pl.raf=0 } });
  window.addEventListener("resize",()=>{ if($("temple").open&&$("temple").classList.contains("inside")){ tpMeasure(); plPaint() } });
  window.addEventListener("blur",()=>{ pl.keys.clear() });
  const tpStage=$("temple").querySelector(".tp-stage"); if(tpStage) tpStage.addEventListener("scroll",()=>{ tpStage.scrollTop=0; tpStage.scrollLeft=0 });
}

buildForm(); loadCache(); setNote(); render(); renderNotifs(); connect();
})();
