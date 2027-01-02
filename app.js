/* SSF KAMBIL DIVISION — management app. Vanilla JS, offline-first (IndexedDB)
   with Firebase RTDB sync (REST, no SDK), consistent with the other CV apps. */
(function(){
"use strict";

/* ---------------- utils ---------------- */
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
function todayISO(){return new Date().toISOString().slice(0,10);}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function cyrb53(str,seed=0){
  let h1=0xdeadbeef^seed,h2=0x41c6ce57^seed;
  for(let i=0;i<str.length;i++){const ch=str.charCodeAt(i);
    h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return 4294967296*(2097151&h2)+(h1>>>0);
}
function genCode(){ // 8-char human-friendly code
  const A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";let s="";
  for(let i=0;i<8;i++)s+=A[Math.floor(Math.random()*A.length)];
  return s;
}
function toast(msg){
  const t=document.getElementById('toast');
  t.textContent=msg;t.classList.add('show');
  clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),2200);
}
function fmtDate(iso){
  if(!iso)return'';
  const d=new Date(iso+'T00:00:00');
  return d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'});
}
function daysBetween(a,b){return Math.round((new Date(b)-new Date(a))/86400000);}

/* ---------------- IndexedDB persistence ---------------- */
const IDB_NAME='ssf-division-db', IDB_STORE='kv';
function idbOpen(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open(IDB_NAME,1);
    r.onupgradeneeded=()=>r.result.createObjectStore(IDB_STORE);
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error);
  });
}
async function idbGet(key){
  const db=await idbOpen();
  return new Promise((res)=>{
    const tx=db.transaction(IDB_STORE,'readonly');
    const rq=tx.objectStore(IDB_STORE).get(key);
    rq.onsuccess=()=>res(rq.result);
    rq.onerror=()=>res(undefined);
  });
}
async function idbSet(key,val){
  const db=await idbOpen();
  return new Promise((res)=>{
    const tx=db.transaction(IDB_STORE,'readwrite');
    tx.objectStore(IDB_STORE).put(val,key);
    tx.oncomplete=()=>res(true);
    tx.onerror=()=>res(false);
  });
}

/* ---------------- Firebase REST ---------------- */
function cloudOn(){return !!(CFG.DB_URL)&&navigator.onLine!==false;}
async function fbGet(path){
  if(!cloudOn())return null;
  try{
    const r=await fetch(`${CFG.DB_URL}/${CFG.ROOT}/${path}.json`);
    if(!r.ok)return null;
    return await r.json();
  }catch(e){return null;}
}
async function fbPut(path,data){
  if(!cloudOn())return false;
  try{
    const r=await fetch(`${CFG.DB_URL}/${CFG.ROOT}/${path}.json`,{method:'PUT',body:JSON.stringify(data)});
    return r.ok;
  }catch(e){return false;}
}
async function fbPatch(path,data){
  if(!cloudOn())return false;
  try{
    const r=await fetch(`${CFG.DB_URL}/${CFG.ROOT}/${path}.json`,{method:'PATCH',body:JSON.stringify(data)});
    return r.ok;
  }catch(e){return false;}
}

/* ---------------- state ---------------- */
const SEED_CATEGORIES = ["Common","QD","GD","Wefi","Smart","Smile","Campus","Da'awa","Hs"];
function defaultState(){
  const categories={};
  SEED_CATEGORIES.forEach(name=>{ categories[uid()]={name}; });
  return {
    v:1,
    adminHash: (CFG.ADMIN_HASH && CFG.ADMIN_HASH!==0) ? CFG.ADMIN_HASH : 0,
    adminEmail: CFG.ADMIN_EMAIL || "",
    committee:{ division:{} },      // division: { id: {name,role,phone,code} }
    sectors:{},                     // sectorId: {name,order,committee:{id:{...}}}
    units:{},                       // unitId: {sectorId,name,order,committee:{id:{...}}}
    programs:{},                    // programId: {title,desc,category,scope,sectorId,startDate,endDate,createdAt,createdBy,completions:{unitId:{date,note,attendance,markedBy}}}
    categories,                     // catId: {name}
    secretariat:{ division:{}, sector:{}, unit:{} },
    executive:{ division:{}, sector:{}, unit:{} },
    members:{ division:{}, sector:{}, unit:{} }, // occasional/non-committee attendees, addable on the fly
  };
}
let S = null; // live state
let SESSION = null; // {scope:'division'|'sector'|'unit', name, sectorId?, unitId?}
let UI = { tab:'home', view:null };

async function loadState(){
  const saved = await idbGet('state');
  S = saved || defaultState();
  // make sure keys exist (in case of older saved shape)
  const d = defaultState();
  for(const k in d){ if(!(k in S)) S[k]=d[k]; }
  if(!S.committee) S.committee={division:{}};
  if(!S.secretariat) S.secretariat={division:{},sector:{},unit:{}};
  if(!S.executive) S.executive={division:{},sector:{},unit:{}};
  if(!S.executive.unit) S.executive.unit={};
  if(!S.categories) S.categories={};
  if(Object.keys(S.categories).length===0) SEED_CATEGORIES.forEach(name=>{ S.categories[uid()]={name}; });
  if(!S.members) S.members={division:{},sector:{},unit:{}};
}
async function saveState(){ await idbSet('state', S); }

async function pullAll(){
  const remote = await fbGet('');
  if(remote && typeof remote==='object'){
    S = Object.assign(defaultState(), remote);
    if(!S.committee) S.committee={division:{}};
    if(!S.secretariat) S.secretariat={division:{},sector:{},unit:{}};
    if(!S.executive) S.executive={division:{},sector:{},unit:{}};
    if(!S.executive.unit) S.executive.unit={};
    if(!S.categories) S.categories={};
    if(Object.keys(S.categories).length===0) SEED_CATEGORIES.forEach(name=>{ S.categories[uid()]={name}; });
    if(!S.members) S.members={division:{},sector:{},unit:{}};
    await saveState();
  }
}
let pushTimer=null;
function pushSoon(){
  clearTimeout(pushTimer);
  pushTimer=setTimeout(async()=>{
    await saveState();
    fbPut('', S);
  },500);
}

/* ---------------- permission helpers ---------------- */
function canSeeSector(sid){
  if(!SESSION) return false;
  if(SESSION.scope==='division') return true;
  if(SESSION.scope==='sector') return SESSION.sectorId===sid;
  if(SESSION.scope==='unit') return S.units[SESSION.unitId] && S.units[SESSION.unitId].sectorId===sid;
  return false;
}
function canEditSector(sid){
  if(!SESSION) return false;
  if(SESSION.scope==='division') return true;
  if(SESSION.scope==='sector') return SESSION.sectorId===sid;
  return false;
}
function canSeeUnit(uid_){
  if(!SESSION) return false;
  const u=S.units[uid_]; if(!u) return false;
  if(SESSION.scope==='division') return true;
  if(SESSION.scope==='sector') return SESSION.sectorId===u.sectorId;
  if(SESSION.scope==='unit') return SESSION.unitId===uid_;
  return false;
}
function canEditUnit(uid_){
  if(!SESSION) return false;
  const u=S.units[uid_]; if(!u) return false;
  if(SESSION.scope==='division') return true;
  if(SESSION.scope==='sector') return SESSION.sectorId===u.sectorId;
  if(SESSION.scope==='unit') return SESSION.unitId===uid_;
  return false;
}
function visibleSectorIds(){
  if(!SESSION) return [];
  if(SESSION.scope==='division') return Object.keys(S.sectors);
  if(SESSION.scope==='sector') return [SESSION.sectorId];
  if(SESSION.scope==='unit') return S.units[SESSION.unitId] ? [S.units[SESSION.unitId].sectorId] : [];
  return [];
}
function visibleUnitIds(sectorFilter){
  return Object.keys(S.units).filter(id=>{
    const u=S.units[id];
    if(sectorFilter && u.sectorId!==sectorFilter) return false;
    return canSeeUnit(id);
  });
}

/* ---------------- members (occasional/non-committee attendees) ---------------- */
/* ctx: {level:'division'} | {level:'sector',sectorId} | {level:'unit',unitId} */
function membersBucket(ctx){
  if(ctx.level==='division') return S.members.division = S.members.division||{};
  if(ctx.level==='sector') return S.members.sector[ctx.sectorId] = S.members.sector[ctx.sectorId]||{};
  return S.members.unit[ctx.unitId] = S.members.unit[ctx.unitId]||{};
}
/* given a "targetId" that is either an actual sectorId or unitId (the same
   ambiguous id used by program completions and meeting buckets), resolve the
   committee + occasional-members pool and the ctx needed to add new people. */
function attendeePoolFor(targetId){
  if(S.sectors[targetId]){
    return {committee:S.sectors[targetId].committee||{}, members:membersBucket({level:'sector',sectorId:targetId}), ctx:{level:'sector',sectorId:targetId}};
  }
  if(S.units[targetId]){
    return {committee:S.units[targetId].committee||{}, members:membersBucket({level:'unit',unitId:targetId}), ctx:{level:'unit',unitId:targetId}};
  }
  return {committee:S.committee.division||{}, members:membersBucket({level:'division'}), ctx:{level:'division'}};
}
function attendeeChecklistHtml(committee, members, attrName){
  const rows=[]
    .concat(Object.keys(committee).map(id=>({id,name:committee[id].name,tag:''})))
    .concat(Object.keys(members).map(id=>({id,name:members[id].name,tag:' <span class="small muted">(പദ്ധതി അംഗം)</span>'})));
  if(rows.length===0) return `<p class="small muted">ഇതുവരെ ആരെയും ചേർത്തിട്ടില്ല.</p>`;
  return rows.map(r=>`<label class="row small" style="padding:4px 0"><span>${esc(r.name)}${r.tag}</span><input type="checkbox" data-${attrName}="${r.id}"></label>`).join('');
}
function adhocAddRowHtml(ctx, containerId, inputId, attrName){
  return `<div class="row" style="margin-top:10px;gap:6px">
    <input class="input" id="${inputId}" placeholder="താൽക്കാലികമായി വന്ന ആളുടെ പേര്">
    <button type="button" class="btn btn-sm btn-outline" data-action="add-adhoc" data-ctx='${esc(JSON.stringify(ctx))}' data-container="${containerId}" data-input="${inputId}" data-attr="${attrName}">+ ചേർക്കുക</button>
  </div>`;
}
function addAdhocAttendee(ctxStr, containerId, inputId, attrName){
  const ctx=JSON.parse(ctxStr);
  const inp=document.getElementById(inputId);
  const name=inp.value.trim();
  if(!name){ toast('പേര് നൽകുക'); return; }
  const bucket=membersBucket(ctx);
  const id=uid();
  bucket[id]={name};
  pushSoon();
  const container=document.getElementById(containerId);
  if(container){
    const row=document.createElement('label');
    row.className='row small'; row.style.padding='4px 0';
    row.innerHTML = `<span>${esc(name)} <span class="small muted">(പദ്ധതി അംഗം)</span></span><input type="checkbox" checked data-${attrName}="${id}">`;
    container.appendChild(row);
  }
  inp.value='';
  toast('ചേർത്തു');
}

