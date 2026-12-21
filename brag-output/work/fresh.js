const {chromium}=require('playwright');const path=require('path');
process.env.PORT='4199';process.env.SUPABASE_URL='';const log=console.log;console.log=()=>{};require('/home/user/chess-with-friends/server.js');console.log=log;
(async()=>{await new Promise(r=>setTimeout(r,500));const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1920,height:1080}});const p=await ctx.newPage();
p.on('pageerror',e=>log('err',e.message));p.on('dialog',d=>d.accept());
await p.route(/cdn\.jsdelivr\.net|fonts\.googleapis|fonts\.gstatic/,r=>r.abort());
await p.goto('http://localhost:4199/');await p.waitForTimeout(2500);await p.screenshot({path:'fresh1.png'});
log('view',await p.evaluate(()=>document.body.dataset.view));
log('buttons',await p.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.id+':'+b.textContent.trim().slice(0,30))));
await b.close();process.exit(0)})()
