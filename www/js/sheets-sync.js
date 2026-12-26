import { tmEmpty, tmState, tmMerge, tmEq } from './sync-merge.js';

// Only the shopping and notes arrays are ever passed here.
// No calendar URL, AEMET key, weather, settings, or backup is transmitted.
const CFG='tm_sync_config_v1', BASE='tm_sync_base_v1';
const read=(k,f)=>{try {return JSON.parse(localStorage.getItem(k))??f;} catch {return f;}};
const save=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const cleanEndpoint=v=>/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(v);
const validToken=v=>/^[a-f0-9]{64}$/.test(v);
export function createSheetsSync({snapshot,apply,canApply,onStatus}) {
  let timer=0, busy=false, state='Sin conectar', alive=true;
  const config=()=>read(CFG,null);
  function status(s) { state=s;onStatus?.(s); }
  async function request(cfg,body) {
    const data=JSON.stringify({...body,token:cfg.token});
    const C=globalThis.Capacitor;
    const N=C?.isNativePlatform?.() && C.Plugins?.CapacitorHttp;
    if(N) {
      const r=await N.request({url:cfg.endpoint,method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},data,responseType:'text',connectTimeout:20000,readTimeout:20000});
      if(r.status<200||r.status>=300) throw Error('Error de conexión');
      return typeof r.data==='string'?JSON.parse(r.data):r.data;
    }
    const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),25000);
    try {
      const r=await fetch(cfg.endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:data,signal:ctl.signal,credentials:'omit',cache:'no-store'});
      if(!r.ok) throw Error('Error de conexión');
      return await r.json();
    } finally {clearTimeout(timeout);}
  }
  async function connect(endpoint,token) {
    endpoint=endpoint.trim();token=token.trim();
    if(!cleanEndpoint(endpoint)||!validToken(token)) throw Error('Dirección o código de vinculación no válido.');
    const cfg={endpoint,token};
    const ack=await request(cfg,{action:'ping'});
    if(!ack?.ok||ack.version!==1) throw Error('No se pudo verificar la vinculación.');
    const old=config();
    if(!localStorage.getItem('tm_sync_first_backup_v1')) save('tm_sync_first_backup_v1',tmState(snapshot()));
    if(old?.endpoint!==endpoint) localStorage.removeItem(BASE);
    save(CFG,cfg);
    status('Vinculado. Sincronizando…');
    schedule(0);
  }
  function disconnect() {
    localStorage.removeItem(CFG);localStorage.removeItem(BASE);
    clearTimeout(timer);status('Sin conectar. Tus datos siguen en el móvil.');
  }
  function schedule(ms=700) {
    if(!alive||!config()) return;
    clearTimeout(timer);timer=setTimeout(sync,ms);
  }
  async function sync() {
    const cfg=config();
    if(!alive||!cfg||busy||navigator.onLine===false) return;
    if(!canApply()) {schedule(3000);return;}
    busy=true;
    try {
      if(!cleanEndpoint(cfg.endpoint)||!validToken(cfg.token)) throw Error('Vinculación no válida');
      const sent=tmState(snapshot()),base=tmState(read(BASE,tmEmpty()));
      const result=await request(cfg,{action:'sync',base,local:sent});
      if(!config()||!tmEq(config(),cfg)) return; // a disconnect/reconnect happened mid-flight
      if(!result?.ok) {
        status(result?.conflicts?.length?'Conflicto: datos locales conservados. Revisa antes de volver a sincronizar.':'No se pudo sincronizar. Tus listas siguen en el móvil.');
        return;
      }
      const remote=tmState(result.state);
      const current=tmState(snapshot());
      // An edit may have happened while waiting for the server. Merge it again.
      const merged=tmMerge(sent,current,remote);
      if(!merged.ok) {status('Conflicto: datos locales conservados.');return;}
      if(!canApply()) {schedule(3000);return;} // keep old base, then safely reconcile again when input closes
      // Store receipt before showing changes only if both local lists persisted.
      // apply() must throw on localStorage failure.
      if(!tmEq(current,merged.state)) apply(merged.state);
      save(BASE,remote);
      status('Sincronizado · '+new Date().toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}));
      if(!tmEq(merged.state,remote)) schedule(500);
    } catch {status('Sin conexión o error de sincronización. Tus listas siguen en el móvil.');}
    finally {busy=false;}
  }
  const interval=setInterval(()=>schedule(0),45000);
  const online=()=>schedule(0);
  const visible=()=>{if(document.visibilityState==='visible') schedule(0);};
  addEventListener('online',online);document.addEventListener('visibilitychange',visible);
  if(config()) schedule(0);
  return {connect,disconnect,schedule,sync,isConnected:()=>!!config(),status:()=>state,stop:()=>{alive=false;clearInterval(interval);clearTimeout(timer);removeEventListener('online',online);document.removeEventListener('visibilitychange',visible);}};
}