/* ---------------- login ---------------- */
async function tryLoginEmail(email,pass){
  const h = cyrb53((email||'').trim().toLowerCase()+'|'+pass);
  if(!S.adminEmail || !S.adminHash || S.adminHash===0){
    return {error:'not-set'};
  }
  if((email||'').trim().toLowerCase()===S.adminEmail.toLowerCase() && h===S.adminHash){
    return {session:{scope:'division',name:'Admin ('+S.adminEmail+')',isMasterAdmin:true}};
  }
  return {error:'bad'};
}
function findAccountByCode(code){
  code=(code||'').trim().toUpperCase();
  if(!code) return null;
  // division committee
  for(const id in S.committee.division){
    const m=S.committee.division[id];
    if(m.code && m.code.toUpperCase()===code) return {scope:'division',name:m.name+' ('+(m.role||'')+')'};
  }
  for(const sid in S.sectors){
    const sec=S.sectors[sid];
    for(const id in (sec.committee||{})){
      const m=sec.committee[id];
      if(m.code && m.code.toUpperCase()===code) return {scope:'sector',sectorId:sid,name:m.name+' ('+(m.role||'')+' · '+sec.name+')'};
    }
  }
  for(const uid_ in S.units){
    const u=S.units[uid_];
    for(const id in (u.committee||{})){
      const m=u.committee[id];
      if(m.code && m.code.toUpperCase()===code) return {scope:'unit',sectorId:u.sectorId,unitId:uid_,name:m.name+' ('+(m.role||'')+' · '+u.name+')'};
    }
  }
  return null;
}

/* ---------------- modal ---------------- */
function openModal(title, bodyHtml, opts){
  opts=opts||{};
  const root=document.getElementById('modalRoot');
  root.innerHTML = `<div class="modal-bg" data-action="modal-close"></div>
    <div class="modal-box">
      <button class="modal-close" data-action="modal-close">&times;</button>
      <h3>${esc(title)}</h3>
      <div id="modalBody">${bodyHtml}</div>
    </div>`;
  root.classList.add('show');
  if(opts.onMount) opts.onMount(root);
}
function closeModal(){
  document.getElementById('modalRoot').classList.remove('show');
  document.getElementById('modalRoot').innerHTML='';
}

/* ---------------- render shell ---------------- */
function navItems(){
  const items=[{id:'home',ic:'🏠',label:'ഹോം'}];
  items.push({id:'hierarchy',ic:'🏛️',label:'ഘടന'});
  items.push({id:'programs',ic:'📋',label:'പദ്ധതികൾ'});
  items.push({id:'meetings',ic:'🗓️',label:'യോഗങ്ങൾ'});
  items.push({id:'reports',ic:'📄',label:'റിപ്പോർട്ട്'});
  return items;
}
function renderNav(){
  const nav=document.getElementById('bottomNav');
  if(!SESSION){ nav.hidden=true; nav.innerHTML=''; return; }
  nav.hidden=false;
  nav.innerHTML = navItems().map(it=>`
    <button data-action="nav" data-tab="${it.id}" class="${UI.tab===it.id?'active':''}">
      <span class="ic">${it.ic}</span>${esc(it.label)}
    </button>`).join('');
}
function topbar(title){
  return `<div class="topbar">
    <div><div class="who">സ്വാഗതം · <b>${esc(SESSION.name)}</b></div><h2>${esc(title)}</h2></div>
    <button class="iconbtn" data-action="logout" title="Logout">⎋</button>
  </div>`;
}

function render(){
  renderNav();
  const app=document.getElementById('app');
  if(!SESSION){ app.innerHTML = loginView(); return; }
  let html='';
  switch(UI.tab){
    case 'home': html = homeView(); break;
    case 'hierarchy': html = hierarchyView(); break;
    case 'programs': html = UI.view==='detail' ? programDetailView(UI.programId) : programsView(); break;
    case 'meetings': html = UI.meetView ? meetingDetailListView() : meetingsView(); break;
    case 'reports': html = reportsView(); break;
    default: html = homeView();
  }
  app.innerHTML = html;
}

/* ---------------- LOGIN VIEW ---------------- */
function loginView(){
  const mode = UI.loginMode||'code';
  return `<div class="login-wrap"><div class="login-card">
    <div class="logo">SSF</div>
    <h1>${esc(CFG.ORG_NAME||'SSF KAMBIL DIVISION')}</h1>
    <p class="sub">മാനേജ്മെന്റ് ആപ്ലിക്കേഷൻ</p>
    <div class="seg">
      <button data-action="login-mode" data-mode="code" class="${mode==='code'?'on':''}">ആക്‌സസ് കോഡ്</button>
      <button data-action="login-mode" data-mode="admin" class="${mode==='admin'?'on':''}">അഡ്മിൻ</button>
    </div>
    ${mode==='code' ? `
      <div class="field"><label>നിങ്ങളുടെ ആക്‌സസ് കോഡ്</label>
        <input class="input" id="loginCode" style="text-transform:uppercase;letter-spacing:2px;text-align:center;font-weight:700" maxlength="8" placeholder="XXXXXXXX">
      </div>
      <button class="btn btn-primary" data-action="do-login-code">തുടരുക</button>
    ` : `
      <div class="field"><label>ഇമെയിൽ</label><input class="input" id="loginEmail" type="email" placeholder="admin@example.com"></div>
      <div class="field"><label>പാസ്‌വേഡ്</label><input class="input" id="loginPass" type="password"></div>
      <button class="btn btn-primary" data-action="do-login-admin">ലോഗിൻ</button>
    `}
    <div class="err" id="loginErr"></div>
  </div></div>`;
}

function doLoginCode(){
  const code=document.getElementById('loginCode').value;
  const acc=findAccountByCode(code);
  if(!acc){ document.getElementById('loginErr').textContent='കോഡ് ശരിയല്ല.'; return; }
  SESSION=acc; idbSet('session',SESSION); UI.tab='home'; render();
  toast('സ്വാഗതം, '+acc.name);
}
async function doLoginAdmin(){
  const email=document.getElementById('loginEmail').value;
  const pass=document.getElementById('loginPass').value;
  if(!S.adminEmail || !S.adminHash){
    // first run: set it
    openModal('അഡ്മിൻ ആദ്യമായി സജ്ജമാക്കുക', `
      <p class="small muted">ഇതാദ്യമായാണ് അഡ്മിൻ ലോഗിൻ സജ്ജമാക്കുന്നത്. ഇമെയിലും പാസ്‌വേഡും സെറ്റ് ചെയ്യുക.</p>
      <div class="field"><label>ഇമെയിൽ</label><input class="input" id="setEmail" type="email" value="${esc(email)}"></div>
      <div class="field"><label>പാസ്‌വേഡ് (കുറഞ്ഞത് 8 അക്ഷരം)</label><input class="input" id="setPass" type="password"></div>
      <button class="btn btn-primary" data-action="confirm-set-admin">സേവ് ചെയ്യുക & ലോഗിൻ</button>
    `);
    return;
  }
  const res = await tryLoginEmail(email,pass);
  if(res.error){ document.getElementById('loginErr').textContent='ഇമെയിൽ അല്ലെങ്കിൽ പാസ്‌വേഡ് തെറ്റാണ്.'; return; }
  SESSION=res.session; idbSet('session',SESSION); UI.tab='home'; render();
  toast('സ്വാഗതം അഡ്മിൻ');
}
function confirmSetAdmin(){
  const email=document.getElementById('setEmail').value.trim();
  const pass=document.getElementById('setPass').value;
  if(!email || pass.length<8){ toast('ഇമെയിലും 8+ അക്ഷര പാസ്‌വേഡും നൽകുക'); return; }
  S.adminEmail=email;
  S.adminHash=cyrb53(email.toLowerCase()+'|'+pass);
  pushSoon();
  closeModal();
  SESSION={scope:'division',name:'Admin ('+email+')',isMasterAdmin:true};
  idbSet('session',SESSION); UI.tab='home'; render();
  toast('അഡ്മിൻ സജ്ജമാക്കി');
}

/* ---------------- HOME ---------------- */
function activeProgramsFor(sectorId,unitId){
  // returns programs relevant & their status for a given unit/sector scope
  return Object.values(S.programs).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
}
/* A completions[targetId] record may exist only to hold task-checklist ticks
   (see `tasks` below) without the program actually being marked done yet, so
   "done" specifically means its `date` field (set only by mark-done) is present. */
function isProgramDone(p,targetId){
  return !!(p.completions && p.completions[targetId] && p.completions[targetId].date);
}
function programStatusForUnit(p,unitId){
  if(isProgramDone(p,unitId)) return 'done';
  const overdue = todayISO() > p.endDate;
  return overdue ? 'danger' : 'pending';
}
/* A program can target one sector (p.sectorId set) or every sector
   (p.allSectors === true, p.sectorId left null). This helper is the single
   place that answers "does this program apply to sector X", so every other
   view (alerts, lists, dot-history, PDF report) stays correct either way. */
