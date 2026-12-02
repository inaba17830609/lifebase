'use strict';
// No password or session token is stored on disk. A public key is not a secret.
const CLOUD_CONFIG='lifebase-cloud-config-v1';
let cloudConfig={url:'https://ixpxzwfosxthcwspiusv.supabase.co',key:''}, cloudSession=null, cloudBusy=false, cloudMessage='';
try{cloudConfig=JSON.parse(localStorage.getItem(CLOUD_CONFIG)||'null')||cloudConfig}catch{}
const cloudClone=x=>JSON.parse(JSON.stringify(x));
function cloudCanonical(x){if(Array.isArray(x))return '['+x.map(cloudCanonical).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+cloudCanonical(x[k])).join(',')+'}';return JSON.stringify(x)}
function cloudSnapshot(){let s=cloudClone(state);for(let r of s.fixed)delete r.paidMonth;return s}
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
function cloudRemember(revision){localStorage.setItem(cloudMetaKey(),JSON.stringify({revision}))}
async function cloudRequest(path,{method='GET',body,token,prefer}={}){
 if(!cloudConfigValid(cloudConfig.url,cloudConfig.key))throw Error('接続設定を確認してください');
 const headers={apikey:cloudConfig.key,'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;if(prefer)headers.Prefer=prefer;
 const response=await fetch(cloudConfig.url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});
 if(!response.ok){if(path.startsWith('/auth/')&&response.status===400)throw Error('ログインできません。LIFEBASE専用のメールアドレス・パスワード、ユーザーの確認状態を確認してください。');if(response.status===401||response.status===403)throw Error('認証またはアクセス権限を確認してください');if(response.status===409)throw Error('他の端末で更新されました。データを確認してください');throw Error('通信エラー HTTP '+response.status)}
 return response.status===204?null:await response.json();
}
function cloudPath(){return '/rest/v1/lifebase_state?user_id=eq.'+encodeURIComponent(cloudSession.user.id)}
async function cloudGet(){let rows=await cloudRequest(cloudPath()+'&select=revision,payload',{token:cloudSession.access_token});if(!Array.isArray(rows)||rows.length>1)throw Error('クラウド応答が不正です');let row=rows[0]||null;if(row&&(!Number.isInteger(row.revision)||row.revision<1))throw Error('クラウドの版番号が不正です');return row}
async function cloudLogin(email,password){let data=await cloudRequest('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});if(!data?.access_token||!/^[-a-f0-9]{36}$/i.test(data?.user?.id||''))throw Error('認証応答が不正です');cloudSession={access_token:data.access_token,user:{id:data.user.id}};return 'ログインしました。送信または受信を選んでください。'}
async function cloudPush(){if(!cloudSession)throw Error('ログインしてください');let snapshot=cloudSnapshot(),base=cloudBase(),row=await cloudGet();if(row&&row.revision!==base)throw Error('未取得の更新があります。バックアップ後、クラウドから受信してください。上書きはしていません。');if(!row&&base!==null)throw Error('クラウドの記録が見つかりません。再設定が必要です。');if(!confirm('この端末の全データをクラウドへ送信しますか？'))return '送信を中止しました';let next=base===null?1:base+1;let rows=await cloudRequest(row?cloudPath()+'&revision=eq.'+base:'/rest/v1/lifebase_state',{method:row?'PATCH':'POST',body:row?{payload:snapshot,revision:next}:{user_id:cloudSession.user.id,payload:snapshot,revision:next},token:cloudSession.access_token,prefer:'return=representation'});if(!Array.isArray(rows)||rows.length!==1||rows[0].revision!==next)throw Error('競合または権限エラー。送信結果を確認してください。');cloudRemember(next);return cloudCanonical(snapshot)===cloudCanonical(cloudSnapshot())?'クラウドに送信しました':'送信後に端末データが変更されました。もう一度送信してください'}
async function cloudPull(){if(!cloudSession)throw Error('ログインしてください');let before=cloudCanonical(cloudSnapshot()),row=await cloudGet();if(!row)return 'クラウドにまだデータがありません';let incoming=validate(cloudClone(row.payload));if(before!==cloudCanonical(cloudSnapshot()))throw Error('通信中に端末データが変更されました。再試行してください');if(!confirm('端末の全データをクラウドの内容に置き換えますか？ 未送信の記録は失われます。先にJSONバックアップを推奨します。'))return '受信を中止しました';// Keep one recoverable prior copy; stop if local storage is full.
 localStorage.setItem('lifebase-cloud-before-pull',JSON.stringify(state));if(!commit(incoming))throw Error('受信データの保存に失敗しました');cloudRemember(row.revision);return 'クラウドから受信しました'}
function cloudPanel(){return section('クラウド同期（手動）')+`<div class="panel settingsform"><p>ログイン後、送信・受信で端末を共有します。自動同期ではありません。パスワードは保存しません。</p>${cloudSession?`<p>ログイン中</p><div class="cloudbuttons"><button class="primary" data-cloud="push">クラウドに送信 ↑</button><button class="secondary" data-cloud="pull">クラウドから受信 ↓</button><button class="secondary" data-cloud="logout">ログアウト</button></div>`:`<label>Supabase URL<input id="cloudUrl" type="url" value="${esc(cloudConfig.url||'https://ixpxzwfosxthcwspiusv.supabase.co')}" placeholder="https://...supabase.co" autocomplete="off"></label><label>公開用キー（sb_publishable_...）<input id="cloudKey" type="password" value="${esc(cloudConfig.key)}" autocomplete="off"></label><button class="secondary" data-cloud="config">接続設定を保存</button><p class="small">接続設定を保存してからログインしてください。ログイン時にも設定を確認します。</p><label>メールアドレス<input id="cloudEmail" type="email" autocomplete="username"></label><label>パスワード<input id="cloudPassword" type="password" autocomplete="current-password"></label><button class="primary" data-cloud="login">ログイン</button>`}<p id="cloudStatus" role="status" aria-live="polite" style="min-height:1.5em;color:#a6dfcc;overflow-wrap:anywhere">${esc(cloudBusy?'通信中…':cloudMessage)}</p><p class="small">端末上のデータはログアウトしても残ります。共用端末では使わないでください。</p><button class="secondary" data-cloud="recover">受信前の端末データを復元</button></div>`}
const cloudOldSettings=settings;settings=function(){return cloudOldSettings()+cloudPanel()};
const cloudOldHome=home;home=function(){return cloudOldHome().replace('>端末保存</span>',cloudSession?'>手動同期</span>':'>端末保存</span>')};
document.addEventListener('click',async e=>{
 let b=e.target.closest('button'),action=b?.dataset.cloud;if(!action||cloudBusy)return;
 if(action==='config'||action==='login'){
   try{cloudInputConfig()}catch(err){cloudStatus(err.message);return}
   if(action==='config'){cloudStatus('接続設定を保存しました。下のログイン欄に入力してください。');return}
   const email=$('#cloudEmail').value.trim(),password=$('#cloudPassword').value;
   if(!email||!password){cloudStatus('メールアドレスとパスワードを入力してください。');return}
   cloudBusy=true;cloudStatus('ログイン中…');b.disabled=true;
   try{cloudMessage=await cloudLogin(email,password);render()}
   catch(err){cloudStatus(err.message||'ログインに失敗しました');$('#cloudPassword').value=''}
   finally{cloudBusy=false;b.disabled=false;if(cloudSession)render()}
   return;
 }
 try{if(action==='logout'){cloudSession=null;cloudMessage='ログアウトしました（端末データは残ります）';render();return}
 if(action==='recover'){let raw=localStorage.getItem('lifebase-cloud-before-pull');if(!raw)throw Error('受信前のバックアップはありません');let previous=validate(JSON.parse(raw));if(confirm('現在の端末データを受信前の内容で置き換えますか？')){if(commit(previous))cloudMessage='端末データを復元しました。送信前に内容を確認してください'}render();return}
 cloudBusy=true;render();cloudMessage=await (action==='push'?cloudPush():cloudPull());
 }catch(err){cloudMessage=err.message||'処理に失敗しました'}finally{cloudBusy=false;render()}
});
render();
