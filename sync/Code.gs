// Shared, side-effect-free three-way reconciliation. No timestamps drive conflict decisions.
const TM_DEFAULT_CATS = ['Pelis','Libros','Sitios','Música','Otros'];
const TM_RESERVED = ['Todo','Índice'];
const tmEq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function tmString(value, max, label, empty = false) {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) throw Error('Dato no válido: ' + label);
  return value;
}
function tmCategory(value) {
  const c = tmString(value, 80, 'categoría').trim();
  if (TM_RESERVED.some(x => x.toLowerCase() === c.toLowerCase()) || /[\[\]*:/?\\]/.test(c) || c.startsWith("'") || c.endsWith("'")) throw Error('Categoría no válida.');
  return TM_DEFAULT_CATS.find(x=>x.toLowerCase()===c.toLowerCase()) || c;
}
function tmCategories(values) {
  const out = [...TM_DEFAULT_CATS];
  for (const c of values || []) {
    const v=tmCategory(c);
    if (!out.some(x=>x.toLowerCase()===v.toLowerCase())) out.push(v);
  }
  if (out.length > 50) throw Error('Demasiadas categorías.');
  return out;
}
function tmState(s) {
  if (!s || !Array.isArray(s.super) || !Array.isArray(s.likes) || s.super.length>5000 || s.likes.length>3000) throw Error('Estado de sincronización no válido.');
  const superItems=s.super.map(r=>({id:tmString(r.id,128,'ID'),text:tmString(r.text,500,'producto'),done:r.done===true}));
  const notes=s.likes.map(r=>({id:tmString(r.id,128,'ID'),cat:tmCategory(r.cat),title:tmString(r.title,500,'título'),text:tmString(r.text??'',30000,'contenido',true),at:Number.isFinite(r.at)?r.at:0}));
  for(const rows of [superItems,notes]) if(new Set(rows.map(r=>r.id)).size!==rows.length) throw Error('Hay identificadores duplicados.');
  return {super:superItems,likes:notes,categories:tmCategories([...(s.categories||[]),...notes.map(n=>n.cat)])};
}
function tmEmpty() { return {super:[],likes:[],categories:[...TM_DEFAULT_CATS]}; }
function tmMergeRows(base,local,remote) {
  const bm = new Map(base.map(x=>[x.id,x])), lm = new Map(local.map(x=>[x.id,x])), rm = new Map(remote.map(x=>[x.id,x]));
  const ids = [...new Set([...lm.keys(),...rm.keys(),...bm.keys()])], result=[], conflicts=[];
  for(const id of ids) {
    const b=bm.get(id)||null,l=lm.get(id)||null,r=rm.get(id)||null;
    let m=null;
    if(tmEq(l,r)) m=l;
    else if(tmEq(l,b)) m=r;
    else if(tmEq(r,b)) m=l;
    else if(b && l && r) {
      m={id};
      for (const k of Object.keys(b).filter(k=>k!=='id')) {
        if(tmEq(l[k],r[k]) || tmEq(r[k],b[k])) m[k]=l[k];
        else if(tmEq(l[k],b[k])) m[k]=r[k];
        else { conflicts.push({id,field:k}); m=null; break; }
      }
    } else conflicts.push({id,field:'registro'});
    if (m) result.push(m);
  }
  return {result,conflicts};
}
function tmMerge(base,local,remote) {
  const b=tmState(base||tmEmpty()),l=tmState(local),r=tmState(remote);
  const s=tmMergeRows(b.super,l.super,r.super),n=tmMergeRows(b.likes,l.likes,r.likes);
  const conflicts=[...s.conflicts.map(x=>({...x,section:'Súper'})),...n.conflicts.map(x=>({...x,section:'Gustos'}))];
  if(conflicts.length) return {ok:false,conflicts};
  return {ok:true,state:tmState({super:s.result,likes:n.result,categories:[...l.categories,...r.categories]})};
}
if(typeof module!=='undefined' && module.exports) module.exports={tmState,tmEmpty,tmMerge,tmCategory,tmCategories,tmEq};
// TUS MIERDAS — private data bridge. Add merge-core.js as a second script file.
// Set script properties SUPER_ID, GUSTOS_ID, TOKEN_SHA256. Never put secrets in GitHub.
// Enable the advanced Google Sheets service (Sheets API v4); writes use RAW.
const TM_SCHEMA = {
  super: ['Producto','Cogido','ID','Actualizado','Eliminado'],
  likes: ['Título','Contenido','ID','Creado','Actualizado','Eliminado']
};
function tmReply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function tmDigest(token) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8)
    .map(x => ((x+256)%256).toString(16).padStart(2,'0')).join('');
}
function tmAuthorized(token, expected) {
  if(typeof token!=='string' || token.length!==64 || !/^[a-f0-9]{64}$/.test(token) || !/^[a-f0-9]{64}$/.test(expected||'')) return false;
  const got=tmDigest(token);let delta=0;
  for(let i=0;i<64;i++) delta |= got.charCodeAt(i)^expected.charCodeAt(i);
  return delta===0;
}
function doGet() { return tmReply({ok:false,error:'Petición no válida'}); }
function doPost(e) {
  let body;
  try {
    if(!e.postData || e.postData.length>3000000) throw Error();
    body=JSON.parse(e.postData.contents);
  } catch(_) { return tmReply({ok:false,error:'Petición no válida'}); }
  const p=PropertiesService.getScriptProperties();
  if(!tmAuthorized(body.token,p.getProperty('TOKEN_SHA256'))) return tmReply({ok:false,error:'No autorizado'});
  if(body.action==='ping') return tmReply({ok:true,version:1});
  if(body.action!=='sync') return tmReply({ok:false,error:'Acción no válida'});
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000)) return tmReply({ok:false,error:'Ocupado; reintenta'});
  try {
    const ids={super:p.getProperty('SUPER_ID'),likes:p.getProperty('GUSTOS_ID')};
    if(!ids.super || !ids.likes) throw Error('Configuración incompleta');
    // Validate client before reading or writing any sheet.
    const base=tmState(body.base||tmEmpty()),local=tmState(body.local);
    if([...base.categories,...local.categories].some(c=>!TM_DEFAULT_CATS.includes(c))) throw Error('Categoría no admitida');
    const remote=tmReadAll(ids);
    // Remote deletion is explicit via the Eliminado checkbox. Never erase phone lists
    // because a sheet was accidentally cleared, a tab was reset or rows were physically removed.
    const trusted=tmState(remote.state);
    for(const k of ['super','likes']) {
      const currentIds=new Set(trusted[k].map(r=>r.id));
      for(const row of base[k]) {
        if(!currentIds.has(row.id) && !remote.existing[k].get(row.id)?.deleted) trusted[k].push(row);
      }
    }
    const result=tmMerge(base,local,trusted);
    if(!result.ok) return tmReply({ok:false,error:'Conflicto; se conservaron los datos',conflicts:result.conflicts});
    tmWriteAll(ids,remote,result.state);
    return tmReply({ok:true,state:result.state});
  } catch(err) {
    // Don't reveal document IDs, text, stack traces or credentials in server errors.
    console.error('Error de sincronización:', err.name);
    return tmReply({ok:false,error:'No se pudo completar; tus datos locales no cambian'});
  } finally { lock.releaseLock(); }
}
function tmRows(id, name, headers) {
  const sh=SpreadsheetApp.openById(id).getSheetByName(name);
  if(!sh) throw Error('Hoja ausente');
  const last=Math.max(sh.getLastRow(),1);
  if(last>10001) throw Error('Demasiadas filas');
  const rows=sh.getRange(1,1,last,headers.length).getValues();
  if(headers.some((x,i)=>rows[0][i]!==x)) throw Error('Cabecera inesperada');
  return rows.slice(1).map((cells,i)=>({cells,row:i+2}));
}
function tmReadAll(ids) {
  const state=tmEmpty(), existing={super:new Map(),likes:new Map()}, free={};
  const now=Date.now(), repairs={super:[],likes:[]};
  const read=(key,name,headers)=>{
    const rows=tmRows(ids[key],name,headers);
    free[name]=[];
    for(const {cells,row} of rows){
      const [a,b,rawId,c,d,f]=cells;
      // Preserve direct entries without an ID by assigning a UUID before any later sync.
      if(a==='' && rawId==='') { free[name].push(row); continue; }
      const id=rawId?String(rawId):Utilities.getUuid();
      const deleted=key==='super'?d===true:f===true;
      const at=key==='likes'?(typeof c==='number'?c:c instanceof Date?c.getTime():now):0;
      const item=key==='super'?{id,text:String(a),done:b===true}:{id,cat:name,title:String(a),text:String(b??''),at};
      const prev=existing[key].get(id);
      // A category move writes a tombstone in the old tab and an active row in the new one.
      if(prev && !prev.deleted && !deleted) throw Error('ID duplicado');
      if(!prev || !deleted) existing[key].set(id,{name,row,deleted,item});
      if(!deleted && a!=='') state[key].push(item);
      if(!rawId && a!=='') {
        repairs[key].push({range:tmRange(name,row,3, key==='super'?3:4),values:[key==='super'?[id]:[id,at]]});
      }
    }
  };
  read('super','Súper',TM_SCHEMA.super);
  for(const name of TM_DEFAULT_CATS) read('likes',name,TM_SCHEMA.likes);
  // No hidden tabs are read or written. Only these two spreadsheets and six visible tabs.
  const validated=tmState(state);
  for(const k of ['super','likes']) tmRaw(ids[k],repairs[k]);
  return {state:validated,existing,free};
}
function tmRange(name,row,start,end) {
  return "'" + name.replace(/'/g,"''") + "'!" + String.fromCharCode(64+start)+row+':'+String.fromCharCode(64+end)+row;
}
function tmRaw(id,data) {
  if(data.length) Sheets.Spreadsheets.Values.batchUpdate({valueInputOption:'RAW',data},id);
}
function tmAppend(id,name,rows) {
  if(!rows.length) return;
  // INSERT_ROWS preserves existing checkbox/template rows and unrelated data.
  Sheets.Spreadsheets.Values.append({values:rows},id,"'"+name.replace(/'/g,"''")+"'!A:F",{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'});
}
function tmWriteAll(ids,remote,desired) {
  const now=Date.now();
  for(const key of ['super','likes']) {
    const previous=remote.existing[key], next=new Map(desired[key].map(x=>[x.id,x]));
    const updates=[], append=new Map();
    const rowValues=(r,deleted=false)=>key==='super'?[r.text,r.done,r.id,now,deleted]:[r.title,r.text,r.id,r.at,now,deleted];
    const add=(name,item)=>{
      const list=append.get(name)||[];list.push(rowValues(item));append.set(name,list);
    };
    for(const [id,old] of previous) {
      const row=next.get(id);
      if(old.deleted && !row) continue;
      if(!row || (key==='likes' && row.cat!==old.name)) {
        if(!old.deleted) updates.push({range:tmRange(old.name,old.row,1,key==='super'?5:6),values:[rowValues(old.item,true)]});
        if(row) add(row.cat,row);
      } else if(old.deleted || !tmEq(row,old.item)) {
        updates.push({range:tmRange(old.name,old.row,1,key==='super'?5:6),values:[rowValues(row)]});
      }
      next.delete(id);
    }
    for(const row of next.values()) add(key==='super'?'Súper':row.cat,row);
    // Appends then tombstones: on a partial error, duplicate active IDs block future writes rather than delete local data.
    for(const [name,rows] of append) {
      const available=remote.free[name]||[];
      const remaining=[];
      for(const row of rows) {
        const slot=available.shift();
        if(slot) updates.push({range:tmRange(name,slot,1,key==='super'?5:6),values:[row]});
        else remaining.push(row);
      }
      tmAppend(ids[key],name,remaining);
    }
    tmRaw(ids[key],updates);
  }
}
