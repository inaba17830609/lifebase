'use strict';
// Passwords are never stored. Session tokens persist only on opted-in personal devices.
const CLOUD_CONFIG='lifebase-cloud-config-v1', CLOUD_AUTH='lifebase-auth-session-v1';
let cloudKeep=false,cloudRefreshTask=null;
let cloudConfig={url:'https://ixpxzwfosxthcwspiusv.supabase.co',key:''}, cloudSession=null, cloudBusy=false, cloudMessage='';
try{cloudConfig=JSON.parse(localStorage.getItem(CLOUD_CONFIG)||'null')||cloudConfig}catch{}
const cloudClone=x=>JSON.parse(JSON.stringify(x));
function cloudCanonical(x){if(Array.isArray(x))return '['+x.map(cloudCanonical).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+cloudCanonical(x[k])).join(',')+'}';return JSON.stringify(x)}
function cloudClean(value){let s=cloudClone(value);for(let r of s.fixed)delete r.paidMonth;return s}
function cloudSnapshot(){return cloudClean(state)}
function cloudConfigValid(url,key){return /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)}
function cloudInputConfig(){
 const url=$('#cloudUrl').value.trim().replace(/\/+$/,''), key=$('#cloudKey').value.trim();
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))throw Error('URLの形式が違います。SupabaseのProject URLを入力してください。');
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))throw Error('公開用キーの形式が違います。sb_publishable_ で始まるキー全体をコピーしてください。秘密キーは入力しないでください。');
 const next={url,key};
 try{localStorage.setItem(CLOUD_CONFIG,JSON.stringify(next))}catch{throw Error('ブラウザの端末保存が使えません。HTMLをダウンロードしてEdgeまたはChromeで直接開いてください。')}
 cloudConfig=next;
}
function cloudStatus(message){cloudMessage=message;const el=$('#cloudStatus');if(el)el.textContent=message;}
function cloudMetaKey(){return 'lifebase-cloud-revision:'+cloudConfig.url+':'+cloudSession.user.id}
function cloudBase(){try{let x=JSON.parse(localStorage.getItem(cloudMetaKey())||'null');return Number.isInteger(x?.revision)&&x.revision>0?x.revision:null}catch{return null}}
function cloudRemember(revision,snapshot){localStorage.setItem(cloudMetaKey(),JSON.stringify({revision,baseline:cloudCanonical(cloudClean(snapshot)),syncedAt:new Date().toISOString()}))}
async function cloudRequest(path,{method='GET',body,token,prefer}={}){
 if(!cloudConfigValid(cloudConfig.url,cloudConfig.key))throw Error('接続設定を確認してください');
 const headers={apikey:cloudConfig.key,'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;if(prefer)headers.Prefer=prefer;
 const response=await fetch(cloudConfig.url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});
 if(!response.ok){if(path.includes('grant_type=refresh_token')){let e=Error('ログイン状態を更新できませんでした (HTTP '+response.status+')');e.status=response.status;throw e;}if(path.startsWith('/auth/')&&response.status===400)throw Error('ログインできません。LIFEBASE専用のメールアドレス・パスワード、ユーザーの確認状態を確認してください。');if(response.status===401||response.status===403)throw Error('認証またはアクセス権限を確認してください');if(response.status===409)throw Error('他の端末で更新されました。データを確認してください');throw Error('通信エラー HTTP '+response.status)}
 return response.status===204||path.startsWith('/auth/v1/logout')?null:await response.json();
}
function cloudPath(){return '/rest/v1/lifebase_state?user_id=eq.'+encodeURIComponent(cloudSession.user.id)}
async function cloudGet(){let rows=await cloudRequest(cloudPath()+'&select=revision,payload',{token:cloudSession.access_token});if(!Array.isArray(rows)||rows.length>1)throw Error('クラウド応答が不正です');let row=rows[0]||null;if(row&&(!Number.isInteger(row.revision)||row.revision<1))throw Error('クラウドの版番号が不正です');return row}
function cloudReadAuth(){try{const a=JSON.parse(localStorage.getItem(CLOUD_AUTH)||'null');return a&&a.url===cloudConfig.url&&cloudConfigValid(cloudConfig.url,cloudConfig.key)&&a.session?.access_token&&a.session?.refresh_token&&Number.isFinite(a.session.expires_at)&&/^[-a-f0-9]{36}$/i.test(a.session.user?.id||'')?a.session:null}catch{return null}}
function cloudSaveAuth(){if(cloudKeep){try{localStorage.setItem(CLOUD_AUTH,JSON.stringify({url:cloudConfig.url,session:cloudSession}));return true}catch{cloudKeep=false;return false}}return false}
function cloudForgetAuth(){localStorage.removeItem(CLOUD_AUTH);cloudKeep=false;cloudSession=null}
function cloudParseAuth(data,prior){if(!data?.access_token||!data?.refresh_token||!/^[-a-f0-9]{36}$/i.test(data?.user?.id||'')||(prior&&prior.user.id!==data.user.id))throw Error('認証応答が不正です');let expiry=Number(data.expires_at)||Math.floor(Date.now()/1000)+Number(data.expires_in||0);if(!Number.isFinite(expiry)||expiry<=Math.floor(Date.now()/1000))throw Error('認証の有効期限が不正です');return {access_token:data.access_token,refresh_token:data.refresh_token,expires_at:expiry,user:{id:data.user.id}}}
async function cloudLogin(email,password,remember=false){let data=await cloudRequest('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});cloudSession=cloudParseAuth(data);cloudKeep=remember;autoDefault();if(!remember)localStorage.removeItem(CLOUD_AUTH);let saved=cloudSaveAuth();return saved?'ログインしました。この端末でログインを維持します。':remember?'ログインしましたが端末へのログイン状態保存に失敗しました。':'ログインしました。送信または受信を選んでください。'}
function cloudLock(fn){return navigator.locks?.request?navigator.locks.request('lifebase-session:'+cloudConfig.url,fn):fn()}
async function cloudEnsureSession(){if(!cloudSession)throw Error('ログインしてください');if(cloudRefreshTask)return cloudRefreshTask;cloudRefreshTask=cloudLock(async()=>{if(cloudKeep){let stored=cloudReadAuth();if(!stored||stored.user.id!==cloudSession.user.id){cloudKeep=false;cloudSession=null;throw Error('ログインが解除されました。再ログインしてください。')}cloudSession=stored}if(cloudSession.expires_at>Date.now()/1000+60)return;let prev=cloudSession;try{let data=await cloudRequest('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:prev.refresh_token}});cloudSession=cloudParseAuth(data,prev);if(cloudKeep&&!cloudSaveAuth())throw Error('ログイン状態を保存できませんでした。再ログインしてください。')}catch(e){if([400,401,403].includes(e.status)){cloudForgetAuth();throw Error('ログインの有効期限が切れました。再ログインしてください。')}throw e}});try{return await cloudRefreshTask}finally{cloudRefreshTask=null}}
async function cloudLogout(){try{await cloudEnsureSession();await cloudLock(async()=>{await cloudRequest('/auth/v1/logout?scope=local',{method:'POST',token:cloudSession.access_token});cloudForgetAuth()});return 'ログアウトしました（端末データは残ります）'}catch(e){cloudForgetAuth();return '端末のログイン情報を消去しました。サーバー側のログアウトは未確認です。'}}
async function cloudRestore(){let stored=cloudReadAuth();if(!stored)return;cloudKeep=true;cloudSession=stored;autoDefault();cloudBusy=true;try{await cloudEnsureSession();cloudMessage='ログイン状態を復元しました。'}catch(e){cloudMessage=cloudSession?'接続を確認できません。通信回復後に送信・受信を試してください。':e.message}finally{cloudBusy=false;render()}}
async function cloudPush(){await cloudEnsureSession();if(loadError)throw Error('端末データの読込エラー。バックアップを確認してください');let snapshot=cloudSnapshot(),canonical=cloudCanonical(snapshot),raw=localStorage.getItem(KEY),base=cloudBase(),row=await cloudGet();if(!autoUnchanged(raw,canonical))throw Error('端末データが変更されました。送信を中止しました');if(row&&row.revision!==base)throw Error('未取得の更新があります。バックアップ後、クラウドから受信してください。上書きはしていません。');if(!row&&base!==null)throw Error('クラウドの記録が見つかりません。再設定が必要です。');if(!confirm('この端末の全データをクラウドへ送信しますか？'))return '送信を中止しました';if(!autoUnchanged(raw,canonical))throw Error('端末データが変更されました。送信を中止しました');let next=base===null?1:base+1;let rows=await cloudRequest(row?cloudPath()+'&revision=eq.'+base:'/rest/v1/lifebase_state',{method:row?'PATCH':'POST',body:row?{payload:snapshot,revision:next}:{user_id:cloudSession.user.id,payload:snapshot,revision:next},token:cloudSession.access_token,prefer:'return=representation'});if(!Array.isArray(rows)||rows.length!==1||rows[0].revision!==next)throw Error('競合または権限エラー。送信結果を確認してください。');cloudRemember(next,snapshot);return cloudCanonical(snapshot)===cloudCanonical(cloudSnapshot())?'クラウドに送信しました':'送信後に端末データが変更されました。もう一度送信してください'}
async function cloudPull(){await cloudEnsureSession();let before=cloudCanonical(cloudSnapshot()),raw=localStorage.getItem(KEY),row=await cloudGet();if(!row)return 'クラウドにまだデータがありません';let incoming=validate(cloudClone(row.payload));if(!autoUnchanged(raw,before))throw Error('通信中に端末データが変更されました。再試行してください');if(!confirm('端末の全データをクラウドの内容に置き換えますか？ 未送信の記録は失われます。先にJSONバックアップを推奨します。'))return '受信を中止しました';// Keep one recoverable prior copy; stop if local storage is full.
 if(!autoUnchanged(raw,before))throw Error('端末データが変更されました。受信を中止しました');localStorage.setItem('lifebase-cloud-before-pull',raw??JSON.stringify(state));if(!commit(incoming))throw Error('受信データの保存に失敗しました');cloudRemember(row.revision,incoming);return 'クラウドから受信しました'}
function syncSummary(){if(!cloudSession)return '未ログイン・端末保存';if(loadError)return '読込エラー・要確認';const m=autoMeta();if(!m?.baseline)return '同期未確認';if(cloudCanonical(cloudSnapshot())!==m.baseline)return '端末に未送信の変更あり';return '前回同期内容と一致';}
function syncTime(){const t=cloudSession?autoMeta()?.syncedAt:null;return t&&Number.isFinite(Date.parse(t))?new Date(t).toLocaleString('ja-JP'):'未確認';}
function syncDisplay(){const e=$('#syncSummary'),t=$('#syncTime');if(e)e.textContent=syncSummary();if(t)t.textContent=syncTime();const b=$('.syncbadge');if(b)b.textContent=syncSummary();}
function cloudPanel(){return section('クラウド同期')+`<div class="panel settingsform"><p>自動同期は初期状態でON（以前OFFにした端末はOFFのまま）。空の端末は初回復元し、記録のある端末は確認します。競合時は上書きしません。パスワードは保存しません。ログイン維持は個人端末のみで使用してください。</p>${cloudSession?`<p>ログイン中${cloudKeep?"（この端末で維持）":""}</p><p>自動同期：${autoEnabled()?"ON":"OFF"}</p><p>保存状態：<b id="syncSummary">${esc(syncSummary())}</b></p><p>最終同期確認：<span id="syncTime">${esc(syncTime())}</span></p><button class="secondary" data-cloud="auto">${autoEnabled()?"自動同期をOFFにする":"自動同期をONにする"}</button><div class="cloudbuttons"><button class="primary" data-cloud="push">クラウドに送信 ↑</button><button class="secondary" data-cloud="pull">クラウドから受信 ↓</button><button class="secondary" data-cloud="logout">ログアウト</button></div>`:`<label>Supabase URL<input id="cloudUrl" type="url" value="${esc(cloudConfig.url||'https://ixpxzwfosxthcwspiusv.supabase.co')}" placeholder="https://...supabase.co" autocomplete="off"></label><label>公開用キー（sb_publishable_...）<input id="cloudKey" type="password" value="${esc(cloudConfig.key)}" autocomplete="off"></label><button class="secondary" data-cloud="config">接続設定を保存</button><p class="small">接続設定を保存してからログインしてください。ログイン時にも設定を確認します。</p><label>メールアドレス<input id="cloudEmail" type="email" autocomplete="username"></label><label>パスワード<input id="cloudPassword" type="password" autocomplete="current-password"></label><label style="display:flex;align-items:center;gap:8px;flex-direction:row"><input id="cloudKeep" type="checkbox" checked style="width:auto">この端末でログインを維持する</label><button class="primary" data-cloud="login">ログイン</button>`}<p id="cloudStatus" role="status" aria-live="polite" style="min-height:1.5em;color:#a6dfcc;overflow-wrap:anywhere">${esc(cloudBusy?'通信中…':cloudMessage)}</p><p class="small">端末上のデータはログアウトしても残ります。共用端末では使わないでください。</p><button class="secondary" data-cloud="recover">受信前の端末データを復元</button></div>`}
const cloudOldSettings=settings;settings=function(){return cloudOldSettings()+cloudPanel()};
const cloudOldHome=home;home=function(){return cloudOldHome().replace('<span class="status">端末保存</span>',cloudSession?(autoEnabled()?'<span class="status syncbadge">'+esc(syncSummary())+'</span>':'<span class="status">手動同期</span>'):'<span class="status">端末保存</span>')};
document.addEventListener('click',async e=>{
 let b=e.target.closest('button'),action=b?.dataset.cloud;if(!action||cloudBusy)return;
 if(action==='config'||action==='login'){
   try{cloudInputConfig()}catch(err){cloudStatus(err.message);return}
   if(action==='config'){cloudStatus('接続設定を保存しました。下のログイン欄に入力してください。');return}
   const email=$('#cloudEmail').value.trim(),password=$('#cloudPassword').value;
   if(!email||!password){cloudStatus('メールアドレスとパスワードを入力してください。');return}
   cloudBusy=true;cloudStatus('ログイン中…');b.disabled=true;
   try{cloudMessage=await cloudLogin(email,password,$('#cloudKeep').checked===true);render()}
   catch(err){cloudStatus(err.message||'ログインに失敗しました');$('#cloudPassword').value=''}
   finally{cloudBusy=false;b.disabled=false;if(cloudSession)render();autoSchedule()}
   return;
 }
 try{if(action==='auto'){if(!cloudSession)throw Error('ログインしてください');localStorage.setItem(autoKey(),autoEnabled()?'off':'on');cloudMessage=autoEnabled()?'自動同期を有効にしました。':'自動同期を停止しました。';return}
 if(action==='logout'){cloudBusy=true;cloudMessage=await cloudLogout();return}
 if(action==='recover'){let raw=localStorage.getItem('lifebase-cloud-before-pull');if(!raw)throw Error('受信前のバックアップはありません');let previous=validate(JSON.parse(raw));if(confirm('現在の端末データを受信前の内容で置き換えますか？')){if(commit(previous))cloudMessage='端末データを復元しました。送信前に内容を確認してください'}render();return}
 cloudBusy=true;render();const fn=()=>action==='push'?cloudPush():cloudPull();cloudMessage=await (navigator.locks?.request?navigator.locks.request('lifebase-sync:'+cloudConfig.url,fn):fn());
 }catch(err){cloudMessage=err.message||'処理に失敗しました'}finally{cloudBusy=false;render();autoSchedule()}
});
window.addEventListener('storage',e=>{if(e.key===CLOUD_AUTH&&cloudKeep){const saved=cloudReadAuth();if(!saved||saved.user.id!==cloudSession?.user.id){cloudSession=null;cloudKeep=false;cloudMessage='別のタブでログアウトしました。';if(!cloudBusy)render()}else if(!cloudBusy){cloudSession=saved}}});
// Opt-in, conservative snapshot synchronization. No automatic conflict merge.
let autoTimer=null;
function autoKey(){return 'lifebase-auto:'+cloudMetaKey()}
function autoDefault(){try{if(localStorage.getItem(autoKey())===null)localStorage.setItem(autoKey(),'on')}catch{}}
function autoEnabled(){try{return !!cloudSession&&localStorage.getItem(autoKey())==='on'}catch{return false}}
function autoMeta(){try{return JSON.parse(localStorage.getItem(cloudMetaKey())||'null')}catch{return null}}
function autoPristine(snapshot){return cloudCanonical(cloudClean(validate(defaults())))===cloudCanonical(cloudClean(snapshot))}
function autoSchedule(){if(!autoEnabled())return;clearTimeout(autoTimer);autoTimer=setTimeout(autoRun,800)}
function autoStatus(msg){cloudStatus(msg);syncDisplay();const badge=document.querySelector('.syncbadge');if(badge&&(/競合|停止|未完了|初回確認/.test(msg)))badge.textContent='同期要確認'}
function autoUnchanged(raw,canonical){return localStorage.getItem(KEY)===raw&&cloudCanonical(cloudSnapshot())===canonical&&!$('#dialog').open}
async function autoStep(){
 if(loadError)throw Error('端末データの読込エラー。自動同期を停止しました。');
 await cloudEnsureSession();if(!autoEnabled()||$('#dialog').open)return;
 const snap=cloudSnapshot(),local=cloudCanonical(snap),raw=localStorage.getItem(KEY),meta=autoMeta();
 // A tab may not yet have processed a storage event.
 if(raw!==null){const persisted=validate(JSON.parse(raw));for(const r of persisted.fixed)delete r.paidMonth;if(cloudCanonical(persisted)!==local)return;}
 const row=await cloudGet();if(!autoEnabled()||!autoUnchanged(raw,local))return;
 if(!row){autoStatus('クラウドに記録がありません。初回は手動で送信してください。');return;}
 const incoming=validate(cloudClone(row.payload));for(const r of incoming.fixed)delete r.paidMonth;
 const remote=cloudCanonical(incoming);
 if(local===remote){cloudRemember(row.revision,snap);autoStatus('同期済み');return;}
 if(typeof meta?.baseline!=='string'||!Number.isInteger(meta.revision)){
   if(meta===null&&autoPristine(snap)){
     localStorage.setItem('lifebase-cloud-before-pull',JSON.stringify(state));
     if(!commit(incoming))throw Error('復元データの保存に失敗しました');
     cloudRemember(row.revision,incoming);autoStatus('自動受信しました（初回復元）');return;
   }
   autoStatus('初回確認：端末にもデータがあります。JSONバックアップ後、送信・受信を選んでください。');return;
 }
 if(row.revision<meta.revision||(row.revision===meta.revision&&remote!==meta.baseline)){autoStatus('クラウドの履歴が不一致です。自動同期を停止中。');return;}
 const dirty=local!==meta.baseline;
 if(row.revision!==meta.revision){
   if(dirty){autoStatus('競合：端末とクラウドの両方に変更があります。自動上書きしません。JSONバックアップ後、内容を確認してください。');return;}
   localStorage.setItem('lifebase-cloud-before-pull',JSON.stringify(state));
   if(!commit(incoming))throw Error('受信データの保存に失敗しました');
   cloudRemember(row.revision,incoming);autoStatus('自動受信しました');return;
 }
 if(!dirty){autoStatus('同期済み');return;}
 const next=meta.revision+1;
 const rows=await cloudRequest(cloudPath()+'&revision=eq.'+meta.revision,{method:'PATCH',body:{payload:snap,revision:next},token:cloudSession.access_token,prefer:'return=representation'});
 if(!Array.isArray(rows)||rows.length!==1||rows[0].revision!==next){autoStatus('競合：自動送信を中止しました。次の確認までデータを保持します。');return;}
 cloudRemember(next,snap);autoStatus('自動送信しました');
}
async function autoRun(){if(!autoEnabled()||cloudBusy||$('#dialog').open||document.hidden)return;cloudBusy=true;try{const fn=()=>autoStep();if(navigator.locks?.request)await navigator.locks.request('lifebase-sync:'+cloudConfig.url,fn);else await fn()}catch(e){autoStatus('自動同期未完了：'+(e.message||'通信エラー')+'（端末に保持）')}finally{cloudBusy=false}}
const autoOldCommit=commit;commit=function(next){const ok=autoOldCommit(next);if(ok)autoSchedule();return ok};
window.addEventListener('online',autoSchedule);window.addEventListener('focus',autoSchedule);window.addEventListener('storage',e=>{if(e.key===KEY)autoSchedule()});document.addEventListener('visibilitychange',()=>{if(!document.hidden)autoSchedule()});
if(typeof setInterval==='function')setInterval(autoRun,15000);
render();cloudRestore().then(autoSchedule);
