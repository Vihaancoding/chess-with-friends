const {chromium}=require('playwright');
process.env.PORT='4188';process.env.SUPABASE_URL='';const log=console.log;console.log=()=>{};require('/home/user/chess-with-friends/server.js');console.log=log;
(async()=>{await new Promise(r=>setTimeout(r,500));const b=await chromium.launch();const p=await b.newPage({viewport:{width:1440,height:900}});
const bad=[];p.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url())});p.on('pageerror',e=>log('err',e.message));
await p.goto('http://localhost:4188/landing.html');await p.waitForTimeout(1500);
await p.evaluate(async()=>{for(let y=0;y<document.body.scrollHeight;y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,120))}scrollTo(0,0)});await p.waitForTimeout(800);
log('video',await p.evaluate(()=>{const v=document.querySelector('video');return [v.readyState,v.videoWidth,v.paused]}));
log('imgs',await p.evaluate(()=>[...document.images].map(i=>i.naturalWidth)));log('bad',bad);
await p.screenshot({path:'lp-top.png'});await p.screenshot({path:'lp-full.png',fullPage:true});await b.close();process.exit(0)})()
