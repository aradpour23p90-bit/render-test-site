const express=require('express');
const http=require('http');
const {Server}=require('socket.io');
const crypto=require('crypto');
const app=express();const server=http.createServer(app);const io=new Server(server);
app.use(express.static('.'));app.get('/healthz',(req,res)=>res.send('ok'));
const rooms=new Map();
const wins=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function state(room, socketId){return {roomId:room.id,board:room.board,turn:room.turn,winner:room.winner,winningLine:room.winningLine,players:room.players,you:room.ids.X===socketId?'X':room.ids.O===socketId?'O':null};}
function publish(room){for(const id of Object.values(room.ids).filter(Boolean)){io.to(id).emit('roomState',state(room,id));}}
function fresh(){return {board:Array(9).fill(null),turn:'X',winner:null,winningLine:null};}
io.on('connection',socket=>{
 socket.on('createRoom',(data,cb)=>{let id;do{id=crypto.randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(id));const room={id,ids:{X:socket.id,O:null},players:{X:String(data.name||'بازیکن').slice(0,18),O:null},...fresh()};rooms.set(id,room);socket.join(id);if(cb)cb({roomId:id});publish(room);});
 socket.on('joinRoom',({roomId,name})=>{const room=rooms.get(String(roomId||'').toUpperCase());if(!room)return socket.emit('errorMessage','این اتاق پیدا نشد؛ لینک یا کد را بررسی کن.');if(room.ids.X===socket.id||room.ids.O===socket.id){socket.join(room.id);publish(room);return;}if(room.ids.O&&io.sockets.sockets.has(room.ids.O))return socket.emit('errorMessage','این اتاق دو بازیکن دارد.');room.ids.O=socket.id;room.players.O=String(name||'بازیکن').slice(0,18);socket.join(room.id);publish(room);});
 socket.on('makeMove',({roomId,index})=>{const room=rooms.get(String(roomId||'').toUpperCase());if(!room||!Number.isInteger(index)||index<0||index>8)return;const mark=room.ids.X===socket.id?'X':room.ids.O===socket.id?'O':null;if(!mark||mark!==room.turn||room.winner||room.board[index]||!room.ids.O)return;room.board[index]=mark;const line=wins.find(line=>line.every(i=>room.board[i]===mark));if(line){room.winner=mark;room.winningLine=line;}else if(room.board.every(Boolean)){room.winner='draw';}else room.turn=mark==='X'?'O':'X';publish(room);});
 socket.on('restartGame',({roomId})=>{const room=rooms.get(String(roomId||'').toUpperCase());if(!room||!Object.values(room.ids).includes(socket.id)||!room.ids.O)return;Object.assign(room,fresh());publish(room);});
 socket.on('leaveRoom',({roomId})=>{const room=rooms.get(String(roomId||'').toUpperCase());if(!room)return;if(room.ids.X===socket.id)room.ids.X=null;if(room.ids.O===socket.id)room.ids.O=null;socket.leave(room.id);for(const id of Object.values(room.ids).filter(Boolean))io.to(id).emit('roomClosed');if(!room.ids.X&&!room.ids.O)rooms.delete(room.id);});
 socket.on('disconnect',()=>{for(const [id,room] of rooms){if(room.ids.X===socket.id)room.ids.X=null;if(room.ids.O===socket.id)room.ids.O=null;for(const peer of Object.values(room.ids).filter(Boolean))io.to(peer).emit('roomClosed');if(!room.ids.X&&!room.ids.O)rooms.delete(id);}});
});
const port=process.env.PORT||3000;server.listen(port,'0.0.0.0',()=>console.log('Tic tac toe server listening on '+port));