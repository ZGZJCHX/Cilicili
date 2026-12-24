// node scripts/hush.mjs 端口 端口 …  给正在跑的测试窗口静音并移到屏幕外
const ports=process.argv.slice(2)
await Promise.all(ports.map(async p=>{try{const l=await (await fetch(`http://127.0.0.1:${p}/json/list`,{signal:AbortSignal.timeout(1500)})).json()
for(const t of l.filter(x=>x.type==='page')){const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});const send=(id,method,params={})=>ws.send(JSON.stringify({id,method,params}))
const x=`(()=>{if(window.__q)return;window.__q=1;const m=()=>document.querySelectorAll('video,audio').forEach(v=>{if(!v.muted)v.muted=true});m();setInterval(m,300)})()`
send(1,'Runtime.evaluate',{expression:x});send(2,'Browser.getWindowForTarget')
await new Promise(r=>{ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.id===2){if(d.result)send(3,'Browser.setWindowBounds',{windowId:d.result.windowId,bounds:{left:-12000,top:0,windowState:'normal'}});else r()}if(d.id===3)r()};setTimeout(r,1500)});console.log('已静音',p);ws.close()}}catch{}}))
