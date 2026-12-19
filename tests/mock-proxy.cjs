const http=require('node:http');
const net=require('node:net');
let httpRequests=0,connectRequests=0,authFailures=0;
const expected='Basic '+Buffer.from('test-user:test-password').toString('base64');
function authorized(req){const ok=req.headers['proxy-authorization']===expected;if(!ok)authFailures++;return ok;}
const server=http.createServer((req,res)=>{
 if(req.url==='/health')return res.end('ok');
 if(req.url==='/metrics'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({httpRequests,connectRequests,authFailures}));}
 if(!authorized(req)){res.writeHead(407);return res.end();}httpRequests++;
 const target=new URL(req.url);const headers={...req.headers};delete headers['proxy-authorization'];
 const upstream=http.request(target,{method:req.method,headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
});
server.on('connect',(req,client,head)=>{
 if(!authorized(req)){client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');return;}connectRequests++;
 const target=new URL('http://'+req.url);const upstream=net.connect(+target.port,target.hostname,()=>{client.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);client.pipe(upstream);upstream.pipe(client);});
 upstream.on('error',()=>client.destroy());client.on('error',()=>upstream.destroy());client.on('close',()=>upstream.destroy());upstream.on('close',()=>client.destroy());
});server.listen(8888,'0.0.0.0');
