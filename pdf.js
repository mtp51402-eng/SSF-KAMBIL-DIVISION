/* SSF KAMBIL DIVISION — PDF report builder.
   Canvas-rendered pages (so Malayalam text shapes correctly) encoded as JPEG
   and wrapped into a minimal hand-built PDF container — no external library. */
(function(){
"use strict";
const FONT = "'Noto Sans Malayalam','Plus Jakarta Sans',sans-serif";
async function ensureFonts(){
  try{
    await Promise.all([
      document.fonts.load('700 28px '+FONT),
      document.fonts.load('600 16px '+FONT),
      document.fonts.load('800 20px '+FONT),
    ]);
  }catch(e){}
}
function wrapLn(ctx,text,x,y,maxWidth,lineHeight){
  const words=String(text||'').split(/\s+/);
  let line='';
  for(let i=0;i<words.length;i++){
    const test=line?(line+' '+words[i]):words[i];
    if(ctx.measureText(test).width>maxWidth && line){
      ctx.fillText(line,x,y); y+=lineHeight; line=words[i];
    } else line=test;
  }
  if(line) { ctx.fillText(line,x,y); y+=lineHeight; }
  return y;
}
function rr(ctx,x,y,w,h,r){
  ctx.beginPath();
  ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
}
function canvasToJpeg(cv,q){ return cv.toDataURL('image/jpeg', q||0.92); }

/* ---- minimal multi-page PDF from JPEG canvases ---- */
function pdfFromCanvases(canvases){
  const PT_W = 595.28; // A4 @72dpi
  const objs=[]; // each: string body (without "N 0 obj")
  const pageObjIds=[];
  const imgObjIds=[];
  canvases.forEach((cv,i)=>{
    const ptH = PT_W * cv.height / cv.width;
    const dataUrl = canvasToJpeg(cv,0.9);
    const base64 = dataUrl.split(',')[1];
    const bin = atob(base64);
    let bytes = new Uint8Array(bin.length);
    for(let j=0;j<bin.length;j++) bytes[j]=bin.charCodeAt(j);
    imgObjIds.push({bytes, w:cv.width, h:cv.height, ptW:PT_W, ptH});
  });
  // Build object list: 1=Catalog,2=Pages, then per-page: content, image, page
  let nextId=3;
  const pageIds=[];
  const bodyParts=[];
  const binaryParts=[]; // {id, bytes}
  imgObjIds.forEach((im)=>{
    const imgId=nextId++; const contentId=nextId++; const pageId=nextId++;
    pageIds.push(pageId);
    const content = `q ${im.ptW.toFixed(2)} 0 0 ${im.ptH.toFixed(2)} 0 0 cm /Im${imgId} Do Q`;
    bodyParts.push({id:contentId, str:`<< /Length ${content.length} >>\nstream\n${content}\nendstream`});
    binaryParts.push({id:imgId, bytes:im.bytes, w:im.w, h:im.h});
    bodyParts.push({id:pageId, str:`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${im.ptW.toFixed(2)} ${im.ptH.toFixed(2)}] /Resources << /XObject << /Im${imgId} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`});
  });
  const catalog = `<< /Type /Catalog /Pages 2 0 R >>`;
  const pages = `<< /Type /Pages /Kids [${pageIds.map(id=>id+' 0 R').join(' ')}] /Count ${pageIds.length} >>`;

  // Assemble file as bytes (mixing text + binary stream for images)
  const enc = new TextEncoder();
  let chunks=[]; let offset=0; const xref=[];
  function push(bufOrStr){
    const buf = typeof bufOrStr==='string'? enc.encode(bufOrStr) : bufOrStr;
    chunks.push(buf); offset += buf.length;
  }
  push('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n'.replace('%\xFF\xFF\xFF\xFF\n','%\u00E2\u00E3\u00CF\u00D3\n'));
  function addObj(id,str){
    xref[id]=offset;
    push(`${id} 0 obj\n${str}\nendobj\n`);
  }
  xref[1]=0;
  addObj(1,catalog);
  addObj(2,pages);
  // merge text objs + binary image objs in id order
  const allIds = new Set([...bodyParts.map(b=>b.id), ...binaryParts.map(b=>b.id)]);
  const idArr = Array.from(allIds).sort((a,b)=>a-b);
  idArr.forEach(id=>{
    const bp = bodyParts.find(b=>b.id===id);
    const bin = binaryParts.find(b=>b.id===id);
    if(bp){ addObj(id, bp.str); }
    else if(bin){
      xref[id]=offset;
      const header = `${id} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${bin.w} /Height ${bin.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bin.bytes.length} >>\nstream\n`;
      push(header);
      push(bin.bytes);
      push('\nendstream\nendobj\n');
    }
  });
  const xrefStart = offset;
  const maxId = idArr.length? Math.max(...idArr) : 2;
  let xrefStr = `xref\n0 ${maxId+1}\n0000000000 65535 f \n`;
  for(let i=1;i<=maxId;i++){
    const o = xref[i]!=null? xref[i] : 0;
    xrefStr += String(o).padStart(10,'0')+' 00000 n \n';
  }
  push(xrefStr);
  push(`trailer\n<< /Size ${maxId+1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
  return new Blob(chunks, {type:'application/pdf'});
}
function downloadBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href=url; a.download=filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 4000);
}

/* ---- report canvas builders ---- */
const PAGE_W=1240, MARGIN=70;
function newPage(){
  const cv=document.createElement('canvas');
  cv.width=PAGE_W; cv.height=1754; // A4-ish portrait
  const g=cv.getContext('2d');
  g.fillStyle='#ffffff'; g.fillRect(0,0,cv.width,cv.height);
  return {cv,g};
}
function header(g,title,subtitle){
  g.fillStyle='#101233'; g.fillRect(0,0,PAGE_W,110);
  g.fillStyle='#d4af37'; g.font='800 26px '+FONT; g.textBaseline='alphabetic';
  g.fillText('SSF KAMBIL DIVISION', MARGIN, 50);
  g.fillStyle='#ffffff'; g.font='600 20px '+FONT;
  g.fillText(title, MARGIN, 85);
  g.fillStyle='#9aa'; g.font='400 14px '+FONT; g.textAlign='right';
  g.fillText(subtitle||'', PAGE_W-MARGIN, 85);
  g.textAlign='left';
}
function buildProgramsReport(state){
  const canvases=[]; let pg=newPage(), g=pg.g, y=150;
  header(g,'പദ്ധതി സ്ഥിതി റിപ്പോർട്ട്', new Date().toLocaleDateString('en-IN'));
  const progs=Object.values(state.programs).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  function ensureSpace(h){
    if(y+h>1680){ canvases.push(pg.cv); pg=newPage(); g=pg.g; y=70; header(g,'പദ്ധതി സ്ഥിതി റിപ്പോർട്ട് (തുടർച്ച)',''); y=150; }
  }
  function sectorIdsOf(p){ return p.allSectors? Object.keys(state.sectors) : (p.sectorId?[p.sectorId]:[]); }
  function unitIdsOf(p){ const sids=sectorIdsOf(p); return Object.keys(state.units).filter(id=>sids.includes(state.units[id].sectorId)); }
  // "done" specifically means a completions[id] record with a `.date` set by
  // mark-done — a completions[id] record can also exist purely to hold
  // task-checklist ticks, so mere key-existence no longer means done.
  function isDone(p,id){ return !!(p.completions && p.completions[id] && p.completions[id].date); }
  progs.forEach(p=>{
    const sectorLabel = p.scope==='division'? 'ഡിവിഷൻ തലത്തിൽ' : (p.allSectors? 'എല്ലാ സെക്ടറുകളും' : (state.sectors[p.sectorId]?state.sectors[p.sectorId].name:'?'));
    ensureSpace(170);
    g.fillStyle='#f4f5fb'; rr(g,MARGIN-10,y-28,PAGE_W-2*(MARGIN-10),150,10); g.fill();
    g.fillStyle='#101233'; g.font='700 19px '+FONT;
    g.fillText(p.title, MARGIN, y);
    g.fillStyle='#6b7090'; g.font='400 14px '+FONT;
    g.fillText(`${p.category?p.category+' · ':''}${sectorLabel} · ${p.startDate} → ${p.endDate}`, MARGIN, y+24);
    y+=50;
    g.fillStyle='#1b1e4d'; g.font='400 14px '+FONT;
    if(p.scope==='division'){
      const done=isDone(p,'DIVISION');
      g.fillStyle= done? '#1f9d55':'#dc2626';
      y=wrapLn(g, done? 'ഡിവിഷൻ തലത്തിൽ പൂർത്തിയാക്കി':'ഡിവിഷൻ തലത്തിൽ ബാക്കിയുണ്ട്', MARGIN, y, PAGE_W-2*MARGIN, 20);
    } else if(p.scope==='allUnits'){
      const uids=unitIdsOf(p);
      const done=uids.filter(id=>isDone(p,id));
      const pending=uids.filter(id=>!isDone(p,id));
      g.fillStyle='#1f9d55'; y=wrapLn(g,'പൂർത്തിയാക്കിയത്: '+(done.map(id=>state.units[id].name).join(', ')||'ഇല്ല'), MARGIN, y, PAGE_W-2*MARGIN, 20);
      g.fillStyle='#dc2626'; y=wrapLn(g,'ബാക്കിയുള്ളത്: '+(pending.map(id=>state.units[id].name).join(', ')||'ഇല്ല'), MARGIN, y, PAGE_W-2*MARGIN, 20);
    } else {
      const sids=sectorIdsOf(p);
      const done=sids.filter(sid=>isDone(p,sid));
      const pending=sids.filter(sid=>!isDone(p,sid));
      g.fillStyle='#1f9d55'; y=wrapLn(g,'പൂർത്തിയാക്കിയ സെക്ടർ: '+(done.map(sid=>state.sectors[sid].name).join(', ')||'ഇല്ല'), MARGIN, y, PAGE_W-2*MARGIN, 20);
      g.fillStyle='#dc2626'; y=wrapLn(g,'ബാക്കിയുള്ള സെക്ടർ: '+(pending.map(sid=>state.sectors[sid].name).join(', ')||'ഇല്ല'), MARGIN, y, PAGE_W-2*MARGIN, 20);
    }
    y+=30;
  });
  if(progs.length===0){ g.fillStyle='#6b7090'; g.font='400 16px '+FONT; g.fillText('പദ്ധതികൾ ഒന്നും ചേർത്തിട്ടില്ല', MARGIN, y); }
  canvases.push(pg.cv);
  return canvases;
}
function flattenMeetings(state, inRangeFn){
  const out=[];
  function pushAll(bucket,label){
    Object.keys(bucket||{}).forEach(id=>{
      const m=bucket[id];
      if(inRangeFn(m.date)) out.push(Object.assign({label},m));
    });
  }
  pushAll(state.secretariat.division,'ഡിവിഷൻ സെക്രട്ടറിയേറ്റ്');
  pushAll(state.executive.division,'ഡിവിഷൻ എക്സിക്യൂട്ടീവ്');
  Object.keys(state.sectors).forEach(sid=>{
    pushAll(state.secretariat.sector[sid], state.sectors[sid].name+' സെക്രട്ടറിയേറ്റ്');
    pushAll(state.executive.sector[sid], state.sectors[sid].name+' എക്സിക്യൂട്ടീവ്');
  });
  Object.keys(state.units).forEach(uid_=>{
    pushAll(state.secretariat.unit[uid_], state.units[uid_].name+' സെക്രട്ടറിയേറ്റ്');
  });
  return out.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
}
function buildMeetingsReport(state, inRangeFn){
  const canvases=[]; let pg=newPage(), g=pg.g, y=150;
  header(g,'യോഗ റിപ്പോർട്ട്', new Date().toLocaleDateString('en-IN'));
  const meetings=flattenMeetings(state, inRangeFn);
  function ensureSpace(h){
    if(y+h>1680){ canvases.push(pg.cv); pg=newPage(); g=pg.g; y=70; header(g,'യോഗ റിപ്പോർട്ട് (തുടർച്ച)',''); y=150; }
  }
  meetings.forEach(m=>{
    ensureSpace(190);
    g.fillStyle='#f4f5fb'; rr(g,MARGIN-10,y-28,PAGE_W-2*(MARGIN-10),170,10); g.fill();
    g.fillStyle='#101233'; g.font='700 18px '+FONT;
    g.fillText(`${m.label} — ${m.date}${m.time?' '+m.time:''}`, MARGIN, y);
    y+=28;
    g.fillStyle='#1b1e4d'; g.font='400 14px '+FONT;
    y=wrapLn(g,'അജണ്ട: '+(m.agenda||'-'), MARGIN, y, PAGE_W-2*MARGIN, 20);
    y=wrapLn(g,'ചർച്ച: '+(m.discussion||'-'), MARGIN, y, PAGE_W-2*MARGIN, 20);
    g.fillStyle='#6b7090';
    g.fillText('പങ്കെടുത്തവർ: '+Object.keys(m.attendance||{}).length, MARGIN, y); y+=20;
    y+=30;
  });
  if(meetings.length===0){ g.fillStyle='#6b7090'; g.font='400 16px '+FONT; g.fillText('ഈ പരിധിയിൽ യോഗങ്ങൾ ഇല്ല', MARGIN, y); }
  canvases.push(pg.cv);
  return canvases;
}

async function makeReportBlob(kind){
  await ensureFonts();
  const state = window.__SSF.getState();
  const inRange = window.__SSF.inReportRange;
  const canvases = kind==='programs' ? buildProgramsReport(state) : buildMeetingsReport(state, inRange);
  return pdfFromCanvases(canvases);
}
window.__downloadReport = async function(kind){
  const blob = await makeReportBlob(kind);
  downloadBlob(blob, (kind==='programs'?'SSF-Programs-Report-':'SSF-Meetings-Report-')+window.__SSF.todayISO()+'.pdf');
};
window.__shareReport = async function(kind){
  const blob = await makeReportBlob(kind);
  const filename=(kind==='programs'?'SSF-Programs-Report-':'SSF-Meetings-Report-')+window.__SSF.todayISO()+'.pdf';
  const file = new File([blob], filename, {type:'application/pdf'});
  if(navigator.canShare && navigator.canShare({files:[file]})){
    try{ await navigator.share({files:[file], title:'SSF Kambil Division Report'}); return; }catch(e){}
  }
  // fallback: download then open WhatsApp web/app with no attachment (text only)
  downloadBlob(blob, filename);
  const text = encodeURIComponent('SSF Kambil Division — റിപ്പോർട്ട് ഡൗൺലോഡ് ചെയ്തു. ഇത് WhatsApp-ൽ attach ചെയ്ത് അയക്കുക.');
  window.open('https://wa.me/?text='+text, '_blank');
};
})();