function programAppliesToSector(p, sectorId){
  return !!p.allSectors || p.sectorId===sectorId;
}
function programSectorIds(p){
  return p.allSectors ? Object.keys(S.sectors) : (p.sectorId? [p.sectorId] : []);
}
function programUnitIds(p){
  return Object.keys(S.units).filter(id=>programAppliesToSector(p, S.units[id].sectorId));
}
/* Persistent status history: one dot per program that ever targeted this
   unit/sector, in chronological order. A dot never disappears or gets
   overwritten — done ones stay green, undone-and-overdue ones stay red
   (pulsing) even after a newer program has started, and two programs
   running at the same time each still get their own separate dot. */
function programsTargetingUnit(unitId){
  const u=S.units[unitId]; if(!u) return [];
  return Object.values(S.programs)
    .filter(p=>p.scope==='allUnits' && programAppliesToSector(p,u.sectorId))
    .sort((a,b)=>(a.startDate||'').localeCompare(b.startDate||'') || (a.createdAt||0)-(b.createdAt||0));
}
function programsTargetingSectorOnly(sectorId){
  return Object.values(S.programs)
    .filter(p=>p.scope==='sector' && programAppliesToSector(p,sectorId))
    .sort((a,b)=>(a.startDate||'').localeCompare(b.startDate||'') || (a.createdAt||0)-(b.createdAt||0));
}
function dotStripHtml(progs, key){
  if(!progs.length) return '';
  return `<div class="dot-strip"><span class="dlabel">പദ്ധതി ചരിത്രം:</span>${progs.map(p=>{
    const st = programStatusForUnit(p, key);
    const title = `${p.title} (${fmtDate(p.startDate)} → ${fmtDate(p.endDate)})`;
    return `<span class="dot ${st}" title="${esc(title)}"></span>`;
  }).join('')}</div>`;
}
/* ---- cascading task/instruction checklist ----
   A program can carry an optional ordered list of free-text instruction
   items (p.tasks = [{id,text}]), separate from the final "mark done" status.
   Who gets to tick them off depends on who created the program:
   - created by the DIVISION -> ticked at SECTOR level (even a pure
     scope==='division' program, which has no sector/unit completion target
     of its own, still cascades its checklist down to every sector)
   - created by a SECTOR -> ticked at UNIT level (that sector's own units)
   Ticks live inside the same p.completions[targetId] record used for the
   final mark-done (`.taskTicks[taskId]=true/false`), but their presence does
   NOT imply the program is "done" -- see isProgramDone(). */
function taskTargetLevel(p){
  if(p.createdByScope==='division') return 'sector';
  if(p.createdByScope==='sector') return 'unit';
  return null;
}
function taskTargetIds(p){
  const lvl=taskTargetLevel(p);
  if(lvl==='sector'){
    if(p.scope==='division') return Object.keys(S.sectors);
    return programSectorIds(p);
  }
  if(lvl==='unit'){
    return programUnitIds(p);
  }
  return [];
}
/* Re-parses a newline-separated textarea into {id,text} items, reusing the
   id of any existing task whose text matches (case-insensitively) so ticks
   already made against that task survive an edit that doesn't change its
   wording. */
function parseTasksPreserving(text, existingTasks){
  const lines = String(text||'').split('\n').map(l=>l.trim()).filter(l=>l.length);
  const pool = (existingTasks||[]).slice();
  return lines.map(line=>{
    const idx = pool.findIndex(t=>t.text.toLowerCase()===line.toLowerCase());
    if(idx>=0){ const t=pool.splice(idx,1)[0]; return {id:t.id, text:line}; }
    return {id:uid(), text:line};
  });
}
function taskChecklistHtml(p){
  if(!p.tasks || !p.tasks.length) return '';
  const lvl=taskTargetLevel(p);
  if(!lvl) return '';
  const ids=taskTargetIds(p);
  if(!ids.length) return '';
  const nameOf = id=> lvl==='sector'? (S.sectors[id]?S.sectors[id].name:'?') : (S.units[id]?S.units[id].name:'?');
  const canTick = id=> lvl==='sector'? canEditSector(id) : canEditUnit(id);
  const rows = ids.map(id=>{
    const slot = (p.completions && p.completions[id]) || {};
    const ticks = slot.taskTicks || {};
    const editable = canTick(id);
    const itemRows = p.tasks.map(tk=>{
      const checked = !!ticks[tk.id];
      return `<label class="row small" style="padding:3px 0">
        <span>${esc(tk.text)}</span>
        <input type="checkbox" data-task-tick data-pid="${p.id}" data-target="${id}" data-task="${tk.id}" ${checked?'checked':''} ${editable?'':'disabled'}>
      </label>`;
    }).join('');
    return `<div style="margin-bottom:10px">
      <div class="small muted" style="font-weight:700;margin-bottom:2px">${esc(nameOf(id))}</div>
      ${itemRows}
    </div>`;
  }).join('');
  return `<div class="card"><h3>താഴേക്കുള്ള നിർദ്ദേശങ്ങൾ / ചെക്‌ലിസ്റ്റ്</h3>${rows}</div>`;
}
function homeView(){
  const scope=SESSION.scope;
  let alerts=[];
  const progs=Object.values(S.programs);
  if(scope==='division'){
    progs.forEach(p=>{
      if(p.scope==='division'){
        if(programStatusForUnit(p,'DIVISION')==='danger') alerts.push({p,label:'ഡിവിഷൻ'});
      } else if(p.scope==='sector'){
        programSectorIds(p).forEach(sid=>{
          if(programStatusForUnit(p,sid)==='danger') alerts.push({p,label:(p.allSectors?'[എല്ലാ സെക്ടർ] ':'')+(S.sectors[sid]?S.sectors[sid].name:'?')});
        });
      } else {
        programUnitIds(p).forEach(uid_=>{
          if(programStatusForUnit(p,uid_)==='danger') alerts.push({p,label:S.units[uid_].name});
        });
      }
    });
  } else if(scope==='sector'){
    progs.filter(p=>programAppliesToSector(p,SESSION.sectorId)).forEach(p=>{
      if(p.scope==='sector'){
        if(programStatusForUnit(p,SESSION.sectorId)==='danger') alerts.push({p,label:'സെക്ടർ'});
      } else {
        Object.keys(S.units).filter(id=>S.units[id].sectorId===SESSION.sectorId).forEach(uid_=>{
          if(programStatusForUnit(p,uid_)==='danger') alerts.push({p,label:S.units[uid_].name});
        });
      }
    });
  } else if(scope==='unit'){
    const u=S.units[SESSION.unitId];
    progs.filter(p=>p.scope==='allUnits' && programAppliesToSector(p,u.sectorId)).forEach(p=>{
      if(programStatusForUnit(p,SESSION.unitId)==='danger') alerts.push({p,label:u.name});
    });
  }
  const sectorCount=Object.keys(S.sectors).length, unitCount=Object.keys(S.units).length;
  return `${topbar('ഡാഷ്ബോർഡ്')}
  <div class="grid2">
    <div class="card"><div class="muted small">സെക്ടറുകൾ</div><h3 style="font-size:22px">${sectorCount}</h3></div>
    <div class="card"><div class="muted small">യൂണിറ്റുകൾ</div><h3 style="font-size:22px">${unitCount}</h3></div>
  </div>
  <div class="card">
    <h3>🔴 കാലാവധി കഴിഞ്ഞ പദ്ധതികൾ</h3>
    ${alerts.length? alerts.map(a=>`<div class="list-row"><div><b>${esc(a.p.title)}</b><div class="meta">${esc(a.label)} · അവസാന തീയതി: ${fmtDate(a.p.endDate)}</div></div><span class="chip danger">അടിയന്തിരം</span></div>`).join('')
      : `<div class="empty">നിലവിൽ അടിയന്തിര അലേർട്ടുകൾ ഇല്ല ✅</div>`}
  </div>
  <div class="card">
    <h3>വേഗത്തിലുള്ള പ്രവർത്തനങ്ങൾ</h3>
    <div class="pill-grid">
      <button class="btn btn-outline btn-sm" data-action="nav" data-tab="hierarchy">ഘടന കാണുക</button>
      <button class="btn btn-outline btn-sm" data-action="nav" data-tab="programs">പദ്ധതികൾ</button>
      <button class="btn btn-outline btn-sm" data-action="nav" data-tab="meetings">യോഗങ്ങൾ</button>
      <button class="btn btn-outline btn-sm" data-action="nav" data-tab="reports">റിപ്പോർട്ട്</button>
    </div>
  </div>`;
}

/* ---------------- HIERARCHY ---------------- */
function committeeListHtml(obj, pathLabel, editable, addAction, editCtx){
  const rows=Object.keys(obj||{}).map(id=>{
    const m=obj[id];
    const dutyBadge = m.assignedSectorId? (S.sectors[m.assignedSectorId]? `<span class="chip gold">ചുമതല: ${esc(S.sectors[m.assignedSectorId].name)}</span>`:'')
      : m.assignedUnitId? (S.units[m.assignedUnitId]? `<span class="chip gold">ചുമതല: ${esc(S.units[m.assignedUnitId].name)}</span>`:'') : '';
    return `<div class="member-row">
      <div><b>${esc(m.name)}</b> <span class="muted">— ${esc(m.role||'')}</span>
        ${dutyBadge? `<div style="margin-top:3px">${dutyBadge}</div>`:''}
        ${m.code? `<div class="small">കോഡ്: <span class="code-badge">${esc(m.code)}</span></div>`:''}
      </div>
      ${editable? `<div class="pill-grid">
        <button class="btn btn-sm btn-ghost" data-action="edit-member" data-ctx='${esc(JSON.stringify(Object.assign({id},editCtx)))}'>തിരുത്തുക</button>
        <button class="btn btn-sm btn-danger" data-action="del-member" data-ctx='${esc(JSON.stringify(Object.assign({id},editCtx)))}'>നീക്കം</button>
      </div>`:''}
    </div>`;
  }).join('') || `<div class="empty">ഭാരവാഹികളെ ചേർത്തിട്ടില്ല</div>`;
  return `${rows}
  ${editable? `<button class="btn btn-sm btn-outline" style="margin-top:8px" data-action="add-member" data-ctx='${esc(JSON.stringify(editCtx))}'>+ ഭാരവാഹിയെ ചേർക്കുക</button>`:''}`;
}

