const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});
await p.goto('file://'+__dirname+'/video2.html');await p.waitForFunction('window.ready');
for(let f=540;f<600;f++){await p.evaluate(t=>setT(t),f/30);await p.screenshot({path:__dirname+`/frames2/f${String(f).padStart(4,'0')}.png`})}
await b.close()})()
