// CityVibe PR #6: read-only live integration checks. Node.js 22+.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const FE = 'http://localhost:5173';
const BE = 'http://localhost:5100';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const report = (name, status, detail = '') => {
  results.push({ name, status, detail });
  console.log(`[${status}] ${name}${detail ? ` — ${detail}` : ''}`);
};
const checks = {
  build: 'Frontend build (live)', live: 'Real API via Vite and browser',
  search: 'Search and filters', budget: 'Budget reset (#9)',
  retry: 'HTTP 429: no automatic retry (#8)', errors: 'No HTTP 500 in BE-02',
};
const safe = async (name, fn) => {
  try { const result=await fn(); if(result&&typeof result==='object')report(name,result.status,result.detail);else report(name,'PASS',result); }
  catch (e) { report(name, 'FAIL', e.message); }
};
const waitFor = async (fn, message, timeout=12000) => {
  const end = Date.now()+timeout;
  while(Date.now()<end){ if(await fn()) return; await sleep(100); }
  throw new Error(message);
};
const get = async (base,path,expected=200) => {
  const r=await fetch(base+path,{signal:AbortSignal.timeout(10000),cache:'no-store'});
  const body=await r.text();
  assert.equal(r.status,expected,`${base}${path}: HTTP ${r.status}`);
  if(path.startsWith('/api/v1/')){
    assert.match(r.headers.get('content-type')||'',/application\/(problem\+)?json/i,`${path}: not API JSON`);
    return JSON.parse(body);
  }
  return body;
};
const root = existsSync(resolve('frontend/package.json')) ? process.cwd() : resolve(process.cwd(),'..');
const frontend = join(root,'frontend');
console.log('CityVibe live integration QA — '+new Date().toISOString());
console.log('Backend: '+BE+'  Frontend: '+FE);
const sha=spawnSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8'});
if(sha.status===0) console.log('Commit: '+sha.stdout.trim());

await safe(checks.build,async()=>{
  assert.ok(existsSync(join(frontend,'package.json')),'Run from CityVibe root or frontend directory.');
  const windows=process.platform==='win32';
  const p=spawnSync(windows?(process.env.ComSpec||'cmd.exe'):'npm',windows?['/d','/s','/c','npm run build']:['run','build'],{cwd:frontend,env:{...process.env,VITE_API_MODE:'live'},stdio:'inherit',timeout:180000});
  assert.equal(p.status,0,p.error?.message||'npm run build failed');
  return 'TypeScript + Vite';
});
let baseline, apiReady=false;
try{
  assert.equal(await get(BE,'/api/health'),'Healthy');
  assert.equal(await get(BE,'/api/ready'),'Healthy');
  for(const path of ['/api/v1/config','/api/v1/categories','/api/v1/tags','/api/v1/places']){
    const a=await get(BE,path),b=await get(FE,path);
    assert.deepEqual(b,a,`${path}: Vite proxy response differs from backend`);
    if(path.endsWith('/places')) baseline=b;
  }
  assert.ok(Array.isArray(baseline.items)&&Number.isInteger(baseline.total),'Unexpected catalog response');
  apiReady=true;
  console.log(`API endpoints + proxy: HTTP 200; places total=${baseline.total}`);
}catch(e){ console.log(`[FAIL] API/proxy — ${e.message}`); }