function hierarchyView(){
  const canEditDivision = SESSION.scope==='division';
  let html = `${topbar('ഘടന')}`;
  html += `<div class="card"><h3>ഡിവിഷൻ കമ്മിറ്റി</h3>
    ${committeeListHtml(S.committee.division,'division',canEditDivision,'add-member',{level:'division'})}
  </div>`;

  const sIds = visibleSectorIds().sort((a,b)=>(S.sectors[a].order||0)-(S.sectors[b].order||0));
  html += `<div class="sectioned"><h2>സെക്ടറുകൾ</h2>`;
  if(sIds.length===0) html+=`<div class="card"><div class="empty">സെക്ടറുകൾ ചേർത്തിട്ടില്ല</div></div>`;
  sIds.forEach(sid=>{
    const sec=S.sectors[sid];
    const editable=canEditSector(sid);
    const units = Object.keys(S.units).filter(id=>S.units[id].sectorId===sid && canSeeUnit(id))
                  .sort((a,b)=>(S.units[a].order||0)-(S.units[b].order||0));
    html += `<div class="hierarchy-item">
      <div class="title-row"><b>${esc(sec.name)}</b>
        ${editable? `<div class="pill-grid">
          <button class="btn btn-sm btn-ghost" data-action="edit-sector" data-id="${sid}">തിരുത്തുക</button>
          ${canEditDivision? `<button class="btn btn-sm btn-danger" data-action="del-sector" data-id="${sid}">നീക്കം</button>`:''}
        </div>`:''}
      </div>
      <div class="small muted" style="margin:6px 0">ഭാരവാഹികൾ: ${Object.keys(sec.committee||{}).length} · യൂണിറ്റുകൾ: ${units.length}</div>
      ${dotStripHtml(programsTargetingSectorOnly(sid), sid)}
      <details><summary class="small" style="cursor:pointer;color:var(--accent2);font-weight:700">സെക്ടർ കമ്മിറ്റി കാണുക</summary>
        <div style="margin-top:8px">${committeeListHtml(sec.committee,'sector',editable,'add-member',{level:'sector',sectorId:sid})}</div>
      </details>
      <div style="margin-top:10px">
        ${units.map(uid_=>{
          const u=S.units[uid_]; const ue=canEditUnit(uid_);
          return `<div class="hierarchy-item" style="background:var(--bg);border-style:dashed">
            <div class="title-row"><b style="font-size:13.5px">${esc(u.name)}</b>
              ${ue? `<div class="pill-grid">
                <button class="btn btn-sm btn-ghost" data-action="edit-unit" data-id="${uid_}">തിരുത്തുക</button>
                ${editable? `<button class="btn btn-sm btn-danger" data-action="del-unit" data-id="${uid_}">നീക്കം</button>`:''}
              </div>`:''}
            </div>
            ${dotStripHtml(programsTargetingUnit(uid_), uid_)}
            <details><summary class="small" style="cursor:pointer;color:var(--accent2);font-weight:700">യൂണിറ്റ് കമ്മിറ്റി (${Object.keys(u.committee||{}).length})</summary>
              <div style="margin-top:8px">${committeeListHtml(u.committee,'unit',ue,'add-member',{level:'unit',sectorId:sid,unitId:uid_})}</div>
            </details>
          </div>`;
        }).join('')}
        ${editable? `<button class="btn btn-sm btn-outline" data-action="add-unit" data-sector="${sid}">+ യൂണിറ്റ് ചേർക്കുക</button>`:''}
      </div>
    </div>`;
  });
  html += `</div>`;
  if(canEditDivision){
    html += `<button class="btn btn-primary" data-action="add-sector">+ പുതിയ സെക്ടർ ചേർക്കുക</button>
    <button class="btn btn-outline" style="margin-top:8px" data-action="bulk-import">+ ബൾക്ക് ആയി സെക്ടറുകളും യൂണിറ്റുകളും ചേർക്കുക</button>`;
  }
  return html;
}

function memberFormModal(ctx, existing){
  ctx = ctx||{};
  let dutyField='';
  if(ctx.level==='division'){
    const sIds=Object.keys(S.sectors).sort((a,b)=>(S.sectors[a].order||0)-(S.sectors[b].order||0));
    dutyField = `<div class="field"><label>ഏൽപ്പിച്ച സെക്ടർ (ഓപ്ഷണൽ — ഈ ഭാരവാഹിയുടെ ചുമതലയിലുള്ള സെക്ടർ)</label>
      <select class="select" id="mAssignedSector">
        <option value="">— ഇല്ല —</option>
        ${sIds.map(sid=>`<option value="${sid}" ${existing&&existing.assignedSectorId===sid?'selected':''}>${esc(S.sectors[sid].name)}</option>`).join('')}
      </select></div>`;
  } else if(ctx.level==='sector'){
    const uIds=Object.keys(S.units).filter(id=>S.units[id].sectorId===ctx.sectorId).sort((a,b)=>(S.units[a].order||0)-(S.units[b].order||0));
    dutyField = `<div class="field"><label>ഏൽപ്പിച്ച യൂണിറ്റ് (ഓപ്ഷണൽ — ഈ ഭാരവാഹിയുടെ ചുമതലയിലുള്ള യൂണിറ്റ്)</label>
      <select class="select" id="mAssignedUnit">
        <option value="">— ഇല്ല —</option>
        ${uIds.map(uid_=>`<option value="${uid_}" ${existing&&existing.assignedUnitId===uid_?'selected':''}>${esc(S.units[uid_].name)}</option>`).join('')}
      </select></div>`;
  }
  openModal(existing? 'ഭാരവാഹിയെ തിരുത്തുക':'ഭാരവാഹിയെ ചേർക്കുക', `
    <div class="field"><label>പേര്</label><input class="input" id="mName" value="${esc(existing?existing.name:'')}"></div>
    <div class="field"><label>പദവി (റോൾ / ഡ്യൂട്ടി)</label><input class="input" id="mRole" value="${esc(existing?existing.role:'')}" placeholder="പ്രസിഡന്റ് / സെക്രട്ടറി / ട്രഷറർ..."></div>
    <div class="field"><label>ഫോൺ (ഓപ്ഷണൽ)</label><input class="input" id="mPhone" value="${esc(existing?existing.phone:'')}"></div>
    ${dutyField}
    <div class="field"><label class="small muted">ആക്‌സസ് കോഡ് (ഭാരവാഹിക്ക് ലോഗിൻ ചെയ്യാൻ)</label>
      <div class="row"><input class="input" id="mCode" maxlength="8" value="${esc(existing&&existing.code?existing.code:'')}" style="text-transform:uppercase;letter-spacing:2px"><button class="btn btn-sm btn-ghost" data-action="gen-code">പുതിയത്</button></div>
      <div class="small muted" style="margin-top:4px">കോഡ് കൃത്യം 8 അക്ഷരം ആയിരിക്കണം</div></div>
    <button class="btn btn-primary" data-action="save-member" data-ctx='${esc(JSON.stringify(ctx))}' data-existing="${existing?'1':'0'}">സേവ് ചെയ്യുക</button>
  `);
}
function saveMember(ctx, isEdit){
  const name=document.getElementById('mName').value.trim();
  const role=document.getElementById('mRole').value.trim();
  const phone=document.getElementById('mPhone').value.trim();
  const codeEl=document.getElementById('mCode');
  let code=codeEl?codeEl.value.trim().toUpperCase():'';
  if(!name){toast('പേര് നൽകുക');return;}
  if(!code) code=genCode();
  code=code.slice(0,8);
  if(code.length<8){ toast('കോഡ് കൃത്യം 8 അക്ഷരം വേണം'); return; }
  const rec={name,role,phone,code};
  if(ctx.level==='division'){
    const v=document.getElementById('mAssignedSector'); if(v && v.value) rec.assignedSectorId=v.value;
  } else if(ctx.level==='sector'){
    const v=document.getElementById('mAssignedUnit'); if(v && v.value) rec.assignedUnitId=v.value;
  }
  let bucket;
  if(ctx.level==='division') bucket=S.committee.division;
  else if(ctx.level==='sector') bucket=S.sectors[ctx.sectorId].committee = S.sectors[ctx.sectorId].committee||{};
  else bucket=S.units[ctx.unitId].committee = S.units[ctx.unitId].committee||{};
  const id = ctx.id || uid();
  bucket[id]=rec;
  pushSoon(); closeModal(); render(); toast('സേവ് ചെയ്തു');
}
function delMember(ctx){
  let bucket;
  if(ctx.level==='division') bucket=S.committee.division;
  else if(ctx.level==='sector') bucket=S.sectors[ctx.sectorId].committee;
  else bucket=S.units[ctx.unitId].committee;
  if(bucket) delete bucket[ctx.id];
  pushSoon(); render(); toast('നീക്കം ചെയ്തു');
}
function sectorFormModal(existing,id){
  openModal(existing?'സെക്ടർ തിരുത്തുക':'പുതിയ സെക്ടർ', `
    <div class="field"><label>സെക്ടർ പേര്</label><input class="input" id="secName" value="${esc(existing?existing.name:'')}"></div>
    <button class="btn btn-primary" data-action="save-sector" data-id="${id||''}">സേവ് ചെയ്യുക</button>
  `);
}
function saveSector(id){
  const name=document.getElementById('secName').value.trim();
  if(!name){toast('പേര് നൽകുക');return;}
  if(id){ S.sectors[id].name=name; }
  else { const nid=uid(); S.sectors[nid]={name,order:Object.keys(S.sectors).length,committee:{}}; }
  pushSoon(); closeModal(); render(); toast('സേവ് ചെയ്തു');
}
function delSector(id){
  if(!confirm2('ഈ സെക്ടറും അതിനു കീഴിലെ എല്ലാ യൂണിറ്റുകളും നീക്കം ചെയ്യണോ?'))return;
  delete S.sectors[id];
  Object.keys(S.units).forEach(uid_=>{ if(S.units[uid_].sectorId===id) delete S.units[uid_]; });
  pushSoon(); render(); toast('നീക്കം ചെയ്തു');
}
function unitFormModal(existing,id,sectorId){
  openModal(existing?'യൂണിറ്റ് തിരുത്തുക':'പുതിയ യൂണിറ്റ്', `
    <div class="field"><label>യൂണിറ്റ് പേര്</label><input class="input" id="unitName" value="${esc(existing?existing.name:'')}"></div>
    <button class="btn btn-primary" data-action="save-unit" data-id="${id||''}" data-sector="${sectorId}">സേവ് ചെയ്യുക</button>
  `);
}
function saveUnit(id,sectorId){
  const name=document.getElementById('unitName').value.trim();
  if(!name){toast('പേര് നൽകുക');return;}
  if(id){ S.units[id].name=name; }
  else { const nid=uid(); const count=Object.keys(S.units).filter(u=>S.units[u].sectorId===sectorId).length;
    S.units[nid]={sectorId,name,order:count,committee:{}}; }
  pushSoon(); closeModal(); render(); toast('സേവ് ചെയ്തു');
}
function delUnit(id){
  if(!confirm2('ഈ യൂണിറ്റ് നീക്കം ചെയ്യണോ?'))return;
  delete S.units[id];
  pushSoon(); render(); toast('നീക്കം ചെയ്തു');
}
function confirm2(msg){ return window.confirm(msg); }

