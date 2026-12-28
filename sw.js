const version='listok-shell-3'
const root=new URL('./',self.location.href).href
const files=['','index.html','model.js','passkey.js','vault.js','media-bank.js','store.js','photos.js','photos.css','filetypes.js','voice.js','voice.css','attachments.js','attachments.css','space.js','space.css','protection.js','protection.css','icons.js','app.js','style.css','app.webmanifest','lake.webp','icon-192.png','icon-180.png','icon-512.png']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const store=await caches.open(version)
 await store.addAll(files.map(name=>new Request(root+name,{cache:'reload'})))
 // A stale CDN response must not replace a complete offline installation with a mixed build.
 for(const path of ['', 'index.html']){
  const page=await store.match(root+path)
  if(!page||!(await page.text()).includes('name="listok-build" content="3"'))throw Error('Incomplete release')
 }
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('listok-shell-')&&key!==version)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(e.request.method!=='GET'||u.origin!==location.origin)return
 const name=u.origin+u.pathname
 if(!files.some(f=>root+f===name))return
 e.respondWith(caches.open(version).then(async s=>await s.match(name)||fetch(e.request)))
})
