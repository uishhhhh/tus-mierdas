const assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const token='a'.repeat(64),sheetData={S:{'Súper':[['Producto','Cogido','ID','Actualizado','Eliminado'],['',false,'','',''],['',false,'','','']]},L:{}};
for(const n of ['Pelis','Libros','Sitios','Música','Otros']) sheetData.L[n]=[['Título','Contenido','ID','Creado','Actualizado','Eliminado']];
const range=(s)=>{const m=s.match(/^'(.+)'!([A-F])(\d+):([A-F])\3$/);assert(m,s);return {name:m[1],row:Number(m[3])-1,start:m[2].charCodeAt(0)-65,end:m[4].charCodeAt(0)-65};};
let writes=0,uuid=0;
const context=vm.createContext({
  console:{error(){}},ContentService:{MimeType:{JSON:'json'},createTextOutput(text){return {setMimeType(){return JSON.parse(text);}}}},
  PropertiesService:{getScriptProperties(){return {getProperty(k){return {SUPER_ID:'S',GUSTOS_ID:'L',TOKEN_SHA256:crypto.createHash('sha256').update(token).digest('hex')}[k];}}}},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest(_,v){return [...crypto.createHash('sha256').update(v).digest()]},getUuid(){return 'uuid'+(++uuid)}},
  LockService:{getScriptLock(){return {tryLock(){return true},releaseLock(){}}}},
  SpreadsheetApp:{openById(id){return {getSheetByName(name){const rows=sheetData[id][name];return {getLastRow(){return rows.length},getRange(a,b,n,cols){return {getValues(){return rows.map(r=>Array.from({length:cols},(_,i)=>r[i]??''))}}}}}}}},
  Sheets:{Spreadsheets:{Values:{
    batchUpdate(body,id){assert.equal(body.valueInputOption,'RAW');for(const d of body.data){const p=range(d.range),rows=sheetData[id][p.name];while(rows.length<=p.row)rows.push([]);d.values[0].forEach((v,i)=>rows[p.row][p.start+i]=v);writes++;}},
    append(body,id,range,opts){assert.equal(opts.valueInputOption,'RAW');let n=range.match(/^'(.+)'!/)[1];sheetData[id][n].push(...body.values);writes++;}
  }}}
});
vm.runInContext(fs.readFileSync(__dirname+'/merge-core.js','utf8')+'\n'+fs.readFileSync(__dirname+'/backend.gs','utf8'),context);
const go=(local,base,secret=token)=>context.doPost({postData:{length:100,contents:JSON.stringify({action:'sync',token:secret,base,local})}});
const empty={super:[],likes:[],categories:['Pelis','Libros','Sitios','Música','Otros']};
let local={...empty,super:[{id:'p1',text:'=leche',done:false}],likes:[{id:'n1',title:'IA',cat:'Otros',text:'Ideas',at:10}]};
assert(!go(local,empty,'b'.repeat(64)).ok);assert.equal(writes,0);
let result=go(local,empty);assert(result.ok);assert.equal(sheetData.S['Súper'][1][0],'=leche');assert.equal(result.state.super.length,1);assert.equal(result.state.likes.length,1);
let base=result.state; const before=writes;
result=go(base,base);assert(result.ok);assert.equal(writes,before);
sheetData.S['Súper'][2]=['Huevos',false,'','','']; // external Emma/Sheet addition with no ID
result=go({...base,super:[{...base.super[0],done:true}]},base);assert(result.ok);assert.equal(result.state.super.length,2);assert.equal(result.state.super[0].done,true);assert(result.state.super.some(x=>x.text==='Huevos'));
base=result.state;local={...base,likes:[{...base.likes[0],cat:'Libros'}]};result=go(local,base);assert(result.ok);assert.equal(sheetData.L.Otros[1][5],true);assert.equal(result.state.likes[0].cat,'Libros');
base=result.state;local={...base,super:base.super.filter(x=>x.text!=='Huevos')};result=go(local,base);assert(result.ok);assert.equal(result.state.super.length,1);assert(sheetData.S['Súper'][2][4]); 
base=result.state; sheetData.S['Súper'][1]=['',false,'','','']; // accidental clear
result=go(base,base);assert(result.ok);assert.equal(result.state.super.length,1);assert(sheetData.S['Súper'].some(x=>x[0]==='=leche'));
base=result.state;const remoteRow=sheetData.S['Súper'].find(x=>x[0]==='=leche');remoteRow[0]='Leche de avena';
result=go({...base,super:[{...base.super[0],text:'Leche entera'}]},base);assert(!result.ok);assert(result.conflicts.length);
console.log('PASS: auth, first import, raw cells, no-op, Sheet addition, offline toggle, move, deletion, accidental clear, conflict');