/* ---------------- bulk import: paste "*SECTOR*" + numbered unit lists ---------------- */
function parseBulkHierarchy(text){
  const lines = String(text||'').split('\n').map(l=>l.trim()).filter(l=>l.length);
  const sectors=[]; let cur=null;
  lines.forEach(line=>{
    const numMatch = line.match(/^\d+\s*[\.\)]\s*(.+)$/);
    if(numMatch){
      const name = numMatch[1].trim();
      if(name){ if(!cur){ cur={sectorName:'പുതിയ സെക്ടർ',units:[]}; sectors.push(cur); } cur.units.push(name); }
    } else {
      const name = line.replace(/^\*+|\*+$/g,'').trim();
      if(name){ cur={sectorName:name, units:[]}; sectors.push(cur); }
    }
  });
  return sectors.filter(s=>s.sectorName);
}
function bulkImportModal(){
  openModal('ബൾക്ക് ആയി സെക്ടറുകളും യൂണിറ്റുകളും ചേർക്കുക', `
    <p class="small muted">താഴെ, സെക്ടറിന്റെ പേര് ഒരു വരിയിൽ (ആവശ്യമെങ്കിൽ *...* എന്ന് ചുറ്റിയും ആവാം), അതിന് താഴെ ഓരോ യൂണിറ്റും "1. പേര്" എന്ന രൂപത്തിൽ ഇടുക. നേരത്തെ ചേർത്ത അതേ പേരുള്ള സെക്ടറുകൾ/യൂണിറ്റുകൾ ആവർത്തിച്ച് ചേർക്കില്ല.</p>
    <div class="field"><textarea id="bulkText" style="min-height:260px;font-family:monospace;font-size:13px">${esc(BULK_SEED_TEXT)}</textarea></div>
    <button class="btn btn-primary" data-action="confirm-bulk-import">ഇംപോർട്ട് ചെയ്യുക</button>
  `);
}
function confirmBulkImport(){
  const text=document.getElementById('bulkText').value;
  const parsed=parseBulkHierarchy(text);
  if(parsed.length===0){ toast('ഒന്നും കണ്ടെത്താനായില്ല'); return; }
  let newSectors=0,newUnits=0,skippedUnits=0;
  parsed.forEach(ps=>{
    let sid = Object.keys(S.sectors).find(id=>S.sectors[id].name.toLowerCase()===ps.sectorName.toLowerCase());
    if(!sid){
      sid=uid();
      S.sectors[sid]={name:ps.sectorName,order:Object.keys(S.sectors).length,committee:{}};
      newSectors++;
    }
    ps.units.forEach(uname=>{
      const existingUnit = Object.keys(S.units).find(id=>S.units[id].sectorId===sid && S.units[id].name.toLowerCase()===uname.toLowerCase());
      if(existingUnit){ skippedUnits++; return; }
      const count=Object.keys(S.units).filter(u=>S.units[u].sectorId===sid).length;
      S.units[uid()]={sectorId:sid,name:uname,order:count,committee:{}};
      newUnits++;
    });
  });
  pushSoon(); closeModal(); render();
  toast(`${newSectors} പുതിയ സെക്ടർ, ${newUnits} പുതിയ യൂണിറ്റ് ചേർത്തു${skippedUnits?` (${skippedUnits} നേരത്തെ ഉണ്ടായിരുന്നതിനാൽ ഒഴിവാക്കി)`:''}`);
}
const BULK_SEED_TEXT = `*KOLACHERI SECTOR*
1. URUMBIYIL
2. PATTAYAM
3. PANNIYANKANDI
4. PAMBURUTHI
5. PALLIPARAMBA
6. NARATH
7. KODIPOYIL
8. Sidheeq Nagar
9. KAMBIL TOWN
10. ALINKEEL
11. Edakkaithod
12. Kolacheri

*MAYYIL SECTOR*
1. PERUVANGOOR
2. PAZHASSI
3. PAVANNOOR
4. PALLIMUKK
5. NIRATHUPALAM
6. KUTTIYANKUNN
7. KOTTAYAD
8. KANDAKKAI
9. KADOOR EAST
10. ETTEYAR
11. ETTAM MAIL
12. KADOOR WEST
13. KANDAKKAIPPARAMB

*KUTTIYATTUR SECTOR*
1. VILLEGE MUKK
2. VESHALA
3. THARIYERI
4. THANDAPPURAM
5. PARAL
6. PALLIYATH
7. EDAVACHAL
8. CHOLA
9. CHERUVATHALA MOTTA
10. KOROTH

*CHELERI SECTOR*
1. VADAKKE MOTTA
2. Noonjeri
3. MALOTT
4. KAYYAMKODE
5. KANNADIPPARAMB
6. DALIL
7. CHELERI
8. PULLOOPPI
9. VARAM ROAD

*KAYARALAM SECTOR*
1. THAILAVALAPP
2. POYYUR
3. PERUMACHERI
4. PALATHUNKARA
5. ORAPPODI
6. NELLKKAPPALAM
7. NANIYOOR Namb ram
8. KOTTAPPOYIL
9. KOTTALI
10. KORALAYI
11. KAYARALAM MOTTA
12. KARAKKANDAM
13. MULLAKKODI`;

