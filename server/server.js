'use strict';
const http = require('http');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8080);
const MAX_ROOMS = 5000;
const rooms = new Map();
const codeChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => { let s=''; for(let i=0;i<5;i++) s+=codeChars[crypto.randomInt(codeChars.length)]; return s; };
const send = (ws, obj) => { if(ws.readyState===1) ws.send(JSON.stringify(obj)); };
const members = room => [...room.clients.values()].map(c=>({slot:c.slot,name:c.name,ready:!!c.ready}));
function broadcast(room,obj,except=null){for(const c of room.clients.values())if(c.ws!==except)send(c.ws,obj);}
function roomUpdate(room){broadcast(room,{type:'room',room:room.code,members:members(room),host:room.host});}
function allocate(room,ws,name){
 if(room.clients.size>=4)return null;
 let slot=0;while([...room.clients.values()].some(c=>c.slot===slot))slot++;
 const c={ws,slot,name:String(name||'Pilot').slice(0,20),ready:false,joined:Date.now()};
 room.clients.set(ws,c);ws.room=room.code;ws.slot=slot;return c;
}
function remove(ws){
 const room=rooms.get(ws.room);if(!room)return;
 const c=room.clients.get(ws);if(!c)return;
 room.clients.delete(ws);
 if(!room.clients.size){rooms.delete(room.code);return;}
 if(room.host===c.slot){
  const next=[...room.clients.values()].sort((a,b)=>a.slot-b.slot)[0];
  room.host=next.slot;
  // Most recent authoritative snapshot is retained in room.state and is the migration checkpoint.
  send(next.ws,{type:'host',slot:next.slot,state:room.state||null});
  broadcast(room,{type:'host',slot:next.slot},next.ws);
 }
 roomUpdate(room);
}
const server=http.createServer((req,res)=>{
 if(req.url==='/health'){res.writeHead(200,{'content-type':'application/json','access-control-allow-origin':'*'});return res.end(JSON.stringify({ok:true,rooms:rooms.size}));}
 res.writeHead(200,{'content-type':'text/plain'});res.end('Orbit Patrol room relay is running.\\n');
});
const wss=new WebSocketServer({server,maxPayload:128*1024,perMessageDeflate:false});
wss.on('connection',ws=>{
 ws.on('message',raw=>{
  let m;try{m=JSON.parse(raw.toString())}catch(_){return send(ws,{type:'error',message:'Invalid JSON'})}
  if(m.type==='create'){
   if(rooms.size>=MAX_ROOMS)return send(ws,{type:'error',message:'Room capacity reached'});
   let code;do{code=makeCode()}while(rooms.has(code));
   const room={code,clients:new Map(),host:0,state:null,created:Date.now()};
   rooms.set(code,room);const c=allocate(room,ws,m.name);room.host=c.slot;
   send(ws,{type:'created',room:code,slot:c.slot,host:true,members:members(room)});roomUpdate(room);return;
  }
  if(m.type==='join'||m.type==='rejoin'){
   const code=String(m.code||m.room||'').toUpperCase(),room=rooms.get(code);
   if(!room)return send(ws,{type:'error',message:'Room not found'});
   let c=null;
   if(m.type==='rejoin'&&Number.isInteger(m.slot)&&m.slot>=0&&m.slot<4&&!([...room.clients.values()].some(x=>x.slot===m.slot))){
    c={ws,slot:m.slot,name:String(m.name||'Pilot').slice(0,20),ready:!!m.ready,joined:Date.now()};
    room.clients.set(ws,c);ws.room=room.code;ws.slot=c.slot;
   }else c=allocate(room,ws,m.name);
   if(!c)return send(ws,{type:'error',message:'Room is full (4 pilots maximum)'});
   send(ws,{type:'joined',room:code,slot:c.slot,host:c.slot===room.host,members:members(room),state:room.state||null});
   roomUpdate(room);return;
  }
  const room=rooms.get(ws.room),client=room&&room.clients.get(ws);
  if(!room||!client)return;
  if(m.type==='leave'){remove(ws);return ws.close();}
  if(m.type==='ready'){client.ready=!!m.ready;roomUpdate(room);broadcast(room,{type:'ready',members:members(room)});return;}
  if(m.type==='ping'){send(ws,{type:'pong',at:m.at});return;}
  if(m.type==='input'){
   if(client.slot!==m.slot||client.slot===room.host)return;
   const q=m.input||{};
   const safe={dx:clamp(q.dx,-1,1),dy:clamp(q.dy,-1,1),mx:clamp(q.mx,-30,30),my:clamp(q.my,-30,30),fire:!!q.fire,seq:Number(q.seq)||0};
   const host=[...room.clients.values()].find(c=>c.slot===room.host);if(host)send(host.ws,{type:'input',slot:client.slot,input:safe});return;
  }
  if(m.type==='state'){
   if(client.slot!==room.host)return;
   room.state=m.state;
   broadcast(room,{type:'state',state:m.state},ws);return;
  }
  if(m.type==='event'){
   if(['pauseRequest','resumeRequest','reviveResponse','missileRequest','cycleWeapon'].includes(m.event)){
    if(client.slot!==m.slot)return;
    const host=[...room.clients.values()].find(c=>c.slot===room.host);if(host)send(host.ws,{...m,room:room.code});return;
   }
   if(client.slot===room.host)broadcast(room,m,ws);
  }
  if(m.type==='start'){
   if(client.slot!==room.host)return;
   const count=room.clients.size;
   broadcast(room,{type:'start',count,setting:Number(m.setting)||0,host:room.host});
  }
 });
 ws.on('close',()=>remove(ws));ws.on('error',()=>remove(ws));
});
function clamp(v,a,b){v=Number(v)||0;return Math.max(a,Math.min(b,v));}
server.listen(PORT,()=>console.log(`Orbit Patrol relay listening on ${PORT}`));
