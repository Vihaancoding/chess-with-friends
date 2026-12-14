const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});
p.on('console',m=>console.log('c:',m.text()));p.on('pageerror',e=>console.log('err',e.message));
await p.goto('file://'+__dirname+'/video2.html');await p.waitForFunction('window.ready');
const ts=process.argv.slice(2).map(Number);
if(ts.length){for(const t of ts){await p.evaluate(t=>setT(t),t);await p.screenshot({path:__dirname+`/s2-${t}.png`})}}
else{fs.rmSync(__dirname+'/frames2',{recursive:true,force:true});fs.mkdirSync(__dirname+'/frames2');for(let f=0;f<600;f++){await p.evaluate(t=>setT(t),f/30);await p.screenshot({path:__dirname+`/frames2/f${String(f).padStart(4,'0')}.png`})}}
await b.close()})()
