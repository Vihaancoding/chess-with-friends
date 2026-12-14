const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});
p.on('console',m=>console.log('c:',m.text()));p.on('pageerror',e=>console.log('err',e.message));
await p.goto('file://'+__dirname+'/video.html');await p.waitForFunction('window.ready');
const arg=process.argv[2];
if(arg==='stills'){for(const t of [16]){await p.evaluate(t=>setT(t),t);await p.screenshot({path:__dirname+`/still-${t}.png`})}}
else{fs.mkdirSync(__dirname+'/frames',{recursive:true});for(let f=0;f<660;f++){await p.evaluate(t=>setT(t),f/30);await p.screenshot({path:__dirname+`/frames/f${String(f).padStart(4,'0')}.png`})}}
await b.close()})()
