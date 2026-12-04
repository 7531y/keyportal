// Real gateway/SQLite integration with a local synthetic bridge only.
// This file never loads the mother Key and never reaches an external host.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { LocalApi, baseUrl } from '../scripts/local-api.mjs';
import { parseMoney, formatMoney } from '../src/billing-policy.mjs';

const root='D:/CodexData/KeyPortal-Public';
const run='prepaid-offline-'+new Date().toISOString().replace(/[-:.TZ]/g,'');
const dir=`${root}/test/${run}`;mkdirSync(dir,{recursive:true});
const privateFile=`${root}/secrets/${run}.json`;
const secrets={users:[],keys:[]};const saveSecrets=()=>writeFileSync(privateFile,JSON.stringify(secrets,null,2),{mode:0o600});
const bridgeKey=JSON.parse(readFileSync(`${root}/secrets/prepaid-runtime.json`,'utf8')).bridgeKey;
const models=['cdance2.5-0807','cdance2.0-0807','cdance2.0-fast-0807','cdance2.0-mini-0807'];
const prices=['70','46','37','23'];
const report={run,mode:'synthetic-local-only',checks:[],tasks:[]};
const saveReport=()=>writeFileSync(`${dir}/report.json`,JSON.stringify(report,null,2));
const check=(name,passed,details={})=>{report.checks.push({name,passed,...details});saveReport();assert.ok(passed,name);console.log('PASS '+name)};
const tasks=new Map();let submissions=0,blockQueries=false;
const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body))};
const server=createServer(async(req,res)=>{
 if(req.headers.authorization!=='Bearer '+bridgeKey)return send(res,401,{error:{code:'unauthorized'}});
 if(req.method==='POST'){
  let raw='';for await(const chunk of req)raw+=chunk;
  const body=JSON.parse(raw);submissions++;
  if(body.seed===905)return send(res,409,{error:{code:'PILOT_BUDGET_EXHAUSTED'}});
  if(body.seed===901)return send(res,500,{error:{code:'synthetic_unknown'}});
  const id=run.replaceAll('-','_')+'_'+submissions;tasks.set(id,body);return send(res,200,{id});
 }
 const id=req.url.split('/').pop(),body=tasks.get(id);
 if(!body)return send(res,404,{error:{code:'not_found'}});
 if(blockQueries||body.seed===903)return send(res,503,{error:{code:'synthetic_query_failure'}});
 return send(res,200,{id:body.seed===906?'wrong_provider_id':id,model:body.model,duration:5,status:body.seed===902?'failed':'succeeded',usage:{total_tokens:body.seed===904?999999:108900},content:{video_url:'https://example.invalid/synthetic-prepaid-video.mp4'}});
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(5401,'127.0.0.1',resolve)});
const admin=new LocalApi();const clients=[];
let seed=1000;
const body=(model=models[3],chosenSeed=seed++)=>({model,duration:5,resolution:'720p',ratio:'16:9',generate_audio:false,seed:chosenSeed,watermark:false,content:[{type:'text',text:'A red ceramic cup stands on a wooden table in daylight.'}]});
async function relay(key,method,path,payload,reference){
 const response=await fetch(baseUrl+path,{method,headers:{authorization:'Bearer '+key.key,'content-type':'application/json',connection:'close',...(reference?{'Idempotency-Key':reference}:{})},body:payload?JSON.stringify(payload):undefined,redirect:'error',signal:AbortSignal.timeout(90000)});
 return {status:response.status,body:await response.json()};
}
const path='/v1/contents/generations/tasks';
async function newCustomer(suffix){
 const credentials={username:'kpof'+run.slice(-10)+suffix,password:'Kp!'+randomBytes(24).toString('base64url')};secrets.users.push(credentials);saveSecrets();
 await admin.ok('POST','/api/user/',{...credentials,role:1,display_name:'本机账务模拟 '+suffix});
 const item=(await admin.ok('GET','/api/user/?p=1&page_size=100')).data.items.find(u=>u.username===credentials.username);
 await admin.ok('POST','/api/user/manage',{id:item.id,action:'add_quota',mode:'override',value:0});
 await admin.ok('POST','/api/keyportal/admin/enable',{user_id:item.id});
 const api=new LocalApi();await api.login(credentials);const c={api,id:item.id};clients.push(c);return c;
}
async function newKey(c,label,limit,options={}){
 await c.api.ok('POST','/api/token/',{name:label,expired_time:-1,remain_quota:0,unlimited_quota:true,model_limits_enabled:true,model_limits:models.join(','),...options});
 const token=(await c.api.ok('GET','/api/token/?p=1&page_size=100')).data.items.find(k=>k.name===label);
 const key={id:token.id,key:(await c.api.ok('POST',`/api/token/${token.id}/key`)).data.key,owner:c.id};secrets.keys.push(key);saveSecrets();
 await c.api.ok('PUT','/api/keyportal/keys/limit',{token_id:token.id,limit});return key;
}
async function view(c){return (await c.api.ok('GET','/api/keyportal/self')).data}
async function credit(c,amount,ref){return admin.request('POST','/api/keyportal/admin/credit',{user_id:c.id,amount,reference:ref})}
const reconciliation='/api/keyportal/admin/reconciliation';
const command=(id,reference,overrides={})=>({task_id:id,operation:'settle',reference:run+'-'+reference,evidence:'Synthetic bill verified locally. No provider generation or actual cost.',outcome:'failed',charge_cny:'0',cost_cny:'0',total_tokens:0,...overrides});
async function preview(cmd){return {...cmd,expected_state:(await admin.ok('POST',reconciliation+'/preview',cmd)).data.expected_state}}
async function reconcile(cmd){const prepared=await preview(cmd);return (await admin.ok('POST',reconciliation+'/apply',prepared)).data}
async function waitTask(key,id,wanted='succeeded'){
 for(let i=0;i<40;i++){
  const result=await relay(key,'GET',path+'/'+id);if(result.body.status===wanted){report.tasks.push({id,status:wanted,billing:result.body.billing,usage:result.body.usage});saveReport();return result.body}
  await delay(500);
 }
 throw new Error('Task did not reach '+wanted);
}
try{
 await admin.login(JSON.parse(readFileSync(`${root}/secrets/local-accounts.json`,'utf8')).admin);
 for(let i=0;i<models.length;i++)await admin.ok('POST','/api/keyportal/admin/prices',{model:models[i],cost_per_million:prices[i],sale_per_million:prices[i],reserve_tokens:150000,evidence:'Verified 2026-11-12 provider UI, 720p without video input; synthetic test'});
 const a=await newCustomer('a'),b=await newCustomer('b'),c=await newCustomer('c');
 const ka=await newKey(a,'all-models','100'),kb=await newKey(b,'zero-balance','100'),kc1=await newKey(c,'shared-first','100'),kc2=await newKey(c,'shared-second','100');
 const ref=run+'-receipt-a';assert.equal((await credit(a,'100.000000000001',ref)).status,200);assert.equal((await credit(a,'100.000000000001',ref)).status,200);
 check('same receipt credits once at 12-place precision',(await view(a)).wallet.balance==='100.000000000001');
 check('receipt amount mismatch rejected',(await credit(a,'101',ref)).status===409);
 check('receipt cannot be reused for another customer',(await credit(b,'100.000000000001',ref)).status===409);
 check('customer cannot use admin credit endpoint',(await a.api.request('POST','/api/keyportal/admin/credit',{user_id:a.id,amount:'1',reference:run+'-forged'})).status===403);
 check('customer cannot edit another Key limit',(await b.api.request('PUT','/api/keyportal/keys/limit',{token_id:ka.id,limit:'50'})).status===409);
 const before=submissions;
 check('zero balance rejected before upstream',(await relay(kb,'POST',path,body(),'zero-balance-001')).status===409&&submissions===before);
 check('missing idempotency reference rejected',(await relay(ka,'POST',path,body())).status===409&&submissions===before);
 check('expensive unsupported parameters rejected',(await relay(ka,'POST',path,{...body(),resolution:'1080p'},'invalid-profile-001')).status===400&&submissions===before);
 check('native non-video route cannot spend a second wallet',(await relay(ka,'POST','/v1/chat/completions',{model:'kp-mock-text',messages:[]},'native-route-001')).status===403&&submissions===before);
 const expired=await newKey(a,'expired','20',{expired_time:Math.floor(Date.now()/1000)-1});
 check('expired Key rejected',(await relay(expired,'POST',path,body(),'expired-key-001')).status===401&&submissions===before);
 const restricted=await newKey(a,'restricted','20',{model_limits:models[0]});
 check('model restriction enforced in prepaid relay',(await relay(restricted,'POST',path,body(),'restricted-key-001')).status===409&&submissions===before);
 blockQueries=true;const request=body();const submitted=await relay(ka,'POST',path,request,'idempotent-video-001');assert.equal(submitted.status,200);const firstID=submitted.body.id;
 const held=(await view(a)).wallet;check('submission reserves funds without deducting settled balance',held.balance==='100.000000000001'&&held.held==='3.450000000000');
 const afterSubmit=submissions;const repeated=await relay(ka,'POST',path,request,'idempotent-video-001');
 check('same request returns same task without another upstream call',repeated.body.id===firstID&&submissions===afterSubmit);
 check('changed body with same reference rejected',(await relay(ka,'POST',path,body(),'idempotent-video-001')).status===409&&submissions===afterSubmit);
 check('cross-customer task query rejected',(await relay(kb,'GET',path+'/'+firstID)).status===404);
 await admin.ok('POST','/api/keyportal/admin/prices',{model:models[3],cost_per_million:'23',sale_per_million:'46',reserve_tokens:150000,evidence:'Synthetic changed sale-price version for frozen-price regression'});
 // Restart the actual application while a genuine durable reservation is open.
 execFileSync('pwsh.exe',['-NoProfile','-File','D:/Projects/KeyPortal-Public/scripts/stop-local.ps1'],{stdio:'ignore',windowsHide:true});
 execFileSync('pwsh.exe',['-NoProfile','-File','D:/Projects/KeyPortal-Public/scripts/start-local.ps1'],{stdio:'ignore',windowsHide:true});
 check('pending reservation survives application restart',(await view(a)).wallet.held==='3.450000000000');
 blockQueries=false;const first=await waitTask(ka,firstID);
 check('settlement uses original price and actual Tokens',first.billing.charge_cny==='2.504700000000'&&first.usage.total_tokens===108900);
 check('settlement releases the unused reservation',(await view(a)).wallet.balance==='97.495300000001'&&(await view(a)).wallet.held==='0.000000000000');
 for(let i=0;i<3;i++)await relay(ka,'GET',path+'/'+firstID);
 check('repeated result queries do not charge again',(await view(a)).wallet.spent==='2.504700000000');
 await admin.ok('POST','/api/keyportal/admin/prices',{model:models[3],cost_per_million:'23',sale_per_million:'23',reserve_tokens:150000,evidence:'Restore verified at-cost price after synthetic version test'});
 await a.api.ok('PUT','/api/keyportal/keys/limit',{token_id:ka.id,limit:'2.5047'});
 check('fully exhausted CNY Key can query a paid task',(await relay(ka,'GET',path+'/'+firstID)).status===200);
 const paidBefore=submissions;check('exhausted Key cannot submit',(await relay(ka,'POST',path,body(),'key-limit-zero-001')).status===409&&submissions===paidBefore);
 await a.api.ok('PUT','/api/keyportal/keys/limit',{token_id:ka.id,limit:'100'});
 await admin.ok('POST','/api/keyportal/admin/freeze',{user_id:a.id,frozen:true});await credit(a,'1',run+'-frozen-credit');
 check('credit does not unfreeze an account',(await view(a)).wallet.frozen&&(await relay(ka,'POST',path,body(),'frozen-account-001')).status===409&&submissions===paidBefore);
 check('frozen account can still query paid tasks',(await relay(ka,'GET',path+'/'+firstID)).status===200);
 await admin.ok('POST','/api/keyportal/admin/freeze',{user_id:a.id,frozen:false});
 await credit(c,'3.45',run+'-receipt-c');blockQueries=true;
 const race=await Promise.all([relay(kc1,'POST',path,body(),'shared-race-001'),relay(kc2,'POST',path,body(),'shared-race-002')]);
 check('two Keys atomically share one account reservation',race.filter(r=>r.status===200).length===1&&race.filter(r=>r.status===409).length===1&&submissions===paidBefore+1);
 blockQueries=false;const winner=race.find(r=>r.status===200);await waitTask(kc1,winner.body.id);
 check('shared account only settled once',(await view(c)).wallet.balance==='0.945300000000');
 const limited=await newKey(a,'one-request-limit','3.45');blockQueries=true;const keyBefore=submissions;
 const keyRace=await Promise.all([relay(limited,'POST',path,body(),'key-race-001'),relay(limited,'POST',path,body(),'key-race-002')]);
 check('one Key cannot overspend across concurrent requests',keyRace.filter(r=>r.status===200).length===1&&submissions===keyBefore+1);
 blockQueries=false;await waitTask(limited,keyRace.find(r=>r.status===200).body.id);
 let paidFailure;
 for(const badSeed of [901,902,904,906]){
  const response=await relay(ka,'POST',path,body(models[3],badSeed),'uncertain-case-'+badSeed);assert.equal(response.status,200);await waitTask(ka,response.body.id,'needs_reconciliation');
  check('unknown or unverified outcome retains funds '+badSeed,(await view(a)).wallet.held==='3.450000000000');
  const attempts=submissions;check('uncertain outcome blocks new submissions '+badSeed,(await relay(ka,'POST',path,body(),'blocked-uncertain-'+badSeed)).status===409&&submissions===attempts);
  const taskID=response.body.id;
  check('retired direct release cannot mutate ledger '+badSeed,(await admin.request('POST','/api/keyportal/admin/release',{task_id:taskID,evidence:'Synthetic zero charge'})).status===410&&(await view(a)).wallet.held==='3.450000000000');
  const cmd=command(taskID,'settle-'+badSeed,badSeed===902?{charge_cny:'2.5',cost_cny:'2.5',total_tokens:108900}:{});
  const prepared=await preview(cmd);
  check('preview preserves reservation '+badSeed,(await view(a)).wallet.held==='3.450000000000');
  check('preview cannot confirm altered instructions '+badSeed,(await admin.request('POST',reconciliation+'/apply',{...prepared,evidence:prepared.evidence+' Changed after preview.'})).status===409);
  const audit=(await admin.ok('POST',reconciliation+'/apply',prepared)).data;
  const duplicate=(await admin.ok('POST',reconciliation+'/apply',prepared)).data;
  check('manual settlement is idempotent and clears reservation '+badSeed,audit.id===duplicate.id&&(await view(a)).wallet.held==='0.000000000000');
  if(badSeed===902)paidFailure={taskID,prepared,audit};
 }
 const identity=(await admin.ok('GET',reconciliation+'/tasks/'+paidFailure.taskID)).data;
 check('paid failed task has immutable administrator evidence',identity.task.charge==='2.500000000000'&&identity.history[0].evidence===paidFailure.prepared.evidence&&identity.history[0].actor_id>0&&identity.upstream_id.length>0);
 check('customer cannot read administrator task evidence',(await a.api.request('GET',reconciliation+'/tasks/'+paidFailure.taskID)).status===403);
 check('customer cannot preview or apply reconciliation',(await a.api.request('POST',reconciliation+'/preview',paidFailure.prepared)).status===403&&(await a.api.request('POST',reconciliation+'/apply',paidFailure.prepared)).status===403);
 const conflict={...paidFailure.prepared,charge_cny:'2',cost_cny:'2'};
 check('reused reconciliation reference rejects changed totals',(await admin.request('POST',reconciliation+'/apply',conflict)).status===409);
 let adjustment=command(paidFailure.taskID,'correction',{operation:'adjust',charge_cny:'2.000000000001',cost_cny:'2.000000000001',total_tokens:108900});
 let prepared=await preview(adjustment);
 await admin.ok('POST','/api/keyportal/admin/freeze',{user_id:a.id,frozen:true});
 check('stale preview rejected after wallet state changes',(await admin.request('POST',reconciliation+'/apply',prepared)).status===409);
 const refunded=await reconcile(adjustment);
 check('cost correction refunds exact difference without unfreezing',refunded.balance_delta==='0.499999999999'&&(await view(a)).wallet.frozen);
 const changed=await reconcile(command(paidFailure.taskID,'supplement',{operation:'adjust',charge_cny:'2.1',cost_cny:'2.1',total_tokens:108900}));
 check('additional verified cost charges only difference',changed.balance_delta==='-0.099999999999');
 const customerJSON=JSON.stringify(await view(a));
 check('customer view excludes provider identity and private evidence',!customerJSON.includes(identity.upstream_id)&&!customerJSON.includes(paidFailure.prepared.evidence));
 await admin.ok('POST','/api/keyportal/admin/freeze',{user_id:a.id,frozen:false});
 // Recover an accepted synthetic task after losing its submission response.
 const lost=await relay(ka,'POST',path,body(models[3],901),'lost-response-bind');await waitTask(ka,lost.body.id,'needs_reconciliation');
 const bind={task_id:lost.body.id,operation:'bind',upstream_id:identity.upstream_id,reference:run+'-bind',evidence:'Verified synthetic accepted provider task after lost response'};
 check('provider identity cannot be linked to another task',(await admin.request('POST',reconciliation+'/preview',bind)).status===409);
 bind.upstream_id=run.replaceAll('-','_')+'_recovered';tasks.set(bind.upstream_id,body());
 const postCount=submissions;await reconcile(bind);await waitTask(ka,lost.body.id);
 check('binding recovers result without another submission',submissions===postCount);
 blockQueries=true;const paused=await relay(ka,'POST',path,body(),'manual-pause');
 await reconcile({task_id:paused.body.id,operation:'hold',reference:run+'-hold',evidence:'Synthetic operator pauses polling for billing review'});
 blockQueries=false;
 check('held task cannot automatically settle from a later query',(await relay(ka,'GET',path+'/'+paused.body.id)).body.status==='needs_reconciliation'&&(await view(a)).wallet.held==='3.450000000000');
 await reconcile({task_id:paused.body.id,operation:'bind',reference:run+'-resume',evidence:'Synthetic verified provider identity resumes polling'});
 await waitTask(ka,paused.body.id);
 execFileSync('pwsh.exe',['-NoProfile','-File','D:/Projects/KeyPortal-Public/scripts/stop-local.ps1'],{stdio:'ignore',windowsHide:true});
 execFileSync('pwsh.exe',['-NoProfile','-File','D:/Projects/KeyPortal-Public/scripts/start-local.ps1'],{stdio:'ignore',windowsHide:true});
 const durable=(await admin.ok('GET',reconciliation+'/tasks/'+paidFailure.taskID)).data;
 check('corrections and original evidence survive actual process restart',durable.task.charge==='2.100000000000'&&durable.history.length===3&&durable.history.some(row=>row.id===paidFailure.audit.id&&row.after_charge==='2.500000000000'));
 const balanceBefore=(await view(a)).wallet.balance;const guardReject=await relay(ka,'POST',path,body(models[3],905),'guard-reject-001');
 await waitTask(ka,guardReject.body.id,'failed');check('known local pre-forward rejection releases without debit',(await view(a)).wallet.balance===balanceBefore&&(await view(a)).wallet.held==='0.000000000000');
 await a.api.ok('PUT','/api/token/?status_only=true',{id:ka.id,status:2});const stopped=submissions;
 check('disabled Key cannot query paid tasks',(await relay(ka,'GET',path+'/'+firstID)).status===401);
 check('disabled Key cannot submit',(await relay(ka,'POST',path,body(),'disabled-key-001')).status===401&&submissions===stopped);
 const final=await view(a);check('customer ledger balances reconcile exactly',parseMoney(final.wallet.balance)+parseMoney(final.wallet.spent)===parseMoney('101.000000000001')&&final.wallet.held==='0.000000000000');
 check('other customer sees no task or ledger leakage',(await view(b)).tasks.length===0&&(await view(b)).entries.length===0);
 report.finalAccounts=await Promise.all(clients.map(async c=>({id:c.id,...(await view(c)).wallet})));
 report.syntheticSubmissions=submissions;report.passed=true;
} catch(error){report.passed=false;report.error=error.message;process.exitCode=1;console.log('FAILED '+error.message)}
finally{
 for(const c of clients){try{await admin.ok('POST','/api/keyportal/admin/freeze',{user_id:c.id,frozen:true})}catch{report.freezeIncomplete=true}}
 server.closeAllConnections();server.close();saveReport();writeFileSync(`${root}/test/prepaid-integration-latest.json`,JSON.stringify({report:`${dir}/report.json`,privateFile},null,2));
 console.log(JSON.stringify({report:`${dir}/report.json`,passed:report.passed,checks:report.checks.length,syntheticSubmissions:submissions}));
}
