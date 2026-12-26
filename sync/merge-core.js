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