let browser,profile,ws,send,evalInPage,events=[], paused429=0, sent429=false, rateQuery;
const candidates=[
  process.env.CHROME_PATH, process.env.EDGE_PATH,
  ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(p=>[
    join(p,'Google','Chrome','Application','chrome.exe'),join(p,'Microsoft','Edge','Application','msedge.exe')]),
  '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'
].filter(Boolean);
try{
  assert.ok(apiReady,'Backend or Vite proxy is not ready.');
  assert.equal(typeof WebSocket,'function','Node.js 22+ is required for browser automation.');
  const executable=candidates.find(existsSync);
  assert.ok(executable,'Chrome/Edge not found. Set CHROME_PATH to browser executable.');
  profile=mkdtempSync(join(tmpdir(),'cityvibe-live-qa-'));
  browser=spawn(executable,[`--user-data-dir=${profile}`,'--headless=new','--remote-debugging-port=0','--window-size=1280,900','--no-first-run','--no-default-browser-check','--disable-background-networking','about:blank'],{stdio:'ignore',windowsHide:true});
  let browserError;
  browser.on('error',e=>{browserError=e;});
  const portFile=join(profile,'DevToolsActivePort');
  await waitFor(()=>{if(browserError)throw browserError;return existsSync(portFile);},'Headless Chrome/Edge could not start',15000);
  const port=readFileSync(portFile,'utf8').split(/\r?\n/)[0];
  const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(5000)})).json();
  const page=targets.find(t=>t.type==='page');
  assert.ok(page?.webSocketDebuggerUrl,'No browser page target');
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok,bad)=>{const t=setTimeout(()=>bad(new Error('CDP connection timeout')),5000);ws.addEventListener('open',()=>{clearTimeout(t);ok();},{once:true});ws.addEventListener('error',()=>{clearTimeout(t);bad(new Error('CDP connection failed'));},{once:true});});
  let seq=0;const pending=new Map();
  send=(method,params={})=>new Promise((ok,bad)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);bad(new Error(`CDP timeout: ${method}`));},12000);pending.set(id,{ok,bad,timer});ws.send(JSON.stringify({id,method,params}));});
  ws.addEventListener('message',ev=>{
    const msg=JSON.parse(ev.data);
    if(msg.id&&pending.has(msg.id)){const job=pending.get(msg.id);pending.delete(msg.id);clearTimeout(job.timer);msg.error?job.bad(new Error(msg.error.message)):job.ok(msg.result);return;}
    if(msg.method==='Network.responseReceived'){
      const r=msg.params.response;let u;try{u=new URL(r.url);}catch{return;}
      if(u.origin===FE&&u.pathname.startsWith('/api/v1/'))events.push({url:u.href,path:u.pathname,query:u.search,status:r.status});
    }
    if(msg.method==='Fetch.requestPaused'){
      const p=msg.params,u=new URL(p.request.url);
      if(u.origin===FE&&u.pathname==='/api/v1/places'&&u.searchParams.get('q')===rateQuery){
        paused429++;
        const body=Buffer.from(JSON.stringify({type:'about:blank',title:'Too many requests',status:429,code:'RATE_LIMIT_EXCEEDED',traceId:'qa-synthetic-429'})).toString('base64');
        send('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:429,responseHeaders:[{name:'Content-Type',value:'application/problem+json'},{name:'Retry-After',value:'60'},{name:'Cache-Control',value:'no-store'}],body}).then(()=>{sent429=true;}).catch(e=>console.error('429 interceptor:',e.message));
      }else send('Fetch.continueRequest',{requestId:p.requestId}).catch(e=>console.error('Continue request:',e.message));
    }
  });
  evalInPage=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
  await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});await send('Page.enable');
  const placesResponses=()=>events.filter(e=>e.path==='/api/v1/places');
  const setSearch=async value=>{const ok=await evalInPage(`(()=>{const e=document.querySelector('input[aria-label="Поиск мест"]');if(!e)return false;e.focus();const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);assert.ok(ok,'Search field not found');};
  const queryMatches=(e,k,v)=>new URL(e.url).searchParams.get(k)===v;
  async function waitResponse(from,predicate,message){await waitFor(()=>placesResponses().slice(from).some(predicate),message);}
  await send('Page.navigate',{url:FE+'/places'});
  await safe(checks.live,async()=>{
    await waitFor(()=>evalInPage('Boolean(document.querySelector(\'input[aria-label="Поиск мест"]\'))'),'Catalog did not render');
    await waitResponse(0,e=>e.status===200,'No real /api/v1/places request: frontend may be in mock mode');
    return `API/proxy 200; live browser request confirmed; total=${baseline.total}`;
  });
  const unique='qa-no-match-'+Date.now();
  await safe(checks.search,async()=>{
    let from=placesResponses().length;
    await setSearch(unique);
    await waitResponse(from,e=>e.status===200&&queryMatches(e,'q',unique),'Search did not call API with q');
    await waitFor(()=>evalInPage('document.body.innerText.includes("Ничего не нашлось")'),'Empty search result not rendered');
    const absent=await get(BE,'/api/v1/places?q='+encodeURIComponent(unique));assert.equal(absent.total,0,'Unique search returned data');
    from=placesResponses().length;await setSearch('');
    await waitFor(()=>evalInPage('!new URL(location.href).searchParams.has("q")'),'Search reset did not update URL');
    // React Query may already have cached the previous unfiltered result.
    await waitFor(()=>evalInPage('!document.querySelector(\'button[aria-label^="Убрать фильтр «"]\')'),'Search chip remains');
    const chosen=await evalInPage(`(()=>{const b=[...document.querySelectorAll('aside[aria-label="Фильтры подбора"] button')].find(x=>x.textContent.replace(/\\s/g,'')==='до1500₽');if(!b)return false;b.click();return true})()`);
    assert.ok(chosen,'Budget 1500 button not found');
    await waitResponse(from,e=>e.status===200&&queryMatches(e,'budget_max','1500'),'Selected budget did not reach backend');
    const filtered=await get(BE,'/api/v1/places?budget_max=1500');
    assert.ok(filtered.items.every(p=>p.priceType==='FREE'||(['FIXED','RANGE'].includes(p.priceType)&&p.priceMaxKopecks!=null&&p.priceMaxKopecks<=150000)),'Strict budget returned invalid price type/amount');
    if(baseline.total>0){const name=baseline.items[0]?.name;if(name){const matches=await get(BE,'/api/v1/places?q='+encodeURIComponent(name.slice(0,60)));assert.ok(matches.items.some(p=>p.id===baseline.items[0].id),'Existing place was not found');}}
    return baseline.total===0?{status:'PARTIAL',detail:'Empty search and filter request PASS; nonempty data semantics NOT RUN'}:'Search and strict budget request PASS';
  });
  await safe(checks.budget,async()=>{
    assert.ok(await evalInPage('new URL(location.href).searchParams.has("budget_max")'),'Budget filter is not active');
    const from=placesResponses().length;
    const clicked=await evalInPage(`(()=>{const b=[...document.querySelectorAll('button[aria-label^="Убрать фильтр до"]')].find(x=>x.getAttribute('aria-label').replace(/\\s/g,'').includes('1500'));if(!b)return false;b.click();return true})()`);
    assert.ok(clicked,'Budget removal chip not found');
    await waitFor(()=>evalInPage('!new URL(location.href).searchParams.has("budget_max")'),'Budget remains in URL');
    await waitResponse(from,e=>e.status===200&&!new URL(e.url).searchParams.has('budget_max'),'Budget reset did not produce an unfiltered request');
    const filtered=await get(BE,'/api/v1/places?budget_max=1500');
    const unfiltered=await get(BE,'/api/v1/places');
    const candidates=unfiltered.items.filter(p=>p.priceType==='FROM'||p.priceType==='UNKNOWN');
    if(candidates.length){
      assert.ok(candidates.every(p=>!filtered.items.some(x=>x.id===p.id)),'FROM/UNKNOWN remained in strict budget');
      await waitFor(async()=>{const visible=await evalInPage(`document.querySelector('section[aria-label="Результаты"]')?.innerText||''`);return candidates.every(p=>visible.includes(p.name));},'FROM/UNKNOWN cards did not return in UI');
      if(candidates.some(p=>p.priceType==='FROM')&&candidates.some(p=>p.priceType==='UNKNOWN'))return `URL/query reset PASS; ${candidates.length} FROM/UNKNOWN records return in API and UI`;
      return {status:'PARTIAL',detail:'URL/query reset and available price kind PASS; one of FROM/UNKNOWN missing'};
    }
    return {status:'PARTIAL',detail:'URL/query reset PASS; FROM/UNKNOWN card restoration NOT RUN (fixtures missing)'};
  });
  await safe(checks.retry,async()=>{
    rateQuery='qa-429-'+Date.now();
    await send('Fetch.enable',{patterns:[{urlPattern:'*api/v1/places*',requestStage:'Request'}]});
    await setSearch(rateQuery);
    await waitFor(()=>sent429,'Synthetic 429 not delivered to browser');
    await waitFor(()=>evalInPage('[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Повторить")'),'Manual retry control did not appear');
    await sleep(6500);
    assert.equal(paused429,1,`Expected one request; observed ${paused429}`);
    await send('Fetch.disable');
    return 'One request, manual retry displayed, no auto-repeat for 6.5 s (injected 429)';
  });
  await safe(checks.errors,async()=>{
    const be02=events.filter(e=>/^\/api\/v1\/(config|categories|tags|places)(\/|$)/.test(e.path));
    const errors=be02.filter(e=>e.status>=500);
    assert.ok(be02.length>0,'No BE-02 browser requests captured');
    assert.equal(errors.length,0,errors.map(x=>`${x.path}: ${x.status}`).join(', '));
    return `${be02.length} browser API responses inspected`;
  });
}catch(e){console.log(`[BLOCKED] Live browser: ${e.message}`);}
finally{
  if(ws?.readyState===WebSocket.OPEN){try{await Promise.race([send('Browser.close'),sleep(1000)]);}catch{}try{ws.close();}catch{}}
  if(browser&&!browser.killed){try{browser.kill();}catch{}}
  if(profile){await sleep(300);try{rmSync(profile,{recursive:true,force:true,maxRetries:2,retryDelay:150});}catch{console.log('Temporary browser profile retained: '+profile);}}
}
for(const name of Object.values(checks))if(!results.some(r=>r.name===name))report(name,'NOT RUN','Live browser/API unavailable');
console.log('\n=== CITYVIBE QA SUMMARY ===');
for(const r of results)console.log(`${r.status.padEnd(8)} ${r.name}: ${r.detail}`);
console.log('Data total: '+(baseline?.total??'unknown'));
console.log('PASS: '+results.filter(r=>r.status==='PASS').length+'  PARTIAL: '+results.filter(r=>r.status==='PARTIAL').length+'  FAIL: '+results.filter(r=>r.status==='FAIL').length+'  NOT RUN: '+results.filter(r=>r.status==='NOT RUN').length);
if(results.some(r=>r.status!=='PASS'))process.exitCode=1;