/* ---------------- PROGRAMS ---------------- */
function programsView(){
  const canAdd = SESSION.scope==='division' || SESSION.scope==='sector';
  const progs = activeProgramsFor();
  const visible = progs.filter(p=>{
    if(p.scope==='division') return SESSION.scope==='division';
    if(SESSION.scope==='division') return true;
    if(SESSION.scope==='sector') return programAppliesToSector(p,SESSION.sectorId);
    if(SESSION.scope==='unit') return p.scope==='allUnits' && programAppliesToSector(p,S.units[SESSION.unitId].sectorId);
    return false;
  });
  return `${topbar('പദ്ധതികൾ')}
  ${canAdd? `<button class="btn btn-primary" style="margin-bottom:12px" data-action="add-program">+ പുതിയ പദ്ധതി ചേർക്കുക</button>`:''}
  ${visible.length===0? `<div class="card"><div class="empty">പദ്ധതികൾ ഒന്നും ഇല്ല</div></div>`:''}
  ${visible.map(p=>{
    const sectorLabel = p.scope==='division'? '★ ഡിവിഷൻ തലത്തിൽ' : (p.allSectors? '★ എല്ലാ സെക്ടറുകളും' : (S.sectors[p.sectorId]?S.sectors[p.sectorId].name:'?'));
    let statusChip='', doneCount=0, totalCount=0;
    if(p.scope==='division'){
      totalCount=1; doneCount = isProgramDone(p,'DIVISION')?1:0;
      const overdue = todayISO()>p.endDate && !doneCount;
      statusChip = overdue? `<span class="chip danger">അടിയന്തിരം</span>` : (doneCount? `<span class="chip ok">പൂർത്തിയായി</span>`:`<span class="chip">നടക്കുന്നു</span>`);
    } else if(p.scope==='allUnits'){
      const uids=programUnitIds(p);
      totalCount=uids.length;
      doneCount=uids.filter(id=>isProgramDone(p,id)).length;
      const overdue = todayISO()>p.endDate && doneCount<totalCount;
      statusChip = overdue? `<span class="chip danger">അടിയന്തിരം</span>` : (doneCount===totalCount&&totalCount>0? `<span class="chip ok">പൂർത്തിയായി</span>`:`<span class="chip">നടക്കുന്നു</span>`);
    } else {
      const sids=programSectorIds(p);
      const doneSids=sids.filter(sid=>isProgramDone(p,sid));
      doneCount=doneSids.length; totalCount=sids.length;
      const overdue = todayISO()>p.endDate && doneCount<totalCount;
      statusChip = overdue? `<span class="chip danger">അടിയന്തിരം</span>` : (doneCount===totalCount? `<span class="chip ok">പൂർത്തിയായി</span>`:`<span class="chip">നടക്കുന്നു</span>`);
    }
    const scopeLabel = p.scope==='division'? 'ആഭ്യന്തരം' : (p.scope==='allUnits'?'എല്ലാ യൂണിറ്റുകളും':'സെക്ടർ തലത്തിൽ');
    return `<div class="card" data-action="open-program" data-id="${p.id}" style="cursor:pointer">
      <div class="row"><h3>${esc(p.title)}</h3>${statusChip}</div>
      ${p.category? `<span class="chip gold" style="margin-bottom:4px">${esc(p.category)}</span>`:''}
      <div class="small muted">${esc(sectorLabel)} · ${scopeLabel}</div>
      <div class="small muted">${fmtDate(p.startDate)} → ${fmtDate(p.endDate)}</div>
      ${totalCount>1? `<div class="small" style="margin-top:4px">പൂർത്തിയാക്കിയത്: ${doneCount}/${totalCount}</div>`:''}
    </div>`;
  }).join('')}
  `;
}
function categoryNames(){
  return Object.keys(S.categories).map(id=>S.categories[id].name).sort((a,b)=>a.localeCompare(b,'ml'));
}
function categorySuggestionsHtml(filterText){
  const all=categoryNames();
  const f=(filterText||'').trim().toLowerCase();
  const matches = f? all.filter(n=>n.toLowerCase().includes(f)) : all;
  if(matches.length===0) return `<div class="small muted" style="padding:6px 2px">${f? 'പുതിയ കാറ്റഗറി ആയി ചേർക്കും':'ഇതുവരെ കാറ്റഗറികൾ ഒന്നും ചേർത്തിട്ടില്ല'}</div>`;
  return matches.map(n=>`<button type="button" class="chip" style="margin:3px 4px 3px 0;cursor:pointer" data-action="pick-category" data-name="${esc(n)}">${esc(n)}</button>`).join('');
}
function programFormModal(existing){
  const sessScope = SESSION.scope;
  const sIds = sessScope==='sector' ? [SESSION.sectorId] : visibleSectorIds();
  const sectorSelVal = existing? (existing.allSectors?'ALL':existing.sectorId) : (sessScope==='sector'? SESSION.sectorId : '');
  const existingScope = existing? existing.scope : 'allUnits';
  const taskText = existing && existing.tasks && existing.tasks.length? existing.tasks.map(t=>t.text).join('\n') : '';
  openModal(existing?'പദ്ധതി തിരുത്തുക':'പുതിയ പദ്ധതി', `
    <div class="field"><label>പദ്ധതിയുടെ പേര്</label><input class="input" id="pTitle" value="${esc(existing?existing.title:'')}"></div>
    <div class="field"><label>കാറ്റഗറി (വിഷയം)</label>
      <input class="input" id="pCategory" placeholder="ഉദാ: വിദ്യാഭ്യാസപരം, കലാസാഹിത്യം..." autocomplete="off" value="${esc(existing?existing.category||'':'')}">
      <div id="pCategorySuggestions" class="pill-grid" style="margin-top:6px">${categorySuggestionsHtml('')}</div>
    </div>
    <div class="field"><label>പരിധി</label><select class="select" id="pScope">
      ${sessScope==='division'? `<option value="division" ${existingScope==='division'?'selected':''}>★ ഡിവിഷൻ തലത്തിൽ മാത്രം (സെക്ടർ/യൂണിറ്റ് ഇല്ലാതെ)</option>`:''}
      <option value="allUnits" ${existingScope==='allUnits'?'selected':''}>തിരഞ്ഞെടുത്ത സെക്ടറി(ന്റെ/കളു)ടെ എല്ലാ യൂണിറ്റുകളും</option>
      <option value="sector" ${existingScope==='sector'?'selected':''}>സെക്ടർ തലത്തിൽ മാത്രം</option>
    </select></div>
    <div class="field" id="pSectorField"><label>സെക്ടർ</label><select class="select" id="pSector">
      ${sessScope==='division' && sIds.length>1? `<option value="ALL" ${sectorSelVal==='ALL'?'selected':''}>★ എല്ലാ സെക്ടറുകളും</option>`:''}
      ${sIds.map(sid=>`<option value="${sid}" ${sectorSelVal===sid?'selected':''}>${esc(S.sectors[sid].name)}</option>`).join('')}
    </select></div>
    <div class="row">
      <div class="field" style="flex:1"><label>തുടങ്ങുന്ന തീയതി</label><input class="input" type="date" id="pStart" value="${existing?existing.startDate:todayISO()}"></div>
      <div class="field" style="flex:1"><label>അവസാന തീയതി</label><input class="input" type="date" id="pEnd" value="${existing?existing.endDate:todayISO()}"></div>
    </div>
    <div class="field"><label>എങ്ങനെ നടപ്പിലാക്കണം (വിവരണം)</label><textarea id="pDesc">${esc(existing?existing.desc||'':'')}</textarea></div>
    <div class="field"><label>താഴേക്കുള്ള നിർദ്ദേശങ്ങൾ / ചോദ്യങ്ങൾ (ഓപ്ഷണൽ — ഓരോന്നും ഒരു വരിയിൽ. ഉദാ: "നിർദ്ദേശം യൂണിറ്റിലേക്ക് കൈമാറിയോ?", "വാഹന സൗകര്യം ഏർപ്പെടുത്തിയോ?")</label>
      <textarea id="pTasks" placeholder="ഓരോ വരിയിലും ഓരോ ചോദ്യം/നിർദ്ദേശം">${esc(taskText)}</textarea>
    </div>
    <button class="btn btn-primary" data-action="save-program" data-pid="${existing?existing.id:''}">${existing?'അപ്ഡേറ്റ് ചെയ്യുക':'പ്രസിദ്ധീകരിക്കുക'}</button>
  `, {onMount:(root)=>{
    const inp = root.querySelector('#pCategory');
    inp.addEventListener('input', ()=>{
      root.querySelector('#pCategorySuggestions').innerHTML = categorySuggestionsHtml(inp.value);
    });
    const scopeSel = root.querySelector('#pScope');
    const sectorField = root.querySelector('#pSectorField');
    const toggleSector=()=>{ sectorField.style.display = scopeSel.value==='division' ? 'none' : ''; };
    scopeSel.addEventListener('change', toggleSector);
    toggleSector();
  }});
}
function pickCategory(name){
  const inp=document.getElementById('pCategory');
  if(inp) inp.value=name;
  document.getElementById('pCategorySuggestions').innerHTML = categorySuggestionsHtml(name);
}
function ensureCategory(name){
  name=(name||'').trim();
  if(!name) return '';
  const existing = Object.keys(S.categories).find(id=>S.categories[id].name.toLowerCase()===name.toLowerCase());
  if(existing) return S.categories[existing].name;
  const id=uid();
  S.categories[id]={name};
  return name;
}
function saveProgram(existingId){
  const title=document.getElementById('pTitle').value.trim();
  const categoryRaw=document.getElementById('pCategory').value.trim();
  const scope=document.getElementById('pScope').value;
  let sectorSel = scope==='division' ? '' : document.getElementById('pSector').value;
  if(SESSION.scope==='sector' && scope!=='division') sectorSel = SESSION.sectorId; // sectors can only target their own units/sector
  const allSectors = scope!=='division' && sectorSel==='ALL';
  const sectorId = scope==='division' ? null : (allSectors? null : sectorSel);
  const startDate=document.getElementById('pStart').value;
  const endDate=document.getElementById('pEnd').value;
  const desc=document.getElementById('pDesc').value.trim();
  const tasksText=document.getElementById('pTasks').value;
  if(!title||!startDate||!endDate||(scope!=='division' && !sectorSel)){toast('എല്ലാ വിവരങ്ങളും നൽകുക');return;}
  const category = ensureCategory(categoryRaw);
  if(existingId && S.programs[existingId]){
    const p=S.programs[existingId];
    const tasks = parseTasksPreserving(tasksText, p.tasks||[]);
    Object.assign(p,{title,category,desc,scope,sectorId,allSectors,startDate,endDate,tasks});
    pushSoon(); closeModal(); UI.tab='programs'; UI.view=null; render(); toast('പദ്ധതി അപ്ഡേറ്റ് ചെയ്തു');
  } else {
    const tasks = parseTasksPreserving(tasksText, []);
    const id=uid();
    S.programs[id]={id,title,category,desc,scope,sectorId,allSectors,startDate,endDate,createdAt:Date.now(),createdBy:SESSION.name,createdByScope:SESSION.scope,tasks,completions:{}};
    pushSoon(); closeModal(); UI.tab='programs'; render(); toast('പദ്ധതി പ്രസിദ്ധീകരിച്ചു');
  }
}
function delProgram(pid){
  if(!confirm2('ഈ പദ്ധതി പൂർണ്ണമായി നീക്കം ചെയ്യണോ? ഇതിന്റെ പൂർത്തിയാക്കൽ വിവരങ്ങളും നഷ്ടപ്പെടും.'))return;
  delete S.programs[pid];
  pushSoon(); UI.view=null; UI.programId=null; UI.tab='programs'; render(); toast('പദ്ധതി നീക്കം ചെയ്തു');
}
function programDetailView(pid){
  const p=S.programs[pid];
  if(!p) { UI.view=null; return programsView(); }
  const sectorLabel = p.scope==='division'? '★ ഡിവിഷൻ തലത്തിൽ' : (p.allSectors? '★ എല്ലാ സെക്ടറുകളും' : (S.sectors[p.sectorId]?S.sectors[p.sectorId].name:''));
  let body='';
  if(p.scope==='division'){
    const c=p.completions&&p.completions['DIVISION'];
    const done = c && c.date;
    const can = SESSION.scope==='division';
    body = `<div class="list-row">
      <div><b>ഡിവിഷൻ</b>${done? `<div class="meta">പൂർത്തിയാക്കിയത്: ${fmtDate(c.date)}${c.note?' · '+esc(c.note):''}</div>`:''}</div>
      ${done? `<span class="chip ok">പൂർത്തിയായി</span>` : (can? `<button class="btn btn-sm btn-primary" data-action="mark-done" data-pid="${pid}" data-uid="DIVISION">പൂർത്തിയായി രേഖപ്പെടുത്തുക</button>`:`<span class="chip danger">ബാക്കി</span>`)}
    </div>`;
  } else if(p.scope==='allUnits'){
    const sids=programSectorIds(p).sort((a,b)=>(S.sectors[a].order||0)-(S.sectors[b].order||0));
    body = sids.map(sid=>{
      const uids=Object.keys(S.units).filter(id=>S.units[id].sectorId===sid).sort((a,b)=>(S.units[a].order||0)-(S.units[b].order||0));
      const rows = uids.map(uid_=>{
        const u=S.units[uid_]; const c=p.completions&&p.completions[uid_]; const done=c&&c.date;
        const can = canEditUnit(uid_);
        return `<div class="list-row">
          <div><b>${esc(u.name)}</b>${done? `<div class="meta">പൂർത്തിയാക്കിയത്: ${fmtDate(c.date)}${c.note?' · '+esc(c.note):''}</div>`:''}</div>
          ${done? `<span class="chip ok">പൂർത്തിയായി</span>` : (can? `<button class="btn btn-sm btn-primary" data-action="mark-done" data-pid="${pid}" data-uid="${uid_}">പൂർത്തിയായി രേഖപ്പെടുത്തുക</button>`:`<span class="chip danger">ബാക്കി</span>`)}
        </div>`;
      }).join('');
      return p.allSectors? `<div style="margin-bottom:6px"><div class="small muted" style="font-weight:700;margin:6px 0 2px">${esc(S.sectors[sid].name)}</div>${rows}</div>` : rows;
    }).join('');
  } else {
    const sids=programSectorIds(p).sort((a,b)=>(S.sectors[a].order||0)-(S.sectors[b].order||0));
    body = sids.map(sid=>{
      const c=p.completions&&p.completions[sid]; const done=c&&c.date;
      const can=canEditSector(sid);
      return `<div class="list-row"><div><b>${esc(S.sectors[sid]?S.sectors[sid].name:'')}</b>${done? `<div class="meta">പൂർത്തിയാക്കിയത്: ${fmtDate(c.date)}${c.note?' · '+esc(c.note):''}</div>`:''}</div>
        ${done? `<span class="chip ok">പൂർത്തിയായി</span>` : (can? `<button class="btn btn-sm btn-primary" data-action="mark-done" data-pid="${pid}" data-uid="${sid}">പൂർത്തിയായി രേഖപ്പെടുത്തുക</button>`:`<span class="chip danger">ബാക്കി</span>`)}
      </div>`;
    }).join('');
  }
  const canManage = SESSION.scope==='division' || (SESSION.scope==='sector' && p.createdByScope==='sector' && p.sectorId===SESSION.sectorId);
  return `<div class="topbar"><button class="iconbtn" data-action="back-program">←</button><h2 style="font-size:16px">${esc(p.title)}</h2>
    ${canManage? `<div class="pill-grid"><button class="btn btn-sm btn-ghost" data-action="edit-program" data-id="${pid}">തിരുത്തുക</button><button class="btn btn-sm btn-danger" data-action="del-program" data-id="${pid}">നീക്കം</button></div>` : `<span></span>`}
  </div>
  <div class="card">
    ${p.category? `<span class="chip gold" style="margin-bottom:6px">${esc(p.category)}</span>`:''}
    <div class="small muted">${esc(sectorLabel)} · ${fmtDate(p.startDate)} → ${fmtDate(p.endDate)}</div>
    ${p.desc? `<p class="small" style="margin-top:8px">${esc(p.desc)}</p>`:''}
  </div>
  <div class="card"><h3>സ്ഥിതി</h3>${body}</div>
  ${taskChecklistHtml(p)}`;
}
function markDone(pid,unitId){
  const p=S.programs[pid]; if(!p) return;
  p.completions=p.completions||{};
  // optional attendance tick via modal. `unitId` is either an actual sectorId
  // (program scope==='sector') or a unit id (scope==='allUnits').
  const pool = attendeePoolFor(unitId);
  openModal('പൂർത്തിയാക്കിയത് രേഖപ്പെടുത്തുക', `
    <div class="field"><label>തീയതി</label><input class="input" type="date" id="doneDate" value="${todayISO()}"></div>
    <div class="field"><label>കുറിപ്പ് (ഓപ്ഷണൽ)</label><textarea id="doneNote"></textarea></div>
    <div class="field"><label>പങ്കെടുത്തവർ</label>
      <div id="doneAttList">${attendeeChecklistHtml(pool.committee, pool.members, 'att')}</div>
      ${adhocAddRowHtml(pool.ctx, 'doneAttList', 'doneAdhocName', 'att')}
    </div>
    <button class="btn btn-primary" data-action="confirm-mark-done" data-pid="${pid}" data-uid="${unitId}">സേവ് ചെയ്യുക</button>
  `);
}
function confirmMarkDone(pid,unitId){
  const p=S.programs[pid];
  const date=document.getElementById('doneDate').value||todayISO();
  const note=document.getElementById('doneNote').value.trim();
  const att={};
  document.querySelectorAll('[data-att]').forEach(cb=>{ if(cb.checked) att[cb.getAttribute('data-att')]=true; });
  p.completions=p.completions||{};
  const prevTicks = (p.completions[unitId]&&p.completions[unitId].taskTicks) || undefined;
  p.completions[unitId]={date,note,attendance:att,markedBy:SESSION.name};
  if(prevTicks) p.completions[unitId].taskTicks=prevTicks;
  pushSoon(); closeModal(); render(); toast('രേഖപ്പെടുത്തി');
}

