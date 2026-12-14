// Drives the REAL app (in-memory store, fictional players) and saves screenshots for the video.
const path=require('path');const {chromium}=require('playwright');
process.env.PORT='4177';process.env.SUPABASE_URL='';process.env.DAMAGE_MOVE_MS='2000';process.env.DAMAGE_BUDGET_MS='60000';delete process.env.ANTHROPIC_API_KEY;
const PORT=process.env.PORT;const OUT=path.join(__dirname,'real');require('fs').mkdirSync(OUT,{recursive:true});
const ROOT=path.join(__dirname,'..','..');
const log=console.log;console.log=()=>{};require(ROOT+'/server.js');console.log=log;
const app=require(ROOT+'/lib/app');const fx=require(ROOT+'/scripts/fixtures/damage-games.json');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const api=async(route,body,who)=>{const r=await fetch(`http://localhost:${PORT}/api?r=${route}`,{method:'POST',headers:{'content-type':'application/json',...(who?{'x-name':who.name,'x-token':who.token}:{})},body:JSON.stringify(body||{})});return {status:r.status,...(await r.json())}};
const sq=q=>'abcdefgh'.indexOf(q[0])+(8-+q[1])*8;
(async()=>{await sleep(400);
 const su=async n=>{const r=await api('signup',{email:n+'@x.io',password:'password1',username:n});return {name:r.name,token:r.token}};
 const P={};for(const n of ['maya','theo','ada','kasper','nova','leo'])P[n]=await su(n);
 const play=async(w,b,ucis,end)=>{const g=await api('create',{color:'w',tc:{base:300,inc:0}},P[w]);await api('join',{code:g.code},P[b]);
  for(const [i,u] of ucis.entries()){const r=await api('move',{code:g.code,from:sq(u.slice(0,2)),to:sq(u.slice(2,4)),promo:u[4]?u[4].toUpperCase():undefined},P[i%2?b:w]);if(!r.ok){log('move fail',u,JSON.stringify(r).slice(0,100));break}}
  if(end==='resign')await api('resign',{code:g.code},P[ucis.length%2?b:w]);await sleep(30);await app.damageIdle();return g.code};
 const legal=fx[0].ucis, scholar=['e2e4','e7e5','f1c4','b8c6','d1h5','g8f6','h5f7'];
 // maya builds a win streak
 for(const o of ['theo','ada','kasper','nova','leo','theo','ada'])await play('maya',o,scholar);
 await play('theo','ada',legal);const lc=await play('ada','kasper',legal);
 // a live game in progress: maya vs theo
 const g=await api('create',{color:'w',tc:{base:300,inc:0}},P.maya);await api('join',{code:g.code},P.theo);
 for(const [i,u] of ['e2e4','e7e5','g1f3','b8c6','f1b5','a7a6','b5a4','g8f6'].entries())await api('move',{code:g.code,from:sq(u.slice(0,2)),to:sq(u.slice(2,4))},P[i%2?'theo':'maya']);
 const br=await chromium.launch();
 const open=async(u,vw)=>{const ctx=await br.newContext({viewport:vw||{width:1920,height:1080},deviceScaleFactor:1});const page=await ctx.newPage();
  page.on('pageerror',e=>log('pageerror',e.message));page.on('dialog',d=>d.accept());
  await page.route(/cdn\.jsdelivr\.net|fonts\.googleapis|fonts\.gstatic/,r=>r.abort());
  await ctx.addInitScript(x=>localStorage.setItem('chess:user',JSON.stringify(x)),u);return page};
 for(const [i,x] of fx.slice(1).entries()){const ws=['theo','nova','leo','kasper'][i%4],bs=['ada','kasper','theo','nova'][i%4];await play(ws,bs,x.ucis,x.reason==='resignation'?'resign':undefined).catch(()=>{})}
 const base=`http://localhost:${PORT}/`;
 const L=await open(P.ada);
 await L.goto(base+'?game='+lc);await sleep(3000);
 await L.click('#mvFirst');await sleep(300);
 for(let i=0;i<=13;i++){await L.screenshot({path:OUT+`/ply${String(i).padStart(2,'0')}.png`});if(i<13){await L.click('#mvNext');await sleep(350)}}
 await L.goto(base);await sleep(2500);
 await L.evaluate(()=>{const e=document.querySelector('#dmgcard');if(e)e.scrollIntoView({block:'center'})});await sleep(800);await L.screenshot({path:OUT+'/damage.png'});
 const bb=await L.$('#dmgcard');if(bb)await bb.screenshot({path:OUT+'/damagecard.png'});
 for(const [id,n] of [['navLb','lb'],['navTour','tour'],['navRivals','rivals'],['navTune','live'],['navReels','reels'],['navLearn','learn'],['navPuzzles','puzzles'],['navAnalysis','analysis']]){await L.click('#'+id).catch(()=>{});await sleep(2200);await L.screenshot({path:OUT+`/${n}.png`})}
 await br.close();process.exit(0)})().catch(e=>{log(e);process.exit(1)});
