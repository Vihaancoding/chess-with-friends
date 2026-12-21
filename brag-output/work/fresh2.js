const {chromium}=require('playwright');
process.env.PORT='4198';process.env.SUPABASE_URL='';const log=console.log;console.log=()=>{};require('/home/user/chess-with-friends/server.js');console.log=log;
const api=async(route,body,who)=>{const r=await fetch(`http://localhost:4198/api?r=${route}`,{method:'POST',headers:{'content-type':'application/json',...(who?{'x-name':who.name,'x-token':who.token}:{})},body:JSON.stringify(body||{})});return {status:r.status,...(await r.json())}};
(async()=>{await new Promise(r=>setTimeout(r,500));
const s=await api('signup',{email:'maya@x.io',password:'password1',username:'maya'});const me={name:s.name,token:s.token};
const g=await api('create',{color:'w',tc:{base:300,inc:0}},me);log('game code',g.code);
const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1920,height:1080}});const p=await ctx.newPage();
await p.goto('http://localhost:4198/?game='+g.code);await p.waitForTimeout(2500);
log('view',await p.evaluate(()=>document.body.dataset.view),'| visible buttons',await p.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.textContent.trim().slice(0,24))));
await p.screenshot({path:'fresh2.png'});
log('anon create?',JSON.stringify(await api('create',{color:'w',tc:{base:300,inc:0}},null)).slice(0,160));
await b.close();process.exit(0)})()