/* ---------------- MEETINGS (secretariat + executive) ---------------- */
function meetingsView(){
  const scope=SESSION.scope;
  let cards=[];
  if(scope==='division'){
    cards.push({key:'secretariat|division',label:'ഡിവിഷൻ സെക്രട്ടറിയേറ്റ്'});
    cards.push({key:'executive|division',label:'ഡിവിഷൻ എക്സിക്യൂട്ടീവ്'});
    Object.keys(S.sectors).forEach(sid=>{
      cards.push({key:'secretariat|sector|'+sid,label:S.sectors[sid].name+' സെക്രട്ടറിയേറ്റ്'});
      cards.push({key:'executive|sector|'+sid,label:S.sectors[sid].name+' എക്സിക്യൂട്ടീവ്'});
    });
    Object.keys(S.units).forEach(uid_=>{
      cards.push({key:'secretariat|unit|'+uid_,label:S.units[uid_].name+' സെക്രട്ടറിയേറ്റ്'});
      cards.push({key:'executive|unit|'+uid_,label:S.units[uid_].name+' എക്സിക്യൂട്ടീവ്'});
    });
  } else if(scope==='sector'){
    cards.push({key:'secretariat|sector|'+SESSION.sectorId,label:'സെക്ടർ സെക്രട്ടറിയേറ്റ്'});
    cards.push({key:'executive|sector|'+SESSION.sectorId,label:'സെക്ടർ എക്സിക്യൂട്ടീവ്'});
    Object.keys(S.units).filter(id=>S.units[id].sectorId===SESSION.sectorId).forEach(uid_=>{
      cards.push({key:'secretariat|unit|'+uid_,label:S.units[uid_].name+' സെക്രട്ടറിയേറ്റ്'});
      cards.push({key:'executive|unit|'+uid_,label:S.units[uid_].name+' എക്സിക്യൂട്ടീവ്'});
    });
  } else if(scope==='unit'){
    cards.push({key:'secretariat|unit|'+SESSION.unitId,label:'യൂണിറ്റ് സെക്രട്ടറിയേറ്റ്'});
    cards.push({key:'executive|unit|'+SESSION.unitId,label:'യൂണിറ്റ് എക്സിക്യൂട്ടീവ്'});
  }
  return `${topbar('യോഗങ്ങൾ')}
  ${cards.map(c=>{
    const n=meetingBucket(c.key)?Object.keys(meetingBucket(c.key)).length:0;
    return `<div class="card" style="cursor:pointer" data-action="open-meeting-bucket" data-key="${c.key}">
      <div class="row"><h3>${esc(c.label)}</h3><span class="chip">${n} യോഗങ്ങൾ</span></div>
    </div>`;
  }).join('')}`;
}
function meetingBucket(key){
  const parts=key.split('|');
  if(parts[0]==='secretariat'){
    if(parts[1]==='division') return S.secretariat.division;
    if(parts[1]==='sector') return S.secretariat.sector[parts[2]] = S.secretariat.sector[parts[2]]||{};
    if(parts[1]==='unit') return S.secretariat.unit[parts[2]] = S.secretariat.unit[parts[2]]||{};
  } else {
    if(parts[1]==='division') return S.executive.division;
    if(parts[1]==='sector') return S.executive.sector[parts[2]] = S.executive.sector[parts[2]]||{};
    if(parts[1]==='unit') return S.executive.unit[parts[2]] = S.executive.unit[parts[2]]||{};
  }
  return {};
}
function meetingDetailListView(){
  const key=UI.meetView;
  const bucket=meetingBucket(key);
  const parts=key.split('|');
  const label = parts[0]==='secretariat'?'സെക്രട്ടറിയേറ്റ്':'എക്സിക്യൂട്ടീവ്';
  const meetings=Object.keys(bucket).map(id=>Object.assign({id},bucket[id])).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  return `<div class="topbar"><button class="iconbtn" data-action="back-meeting">←</button><h2 style="font-size:16px">${esc(label)}</h2><span></span></div>
  <button class="btn btn-primary" style="margin-bottom:12px" data-action="add-meeting" data-key="${key}">+ പുതിയ യോഗം ചേർക്കുക</button>
  ${meetings.length===0? `<div class="card"><div class="empty">യോഗങ്ങൾ ഒന്നും ചേർത്തിട്ടില്ല</div></div>`:''}
  ${meetings.map(m=>`<div class="card">
    <div class="row"><h3>${fmtDate(m.date)} ${m.time?'· '+esc(m.time):''}</h3>
      <button class="btn btn-sm btn-danger" data-action="del-meeting" data-key="${key}" data-id="${m.id}">നീക്കം</button></div>
    <div class="small muted" style="margin-top:4px"><b>അജണ്ട:</b> ${esc(m.agenda||'-')}</div>
    <div class="small muted"><b>ചർച്ച:</b> ${esc(m.discussion||'-')}</div>
    <div class="small muted">പങ്കെടുത്തവർ: ${Object.keys(m.attendance||{}).length}</div>
  </div>`).join('')}`;
}
function meetingFormModal(key){
  const parts=key.split('|');
  let committee={}, ctx;
  if(parts[1]==='division'){ committee=S.committee.division; ctx={level:'division'}; }
  else if(parts[1]==='sector'){ committee=S.sectors[parts[2]].committee||{}; ctx={level:'sector',sectorId:parts[2]}; }
  else { committee=S.units[parts[2]].committee||{}; ctx={level:'unit',unitId:parts[2]}; }
  const members = membersBucket(ctx);
  openModal('പുതിയ യോഗം', `
    <div class="row">
      <div class="field" style="flex:1"><label>തീയതി</label><input class="input" type="date" id="mtDate" value="${todayISO()}"></div>
      <div class="field" style="flex:1"><label>സമയം</label><input class="input" type="time" id="mtTime"></div>
    </div>
    <div class="field"><label>അജണ്ട</label><textarea id="mtAgenda"></textarea></div>
    <div class="field"><label>ചർച്ചാ വിഷയങ്ങൾ</label><textarea id="mtDiscussion"></textarea></div>
    <div class="field"><label>പങ്കെടുത്തവർ</label>
      <div id="mtAttList">${attendeeChecklistHtml(committee, members, 'matt')}</div>
      ${adhocAddRowHtml(ctx, 'mtAttList', 'mtAdhocName', 'matt')}
    </div>
    <button class="btn btn-primary" data-action="save-meeting" data-key="${key}">സേവ് ചെയ്യുക</button>
  `);
}
function saveMeeting(key){
  const date=document.getElementById('mtDate').value;
  const time=document.getElementById('mtTime').value;
  const agenda=document.getElementById('mtAgenda').value.trim();
  const discussion=document.getElementById('mtDiscussion').value.trim();
  const att={};
  document.querySelectorAll('[data-matt]').forEach(cb=>{ if(cb.checked) att[cb.getAttribute('data-matt')]=true; });
  if(!date){toast('തീയതി നൽകുക');return;}
  const bucket=meetingBucket(key);
  const id=uid();
  bucket[id]={date,time,agenda,discussion,attendance:att,createdBy:SESSION.name};
  pushSoon(); closeModal(); UI.meetView=key; render(); toast('യോഗം ചേർത്തു');
}
function delMeeting(key,id){
  if(!confirm2('ഈ യോഗം നീക്കം ചെയ്യണോ?'))return;
  const bucket=meetingBucket(key);
  delete bucket[id];
  pushSoon(); render(); toast('നീക്കം ചെയ്തു');
}

/* ---------------- REPORTS ---------------- */
function reportsView(){
  const r = UI.report || {range:'all', from:'', to:''};
  return `${topbar('റിപ്പോർട്ട്')}
  <div class="card">
    <h3>തീയതി പരിധി</h3>
    <div class="seg">
      <button data-action="report-range" data-range="all" class="${r.range==='all'?'on':''}">ഇതുവരെ</button>
      <button data-action="report-range" data-range="custom" class="${r.range==='custom'?'on':''}">തീയതി തിരഞ്ഞെടുക്കുക</button>
    </div>
    ${r.range==='custom'? `<div class="row">
      <div class="field" style="flex:1"><label>മുതൽ</label><input class="input" type="date" id="repFrom" value="${r.from}"></div>
      <div class="field" style="flex:1"><label>വരെ</label><input class="input" type="date" id="repTo" value="${r.to}"></div>
    </div><button class="btn btn-sm btn-ghost" data-action="apply-report-range">അപ്ലൈ ചെയ്യുക</button>`:''}
  </div>
  <div class="card">
    <h3>പദ്ധതി സ്ഥിതി റിപ്പോർട്ട്</h3>
    <div class="pill-grid">
      <button class="btn btn-primary btn-sm" data-action="download-report" data-kind="programs">⬇ PDF ഡൗൺലോഡ്</button>
      <button class="btn btn-outline btn-sm" data-action="share-report" data-kind="programs">WhatsApp ഷെയർ</button>
    </div>
  </div>
  <div class="card">
    <h3>യോഗങ്ങളുടെ റിപ്പോർട്ട് (സെക്രട്ടറിയേറ്റ് + എക്സിക്യൂട്ടീവ്)</h3>
    <div class="pill-grid">
      <button class="btn btn-primary btn-sm" data-action="download-report" data-kind="meetings">⬇ PDF ഡൗൺലോഡ്</button>
      <button class="btn btn-outline btn-sm" data-action="share-report" data-kind="meetings">WhatsApp ഷെയർ</button>
    </div>
  </div>`;
}
function inReportRange(dateISO){
  const r=UI.report||{range:'all'};
  if(r.range!=='custom') return true;
  if(r.from && dateISO<r.from) return false;
  if(r.to && dateISO>r.to) return false;
  return true;
}

/* ---------------- event wiring ---------------- */
function wire(){
  document.addEventListener('click', async (e)=>{
    const t = e.target.closest('[data-action]');
    if(!t) return;
    const a = t.getAttribute('data-action');
    switch(a){
      case 'modal-close': closeModal(); break;
      case 'login-mode': UI.loginMode=t.getAttribute('data-mode'); render(); break;
      case 'do-login-code': doLoginCode(); break;
      case 'do-login-admin': doLoginAdmin(); break;
      case 'confirm-set-admin': confirmSetAdmin(); break;
      case 'logout': SESSION=null; idbSet('session',null); UI={tab:'home',view:null}; render(); break;
      case 'nav': UI.tab=t.getAttribute('data-tab'); UI.view=null; UI.meetView=null; render(); break;

      case 'add-member': memberFormModal(JSON.parse(t.getAttribute('data-ctx'))); break;
      case 'edit-member': {
        const ctx=JSON.parse(t.getAttribute('data-ctx'));
        let bucket = ctx.level==='division'?S.committee.division: ctx.level==='sector'?S.sectors[ctx.sectorId].committee: S.units[ctx.unitId].committee;
        memberFormModal(ctx, bucket[ctx.id]);
        break; }
      case 'del-member': delMember(JSON.parse(t.getAttribute('data-ctx'))); break;
      case 'gen-code': document.getElementById('mCode').value=genCode(); break;
      case 'add-adhoc': addAdhocAttendee(t.getAttribute('data-ctx'), t.getAttribute('data-container'), t.getAttribute('data-input'), t.getAttribute('data-attr')); break;
      case 'save-member': {
        const ctx=JSON.parse(t.getAttribute('data-ctx'));
        if(t.getAttribute('data-existing')==='1') ctx.id = ctx.id; // already has id from edit path
        saveMember(ctx, t.getAttribute('data-existing')==='1');
        break; }

      case 'add-sector': sectorFormModal(null,null); break;
      case 'bulk-import': bulkImportModal(); break;
      case 'confirm-bulk-import': confirmBulkImport(); break;
      case 'edit-sector': sectorFormModal(S.sectors[t.getAttribute('data-id')], t.getAttribute('data-id')); break;
      case 'save-sector': saveSector(t.getAttribute('data-id')||null); break;
      case 'del-sector': delSector(t.getAttribute('data-id')); break;
      case 'add-unit': unitFormModal(null,null,t.getAttribute('data-sector')); break;
      case 'edit-unit': { const id=t.getAttribute('data-id'); unitFormModal(S.units[id], id, S.units[id].sectorId); break; }
      case 'save-unit': saveUnit(t.getAttribute('data-id')||null, t.getAttribute('data-sector')); break;
      case 'del-unit': delUnit(t.getAttribute('data-id')); break;

      case 'add-program': programFormModal(); break;
      case 'edit-program': programFormModal(S.programs[t.getAttribute('data-id')]); break;
      case 'del-program': delProgram(t.getAttribute('data-id')); break;
      case 'pick-category': pickCategory(t.getAttribute('data-name')); break;
      case 'save-program': saveProgram(t.getAttribute('data-pid')||null); break;
      case 'open-program': UI.view='detail'; UI.programId=t.getAttribute('data-id'); render(); break;
      case 'back-program': UI.view=null; UI.programId=null; render(); break;
      case 'mark-done': markDone(t.getAttribute('data-pid'), t.getAttribute('data-uid')); break;
      case 'confirm-mark-done': confirmMarkDone(t.getAttribute('data-pid'), t.getAttribute('data-uid')); break;

      case 'open-meeting-bucket': UI.meetView=t.getAttribute('data-key'); render(); break;
      case 'back-meeting': UI.meetView=null; render(); break;
      case 'add-meeting': meetingFormModal(t.getAttribute('data-key')); break;
      case 'save-meeting': saveMeeting(t.getAttribute('data-key')); break;
      case 'del-meeting': delMeeting(t.getAttribute('data-key'), t.getAttribute('data-id')); break;

      case 'report-range': UI.report = Object.assign({range:'all',from:'',to:''}, UI.report, {range:t.getAttribute('data-range')}); render(); break;
      case 'apply-report-range': {
        const from=document.getElementById('repFrom').value, to=document.getElementById('repTo').value;
        UI.report = Object.assign({},UI.report,{from,to}); toast('പരിധി സെറ്റ് ചെയ്തു');
        break; }
      case 'download-report': window.__downloadReport && window.__downloadReport(t.getAttribute('data-kind')); break;
      case 'share-report': window.__shareReport && window.__shareReport(t.getAttribute('data-kind')); break;
    }
  });
  document.addEventListener('change', (e)=>{
    const t=e.target;
    if(t.matches('[data-task-tick]')){
      const pid=t.getAttribute('data-pid'), target=t.getAttribute('data-target'), taskId=t.getAttribute('data-task');
      const p=S.programs[pid]; if(!p) return;
      p.completions=p.completions||{};
      p.completions[target]=p.completions[target]||{};
      p.completions[target].taskTicks = p.completions[target].taskTicks||{};
      p.completions[target].taskTicks[taskId] = t.checked;
      pushSoon();
    }
  });
}

/* ---------------- boot ---------------- */
async function boot(){
  await loadState();
  const savedSession = await idbGet('session');
  if(savedSession) SESSION = savedSession;
  render();
  await pullAll();
  if(SESSION){
    // re-validate session still makes sense against fresh data (e.g. account removed)
    if(SESSION.scope!=='division' && !SESSION.isMasterAdmin){
      // nothing to validate strictly; leave as is
    }
  }
  render();
  // periodic light re-pull
  setInterval(()=>{ if(cloudOn()) pullAll().then(render); }, 45000);
}
wire();
boot();

window.__SSF = { getState:()=>S, getSession:()=>SESSION, getUI:()=>UI, inReportRange, esc, fmtDate, todayISO };
})();
