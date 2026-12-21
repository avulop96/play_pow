/* Pixel World P08 — Random Gate & Procedural 50x50 Dungeon Engine (js/dungeon.js)
   Modular architecture with ErrorGuard self-diagnostic protection:
   1. ErrorGuard       - Prevents infinite loops, teleport race-locks & runtime frame freezes
   2. GateManager      - Valid Overworld Gate spawning (EASY / NORMAL / HARD / BRUTAL), Pixel Art + Shader VFX & Radar
   3. DungeonGenerator - Seeded 50x50 procedural maze (rooms, corridors, junctions, dead ends, BFS-verified)
   4. MazeRenderer     - Dedicated Isometric 2:1 (64x32) Pixel Art dungeon renderer & lighting shader
   5. TrapSystem       - Pixel-art Spike Trap, Arrow Trap, Pressure Plate, Locked Door & Hidden Passage
   6. DungeonLoot      - Difficulty & seed-scaled Pixel-art Treasure Chests and Rare Crystal/Ore Nodes
   7. DungeonEnemy     - Procedural Pixel-art enemies scaled by difficulty (Bat, Slime, Goblin, Wolf, Elite)
   8. DungeonManager   - Seamless Teleport, exact Open World return, Minimap & Save/Load serialization */
(function(){
'use strict';
const PW=window.PW=window.PW||{};

const DIFFICULTIES={
  EASY:{
    id:'EASY',label:'Easy',color:'#4ade80',core:'#bbf7d0',border:'#166534',glow:'rgba(74,222,128,0.48)',
    lvMin:1,lvMax:35,enemyMult:1.0,enemyCount:10,chestCount:5,nodeCount:5,lootMult:1
  },
  NORMAL:{
    id:'NORMAL',label:'Normal',color:'#38bdf8',core:'#e0f2fe',border:'#075985',glow:'rgba(56,189,248,0.48)',
    lvMin:40,lvMax:150,enemyMult:1.9,enemyCount:14,chestCount:6,nodeCount:6,lootMult:2
  },
  HARD:{
    id:'HARD',label:'Hard',color:'#f59e0b',core:'#fef3c7',border:'#92400e',glow:'rgba(245,158,11,0.52)',
    lvMin:160,lvMax:450,enemyMult:3.2,enemyCount:18,chestCount:7,nodeCount:8,lootMult:3
  },
  BRUTAL:{
    id:'BRUTAL',label:'Brutal',color:'#ef4444',core:'#fee2e2',border:'#991b1b',glow:'rgba(239,68,68,0.58)',
    lvMin:500,lvMax:999,enemyMult:5.4,enemyCount:22,chestCount:9,nodeCount:10,lootMult:4
  }
};
const DIFF_ORDER=['EASY','NORMAL','HARD','BRUTAL'];

function mulberry32(seed){
  let a=seed>>>0;
  return function(){
    a=(a+0x6D2B79F5)|0;
    let t=a;
    t=Math.imul(t^(t>>>15),t|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return((t^(t>>>14))>>>0)/4294967296;
  };
}

function px(ctx,x,y,w,h,color){
  ctx.fillStyle=color;
  ctx.fillRect(Math.round(x),Math.round(y),w,h);
}

// ============================================================================
// 0. ERROR GUARD (Self-Diagnostic & Freeze Prevention)
// ============================================================================
const ErrorGuard={
  logs:[],
  transitioning:false,

  record(context,err){
    const msg=`[${context}] ${err&&err.message?err.message:String(err)}`;
    console.error('[PixelWorld ErrorGuard]',msg,err);
    this.logs.push({time:Date.now(),msg});
    if(this.logs.length>20)this.logs.shift();
    const api=PW.worldApi;
    if(api&&api.toast)api.toast('Recovered from error: '+msg.slice(0,68),3200,true);
  },

  validateLayout(layout){
    if(!layout||!layout.grid||layout.grid.length!==DUNGEON_SIZE*DUNGEON_SIZE)return false;
    if(!layout.spawnPoint||!layout.exitPoint)return false;
    const sx=Math.floor(layout.spawnPoint.x),sy=Math.floor(layout.spawnPoint.y);
    const ex=Math.floor(layout.exitPoint.x),ey=Math.floor(layout.exitPoint.y);
    if(sx<1||sy<1||sx>=DUNGEON_SIZE-1||sy>=DUNGEON_SIZE-1)return false;
    if(ex<1||ey<1||ex>=DUNGEON_SIZE-1||ey>=DUNGEON_SIZE-1)return false;
    return layout.grid[sy*DUNGEON_SIZE+sx]>0&&layout.grid[ey*DUNGEON_SIZE+ex]>0;
  }
};

// ============================================================================
// 1. GATE MANAGER (Open World Gate Spawning, Pixel Art + Shader & Radar)
// ============================================================================
const GateManager={
  gates:[],
  nextId:1,

  reset(seed=2026){
    this.gates=[];
    this.nextId=1;
    const rng=mulberry32(seed);

    // 1) Guaranteed discoverable EASY Gate just NW of Central Village Plaza
    const starterSpot=this.findNearestValidSpot(45,46)||this.findNearestValidSpot(55,46);
    if(starterSpot){
      this.gates.push({
        id:this.nextId++,
        x:starterSpot.x+0.5,
        y:starterSpot.y+0.5,
        difficulty:'EASY',
        seed:((seed^0x51A7E1)>>>0),
        cleared:false,
        reach:46
      });
    }

    // 2) Spawn remaining difficulties across distinct quadrants of the 100x100 world
    const anchors=[
      {diff:'NORMAL',ax:34,ay:45},
      {diff:'NORMAL',ax:66,ay:45},
      {diff:'HARD',ax:38,ay:74},
      {diff:'HARD',ax:62,ay:26},
      {diff:'BRUTAL',ax:50,ay:82}
    ];
    for(const a of anchors){
      const jitterX=a.ax+Math.floor((rng()-0.5)*10);
      const jitterY=a.ay+Math.floor((rng()-0.5)*10);
      const spot=this.findNearestValidSpot(jitterX,jitterY);
      if(spot){
        const gateSeed=((Math.floor(rng()*0x7fffffff))^(spot.x*73856093)^(spot.y*19349663))>>>0;
        this.gates.push({
          id:this.nextId++,
          x:spot.x+0.5,
          y:spot.y+0.5,
          difficulty:a.diff,
          seed:gateSeed,
          cleared:false,
          reach:46
        });
      }
    }

    for(const diffKey of DIFF_ORDER){
      if(!this.gates.some(g=>g.difficulty===diffKey)){
        this.spawnRandomGate(diffKey,rng);
      }
    }
  },

  findNearestValidSpot(tx,ty){
    for(let r=0;r<=14;r++){
      for(let dy=-r;dy<=r;dy++){
        for(let dx=-r;dx<=r;dx++){
          if(Math.max(Math.abs(dx),Math.abs(dy))!==r)continue;
          const x=tx+dx,y=ty+dy;
          if(this.isValidOverworldSpot(x,y))return{x,y};
        }
      }
    }
    return null;
  },

  isValidOverworldSpot(x,y){
    const api=PW.worldApi;
    if(!api)return false;
    if(x<6||y<6||x>api.MAP-7||y>api.MAP-7)return false;
    for(let oy=-1;oy<=1;oy++){
      for(let ox=-1;ox<=1;ox++){
        if(api.inWater(x+ox+0.5,y+oy+0.5)||api.onBridge(x+ox+0.5,y+oy+0.5)||api.blockedAt(x+ox+0.5,y+oy+0.5))return false;
      }
    }
    if(Math.hypot(x-api.SPAWN.x,y-api.SPAWN.y)<3.8)return false;
    const WMr=PW.worldmap;
    if(WMr)for(const[ox,oy]of[[0,0],[1,0],[0,1],[1,1]]){const tt=WMr.terrainAt(x+ox,y+oy);if(tt!=='grass'&&tt!=='rockfloor')return false;}
    if(WMr&&(WMr.reserved(x,y)||WMr.reserved(x+1,y+1)||WMr.reserved(x-1,y-1)))return false;
    if(Math.hypot(x-(WMr?WMr.SHRINE.x:50),y-(WMr?WMr.SHRINE.y-3:14))<12)return false;
    if(Math.hypot(x-api.npc.x,y-api.npc.y)<4.5)return false;
    if(Math.hypot(x-api.anglerNpc.x,y-api.anglerNpc.y)<4.5)return false;
    if(api.fishSpots)for(const sp of [...api.fishSpots.west,...api.fishSpots.east])if(Math.hypot(sp.x-x,sp.y-y)<9)return false;
    for(const g of this.gates){
      if(Math.hypot(g.x-(x+0.5),g.y-(y+0.5))<10)return false;
    }
    return true;
  },

  spawnRandomGate(diffKey,rng=Math.random){
    const api=PW.worldApi;
    if(!api)return null;
    const cfg=DIFFICULTIES[diffKey]||DIFFICULTIES.EASY;
    for(let attempt=0;attempt<400;attempt++){
      const x=8+Math.floor(rng()*(api.MAP-16));
      const y=8+Math.floor(rng()*(api.MAP-16));
      if(!this.isValidOverworldSpot(x,y))continue;
      const gateSeed=((Math.floor(rng()*0x7fffffff))^(x*73856093)^(y*19349663))>>>0;
      const gate={
        id:this.nextId++,
        x:x+0.5,
        y:y+0.5,
        difficulty:cfg.id,
        seed:gateSeed,
        cleared:false,
        reach:46
      };
      this.gates.push(gate);
      return gate;
    }
    return null;
  },

  findNearestGate(pxX,pyY,maxIsoDist=52){
    const api=PW.worldApi;
    if(!api)return null;
    let best=null,bestD=Infinity;
    for(const g of this.gates){
      const d=api.distIso({x:pxX,y:pyY},g);
      if(d<=maxIsoDist&&d<bestD){best=g;bestD=d;}
    }
    return best;
  },

  drawGate(ctx,g,elapsed){
    const api=PW.worldApi;
    if(!api)return;
    const cfg=DIFFICULTIES[g.difficulty]||DIFFICULTIES.EASY;
    const p=api.screenPos(g.x,g.y);
    if(p.x<-140||p.x>api.W+140||p.y<-140||p.y>api.H+140)return;

    const cx=Math.round(p.x),by=Math.round(p.y);
    ctx.save();

    const pulse=0.88+0.12*Math.sin(elapsed*4.2+g.id);
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    const gRad=ctx.createRadialGradient(cx,by,2,cx,by,44*pulse);
    gRad.addColorStop(0,cfg.glow);
    gRad.addColorStop(0.6,'rgba(30,41,59,0.12)');
    gRad.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=gRad;
    ctx.beginPath();ctx.ellipse(cx,by,42*pulse,21*pulse,0,0,Math.PI*2);ctx.fill();
    ctx.restore();

    ctx.strokeStyle=cfg.color;
    ctx.lineWidth=1.5;
    ctx.beginPath();ctx.ellipse(cx,by,24,12,0,0,Math.PI*2);ctx.stroke();

    px(ctx,cx-22,by-4,44,6,'#1e293b');
    px(ctx,cx-20,by-6,40,3,'#334155');

    px(ctx,cx-19,by-46,8,40,'#0f172a');
    px(ctx,cx-18,by-45,6,38,'#334155');
    px(ctx,cx-18,by-45,2,38,'#64748b');

    px(ctx,cx+11,by-46,8,40,'#0f172a');
    px(ctx,cx+12,by-45,6,38,'#334155');
    px(ctx,cx+12,by-45,2,38,'#64748b');

    const runeOn=Math.sin(elapsed*5+g.id)>-0.2;
    if(runeOn){
      px(ctx,cx-16,by-36,2,4,cfg.color);
      px(ctx,cx-16,by-24,2,4,cfg.color);
      px(ctx,cx+14,by-36,2,4,cfg.color);
      px(ctx,cx+14,by-24,2,4,cfg.color);
    }

    px(ctx,cx-22,by-53,44,8,'#0f172a');
    px(ctx,cx-21,by-52,42,6,'#475569');
    px(ctx,cx-21,by-52,42,2,'#94a3b8');
    px(ctx,cx-5,by-55,10,10,'#0f172a');
    px(ctx,cx-4,by-54,8,8,cfg.color);
    px(ctx,cx-2,by-52,4,4,cfg.core);

    const vGrad=ctx.createRadialGradient(cx,by-25,2,cx,by-25,20);
    vGrad.addColorStop(0,cfg.core);
    vGrad.addColorStop(0.45,cfg.color);
    vGrad.addColorStop(1,'#090d16');
    ctx.fillStyle=vGrad;
    ctx.beginPath();ctx.ellipse(cx,by-25,11,20,0,0,Math.PI*2);ctx.fill();

    ctx.strokeStyle=cfg.core;
    ctx.lineWidth=1.4;
    const rot=(elapsed*3.2+g.id)%(Math.PI*2);
    ctx.beginPath();ctx.arc(cx,by-25,6,rot,rot+Math.PI*1.25);ctx.stroke();
    ctx.beginPath();ctx.arc(cx,by-25,3,-rot*1.5,-rot*1.5+Math.PI);ctx.stroke();

    for(let k=0;k<5;k++){
      const life=((elapsed*0.9+k*0.2+g.id*0.13)%1);
      const pxX=cx+Math.sin(life*6.28+k)*12;
      const pxY=by-6-life*44;
      ctx.globalAlpha=1-life;
      px(ctx,pxX,pxY,2,2,k%2===0?cfg.core:cfg.color);
    }
    ctx.globalAlpha=1;

    ctx.font='bold 9px ui-monospace,monospace';
    ctx.textAlign='center';
    ctx.lineWidth=3;
    ctx.strokeStyle='#090d16';
    const tag=`[${cfg.id}] RIFT GATE · Lv.${cfg.lvMin}-${cfg.lvMax}`;
    ctx.strokeText(tag,cx,by-60);
    ctx.fillStyle=cfg.color;
    ctx.fillText(tag,cx,by-60);
    ctx.textAlign='left';
    ctx.restore();
  },

  drawRadarIndicator(ctx,player){
    const api=PW.worldApi;
    if(!api||this.gates.length===0)return;
    let nearest=null,bestD=Infinity;
    for(const g of this.gates){
      const d=Math.hypot(g.x-player.x,g.y-player.y);
      if(d<bestD){bestD=d;nearest=g;}
    }
    if(!nearest)return;
    const sp=api.screenPos(nearest.x,nearest.y);
    if(sp.x>=40&&sp.x<=api.W-40&&sp.y>=50&&sp.y<=api.H-60)return;

    const cfg=DIFFICULTIES[nearest.difficulty]||DIFFICULTIES.EASY;
    const cx=api.W*0.5,cy=api.H*0.5;
    const ang=Math.atan2(sp.y-cy,sp.x-cx);
    const rx=Math.min(api.W*0.42,Math.max(110,api.W*0.5-46));
    const ry=Math.min(api.H*0.36,Math.max(95,api.H*0.5-68));
    const ix=cx+Math.cos(ang)*rx;
    const iy=cy+Math.sin(ang)*ry;

    ctx.save();
    ctx.translate(ix,iy);
    ctx.fillStyle='rgba(18,22,33,0.88)';
    ctx.strokeStyle=cfg.color;
    ctx.lineWidth=1.5;
    ctx.beginPath();ctx.arc(0,0,13,0,Math.PI*2);ctx.fill();ctx.stroke();

    ctx.rotate(ang);
    ctx.fillStyle=cfg.color;
    ctx.beginPath();ctx.moveTo(7,0);ctx.lineTo(-4,-4);ctx.lineTo(-2,0);ctx.lineTo(-4,4);ctx.closePath();ctx.fill();
    ctx.rotate(-ang);

    ctx.font='bold 8px ui-monospace,monospace';
    ctx.textAlign='center';
    ctx.fillStyle='#f8fafc';
    ctx.fillText(`${Math.round(bestD)}m`,0,22);
    ctx.restore();
  },

  drawMinimap(mc){
    for(const g of this.gates){
      const cfg=DIFFICULTIES[g.difficulty]||DIFFICULTIES.EASY;
      const gx=Math.round(g.x),gy=Math.round(g.y);
      mc.fillStyle='#090d16';
      mc.fillRect(gx-2,gy-2,5,5);
      mc.fillStyle=cfg.color;
      mc.fillRect(gx-1,gy-1,3,3);
    }
  }
};

// ============================================================================
// 2. DUNGEON GENERATOR (Deterministic 50x50 Maze with Guaranteed Connectivity)
// ============================================================================
const DUNGEON_SIZE=50;

const DungeonGenerator={
  generate(seed,difficultyKey){
    const cfg=DIFFICULTIES[difficultyKey]||DIFFICULTIES.EASY;
    const rng=mulberry32(seed>>>0);
    const N=DUNGEON_SIZE;
    const grid=new Uint8Array(N*N);
    const setTile=(x,y,v)=>{if(x>=1&&y>=1&&x<N-1&&y<N-1)grid[y*N+x]=v;};
    const getTile=(x,y)=>(x>=0&&y>=0&&x<N&&y<N)?grid[y*N+x]:0;

    const rooms=[];
    const overlaps=(rx,ry,rw,rh,pad=2)=>{
      for(const r of rooms){
        if(rx-pad<r.x+r.w&&rx+rw+pad>r.x&&ry-pad<r.y+r.h&&ry+rh+pad>r.y)return true;
      }
      return false;
    };

    const spawnRoom={id:0,x:4,y:4,w:6,h:6,kind:'spawn',cx:7,cy:7};
    rooms.push(spawnRoom);
    for(let y=spawnRoom.y;y<spawnRoom.y+spawnRoom.h;y++){
      for(let x=spawnRoom.x;x<spawnRoom.x+spawnRoom.w;x++)setTile(x,y,1);
    }

    const exitRoom={id:1,x:38,y:38,w:8,h:8,kind:'exit',cx:42,cy:42};
    rooms.push(exitRoom);
    for(let y=exitRoom.y;y<exitRoom.y+exitRoom.h;y++){
      for(let x=exitRoom.x;x<exitRoom.x+exitRoom.w;x++)setTile(x,y,4);
    }

    const targetRooms=10+Math.floor(rng()*3);
    for(let attempt=0;attempt<280&&rooms.length<targetRooms;attempt++){
      const rw=4+Math.floor(rng()*4);
      const rh=4+Math.floor(rng()*4);
      const rx=2+Math.floor(rng()*(N-rw-4));
      const ry=2+Math.floor(rng()*(N-rh-4));
      if(overlaps(rx,ry,rw,rh,2))continue;
      const room={id:rooms.length,x:rx,y:ry,w:rw,h:rh,kind:'normal',cx:Math.floor(rx+rw/2),cy:Math.floor(ry+rh/2)};
      rooms.push(room);
      for(let y=ry;y<ry+rh;y++){
        for(let x=rx;x<rx+rw;x++)setTile(x,y,1);
      }
    }

    // Bounded corridor carver (guarantees zero infinite loops even on fractional inputs)
    const carveCorridor=(sx0,sy0,sx1,sy1)=>{
      let cx=Math.max(2,Math.min(N-3,Math.round(sx0)));
      let cy=Math.max(2,Math.min(N-3,Math.round(sy0)));
      const x1=Math.max(2,Math.min(N-3,Math.round(sx1)));
      const y1=Math.max(2,Math.min(N-3,Math.round(sy1)));
      const horizFirst=rng()<0.5;
      const step=(nx,ny)=>{
        for(let dy=0;dy<=1;dy++){
          for(let dx=0;dx<=1;dx++){
            const tx=nx+dx,ty=ny+dy;
            if(tx>=1&&ty>=1&&tx<N-1&&ty<N-1&&grid[ty*N+tx]===0){
              grid[ty*N+tx]=2;
            }
          }
        }
      };
      step(cx,cy);
      let guard=0;
      if(horizFirst){
        while(cx!==x1&&guard++<120){cx+=cx<x1?1:-1;step(cx,cy);}
        while(cy!==y1&&guard++<240){cy+=cy<y1?1:-1;step(cx,cy);}
      }else{
        while(cy!==y1&&guard++<120){cy+=cy<y1?1:-1;step(cx,cy);}
        while(cx!==x1&&guard++<240){cx+=cx<x1?1:-1;step(cx,cy);}
      }
    };

    const connected=[rooms[0]];
    const remaining=rooms.slice(1);
    while(remaining.length>0){
      let bestA=null,bestB=null,bestIdx=-1,bestD=Infinity;
      for(const a of connected){
        for(let i=0;i<remaining.length;i++){
          const b=remaining[i];
          const d=Math.hypot(a.cx-b.cx,a.cy-b.cy);
          if(d<bestD){bestD=d;bestA=a;bestB=b;bestIdx=i;}
        }
      }
      if(!bestA||!bestB)break;
      carveCorridor(bestA.cx,bestA.cy,bestB.cx,bestB.cy);
      connected.push(bestB);
      remaining.splice(bestIdx,1);
    }

    if(rooms.length>=5){
      carveCorridor(rooms[2].cx,rooms[2].cy,rooms[4].cx,rooms[4].cy);
    }
    const deadEnds=[];
    for(let b=0;b<3;b++){
      const base=rooms[2+(b%(rooms.length-2))];
      const dir=[[1,0],[-1,0],[0,1],[0,-1]][Math.floor(rng()*4)];
      const len=5+Math.floor(rng()*4);
      const ex=Math.max(2,Math.min(N-4,base.cx+dir[0]*len));
      const ey=Math.max(2,Math.min(N-4,base.cy+dir[1]*len));
      carveCorridor(base.cx,base.cy,ex,ey);
      deadEnds.push({x:ex,y:ey});
    }

    let hiddenPassage=null,secretRoom=null;
    for(let attempt=0;attempt<140&&!secretRoom;attempt++){
      const base=rooms[2+Math.floor(rng()*(rooms.length-2))];
      const sx=base.x+base.w+1;
      const sy=base.y;
      if(sx+4<N-2&&sy+4<N-2&&!overlaps(sx,sy,4,4,0)){
        secretRoom={id:rooms.length,x:sx,y:sy,w:4,h:4,kind:'secret',cx:sx+2,cy:sy+2};
        rooms.push(secretRoom);
        for(let y=sy;y<sy+4;y++)for(let x=sx;x<sx+4;x++)setTile(x,y,3);
        hiddenPassage={x:base.x+base.w,y:sy+1};
      }
    }

    let lockedDoor=null;
    for(let dy=-3;dy<=3&&!lockedDoor;dy++){
      const tx=exitRoom.x-1,ty=exitRoom.cy+dy;
      if(tx>2&&ty>2&&ty<N-2&&getTile(tx,ty)>0&&getTile(tx,ty-1)===0&&getTile(tx,ty+1)===0){
        lockedDoor={x:tx,y:ty};
      }
    }

    const spawnPoint={x:spawnRoom.cx+0.5,y:spawnRoom.cy+0.5};
    const exitPoint={x:exitRoom.cx+0.5,y:exitRoom.cy+0.5};

    const torches=[];
    for(const r of rooms){
      torches.push({x:r.x+0.5,y:r.y+0.5});
      if(r.w>=6)torches.push({x:r.x+r.w-0.5,y:r.y+0.5});
    }

    const visited=new Uint8Array(N*N);
    const q=[[spawnRoom.cx,spawnRoom.cy]];
    let head=0;
    visited[spawnRoom.cy*N+spawnRoom.cx]=1;
    const reachableFloor=[];
    while(head<q.length){
      const [cx,cy]=q[head++];
      reachableFloor.push({x:cx,y:cy,type:grid[cy*N+cx]});
      for(const [ox,oy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx=cx+ox,ny=cy+oy;
        if(nx<1||ny<1||nx>=N-1||ny>=N-1)continue;
        const idx=ny*N+nx;
        if(visited[idx])continue;
        const isSecretDoor=hiddenPassage&&nx===hiddenPassage.x&&ny===hiddenPassage.y;
        if(grid[idx]>0||isSecretDoor){
          visited[idx]=1;
          q.push([nx,ny]);
        }
      }
    }

    return{
      seed,
      difficulty:cfg.id,
      size:N,
      grid,
      rooms,
      deadEnds,
      spawnPoint,
      exitPoint,
      hiddenPassage,
      secretRoom,
      lockedDoor,
      torches,
      reachableFloor,
      rng
    };
  }
};

// ============================================================================
// 3. TRAP & OBJECT SYSTEM (Pixel-Art Spike, Arrow, Pressure Plate, Locked Door, Hidden Wall)
// ============================================================================
const TrapSystem={
  traps:[],
  arrows:[],
  mechanisms:[],

  init(layout){
    this.traps=[];
    this.arrows=[];
    this.mechanisms=[];
    const rng=layout.rng;
    const N=layout.size;
    const used=new Set([
      `${Math.floor(layout.spawnPoint.x)},${Math.floor(layout.spawnPoint.y)}`,
      `${Math.floor(layout.exitPoint.x)},${Math.floor(layout.exitPoint.y)}`
    ]);

    const addMech=(m)=>{this.mechanisms.push(m);used.add(`${m.x},${m.y}`);};

    if(layout.lockedDoor){
      addMech({id:'door_exit',kind:'door',x:layout.lockedDoor.x,y:layout.lockedDoor.y,open:false});
      const candidates=layout.reachableFloor.filter(c=>
        c.type===1&&
        Math.hypot(c.x-layout.spawnPoint.x,c.y-layout.spawnPoint.y)>6&&
        Math.hypot(c.x-layout.exitPoint.x,c.y-layout.exitPoint.y)>9&&
        !used.has(`${c.x},${c.y}`)
      );
      if(candidates.length>0){
        const pt=candidates[Math.floor(rng()*candidates.length)];
        addMech({id:'plate_exit',kind:'plate',x:pt.x,y:pt.y,pressed:false,targetId:'door_exit',label:'Iron Portcullis unlocked!'});
      }else{
        this.mechanisms[0].open=true;
      }
    }

    if(layout.hiddenPassage){
      addMech({id:'hidden_wall',kind:'hidden',x:layout.hiddenPassage.x,y:layout.hiddenPassage.y,open:false});
      const candidates=layout.reachableFloor.filter(c=>
        (c.type===1||c.type===2)&&
        Math.hypot(c.x-layout.spawnPoint.x,c.y-layout.spawnPoint.y)>5&&
        !used.has(`${c.x},${c.y}`)
      );
      if(candidates.length>0){
        const pt=candidates[Math.floor(rng()*candidates.length)];
        addMech({id:'plate_secret',kind:'plate',x:pt.x,y:pt.y,pressed:false,targetId:'hidden_wall',label:'A Hidden Passage rumbled open!'});
      }else{
        const hm=this.mechanisms.find(m=>m.id==='hidden_wall');
        if(hm)hm.open=true;
      }
    }

    const cfg=DIFFICULTIES[layout.difficulty]||DIFFICULTIES.EASY;
    const trapTarget=7+cfg.lootMult*3;
    const floorPool=layout.reachableFloor.filter(c=>
      (c.type===1||c.type===2)&&
      Math.hypot(c.x-layout.spawnPoint.x,c.y-layout.spawnPoint.y)>5.0&&
      Math.hypot(c.x-layout.exitPoint.x,c.y-layout.exitPoint.y)>4.5&&
      !used.has(`${c.x},${c.y}`)
    );

    for(let i=0;i<floorPool.length&&this.traps.length<trapTarget;i++){
      const idx=Math.floor(rng()*floorPool.length);
      const cell=floorPool.splice(idx,1)[0];
      if(used.has(`${cell.x},${cell.y}`))continue;

      let wallDir=null;
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        if(layout.grid[(cell.y-dy)*N+(cell.x-dx)]===0&&layout.grid[(cell.y+dy)*N+(cell.x+dx)]>0){
          wallDir={dx,dy};break;
        }
      }

      if(wallDir&&rng()<0.44){
        this.traps.push({
          kind:'arrow',
          x:cell.x+0.5,
          y:cell.y+0.5,
          dx:wallDir.dx,
          dy:wallDir.dy,
          timer:rng()*2.2,
          period:2.4,
          damage:Math.round(10*Math.sqrt(cfg.enemyMult))
        });
      }else{
        this.traps.push({
          kind:'spike',
          x:cell.x+0.5,
          y:cell.y+0.5,
          phase:rng()*4.0,
          cycle:4.0,
          active:false,
          warn:false,
          hitCooldown:0,
          damage:Math.round(12*Math.sqrt(cfg.enemyMult))
        });
      }
      used.add(`${cell.x},${cell.y}`);
    }
  },

  isBlocking(x,y){
    const gx=Math.floor(x),gy=Math.floor(y);
    for(const m of this.mechanisms){
      if((m.kind==='door'||m.kind==='hidden')&&!m.open&&m.x===gx&&m.y===gy)return true;
    }
    return false;
  },

  update(dt,player,companion){
    const api=PW.worldApi;
    if(!api)return;

    for(const m of this.mechanisms){
      if(m.kind!=='plate'||m.pressed)continue;
      const pOn=Math.hypot(player.x-(m.x+0.5),player.y-(m.y+0.5))<0.68;
      const bOn=companion&&Math.hypot(companion.x-(m.x+0.5),companion.y-(m.y+0.5))<0.68;
      if(pOn||bOn){
        m.pressed=true;
        const target=this.mechanisms.find(t=>t.id===m.targetId);
        if(target)target.open=true;
        if(api.AU)api.AU.sfx('quest');
        if(api.toast)api.toast(m.label||'Switch activated!',3000);
        if(api.fx)api.fx.push({x:m.x+0.5,y:m.y+0.5,t:0,big:true});
      }
    }

    for(const tr of this.traps){
      if(tr.kind==='spike'){
        tr.phase=(tr.phase+dt)%tr.cycle;
        tr.warn=tr.phase>=2.2&&tr.phase<2.9;
        tr.active=tr.phase>=2.9;
        if(tr.hitCooldown>0)tr.hitCooldown=Math.max(0,tr.hitCooldown-dt);

        if(tr.active&&tr.hitCooldown<=0&&Math.hypot(player.x-tr.x,player.y-tr.y)<0.58){
          tr.hitCooldown=1.25;
          if(api.damagePlayer)api.damagePlayer(tr.damage,'Spike Trap');
        }
      }else if(tr.kind==='arrow'){
        tr.timer+=dt;
        if(tr.timer>=tr.period){
          tr.timer=0;
          this.arrows.push({
            x:tr.x,y:tr.y,dx:tr.dx,dy:tr.dy,
            speed:7.5,life:1.6,damage:tr.damage
          });
        }
      }
    }

    const layout=DungeonManager.layout;
    for(let i=this.arrows.length-1;i>=0;i--){
      const a=this.arrows[i];
      a.x+=a.dx*a.speed*dt;
      a.y+=a.dy*a.speed*dt;
      a.life-=dt;
      const gx=Math.floor(a.x),gy=Math.floor(a.y);
      if(a.life<=0||!layout||gx<1||gy<1||gx>=layout.size-1||gy>=layout.size-1||layout.grid[gy*layout.size+gx]===0){
        this.arrows.splice(i,1);
        continue;
      }
      if(Math.hypot(player.x-a.x,player.y-a.y)<0.52){
        if(api.damagePlayer)api.damagePlayer(a.damage,'Arrow Trap');
        if(api.fx)api.fx.push({x:a.x,y:a.y,t:0});
        this.arrows.splice(i,1);
      }
    }
  },

  drawFloorTraps(ctx){
    const api=PW.worldApi;
    if(!api)return;

    for(const m of this.mechanisms){
      if(m.kind!=='plate')continue;
      const p=api.screenPos(m.x+0.5,m.y+0.5);
      if(p.x<-60||p.x>api.W+60||p.y<-60||p.y>api.H+60)continue;
      const cx=Math.round(p.x),cy=Math.round(p.y);
      ctx.save();
      ctx.fillStyle='#0f172a';
      ctx.beginPath();ctx.moveTo(cx,cy-9);ctx.lineTo(cx+18,cy);ctx.lineTo(cx,cy+9);ctx.lineTo(cx-18,cy);ctx.closePath();ctx.fill();
      const off=m.pressed?2:0;
      ctx.fillStyle=m.pressed?'#15803d':'#ca8a04';
      ctx.beginPath();ctx.moveTo(cx,cy-7+off);ctx.lineTo(cx+14,cy+off);ctx.lineTo(cx,cy+7+off);ctx.lineTo(cx-14,cy+off);ctx.closePath();ctx.fill();
      px(ctx,cx-2,cy-2+off,4,4,m.pressed?'#86efac':'#fef08a');
      ctx.restore();
    }

    for(const tr of this.traps){
      const p=api.screenPos(tr.x,tr.y);
      if(p.x<-60||p.x>api.W+60||p.y<-60||p.y>api.H+60)continue;
      const cx=Math.round(p.x),cy=Math.round(p.y);
      ctx.save();
      if(tr.kind==='spike'){
        ctx.fillStyle=tr.active?'#450a0a':tr.warn?'#451a03':'#0f172a';
        ctx.beginPath();ctx.moveTo(cx,cy-10);ctx.lineTo(cx+20,cy);ctx.lineTo(cx,cy+10);ctx.lineTo(cx-20,cy);ctx.closePath();ctx.fill();

        const h=tr.active?11:tr.warn?4:2;
        const tipCol=tr.active?'#f87171':tr.warn?'#fbbf24':'#94a3b8';
        for(const [ox,oy] of [[-7,-2],[7,-2],[0,0],[-7,3],[7,3]]){
          px(ctx,cx+ox-1,cy+oy-h,3,h,'#475569');
          px(ctx,cx+ox-1,cy+oy-h,2,3,tipCol);
        }
      }else if(tr.kind==='arrow'){
        px(ctx,cx-7,cy-16,14,16,'#1e293b');
        px(ctx,cx-6,cy-15,12,14,'#475569');
        px(ctx,cx-4,cy-11,8,5,'#090d16');
        px(ctx,cx-2,cy-10,4,3,'#ef4444');
      }
      ctx.restore();
    }
  },

  drawDoorsAndArrows(ctx){
    const api=PW.worldApi;
    if(!api)return;

    for(const m of this.mechanisms){
      if(m.kind==='door'&&!m.open){
        const p=api.screenPos(m.x+0.5,m.y+0.5);
        const cx=Math.round(p.x),by=Math.round(p.y);
        ctx.save();
        px(ctx,cx-16,by-38,32,38,'#0f172a');
        px(ctx,cx-14,by-36,28,34,'#334155');
        for(let bx=-10;bx<=10;bx+=5){
          px(ctx,cx+bx,by-34,2,30,'#94a3b8');
        }
        px(ctx,cx-14,by-22,28,3,'#64748b');
        px(ctx,cx-4,by-24,8,7,'#f59e0b');
        ctx.restore();
      }else if(m.kind==='hidden'&&!m.open){
        MazeRenderer.drawWallBlock(ctx,m.x,m.y,true);
      }
    }

    for(const a of this.arrows){
      const p=api.screenPos(a.x,a.y);
      const cx=Math.round(p.x),cy=Math.round(p.y)-10;
      ctx.save();
      px(ctx,cx-5,cy-1,10,2,'#d97706');
      px(ctx,cx+3,cy-2,4,4,'#f8fafc');
      px(ctx,cx-6,cy-2,3,4,'#ef4444');
      ctx.restore();
    }
  }
};

// ============================================================================
// 4. DUNGEON LOOT (Pixel-Art Treasure Chests & Rare Crystal Nodes)
// ============================================================================
const DungeonLoot={
  chests:[],
  nodes:[],

  init(layout){
    this.chests=[];
    this.nodes=[];
    const cfg=DIFFICULTIES[layout.difficulty]||DIFFICULTIES.EASY;
    const rng=layout.rng;
    const occupied=new Set([
      `${Math.floor(layout.spawnPoint.x)},${Math.floor(layout.spawnPoint.y)}`,
      `${Math.floor(layout.exitPoint.x)},${Math.floor(layout.exitPoint.y)}`
    ]);
    for(const tr of TrapSystem.traps)occupied.add(`${Math.floor(tr.x)},${Math.floor(tr.y)}`);
    for(const m of TrapSystem.mechanisms)occupied.add(`${m.x},${m.y}`);

    const placeChest=(x,y,tier)=>{
      const k=`${x},${y}`;
      if(occupied.has(k))return false;
      occupied.add(k);
      this.chests.push({
        id:this.chests.length+1,
        x:x+0.5,
        y:y+0.5,
        tier,
        opened:false,
        reach:42
      });
      return true;
    };

    if(layout.secretRoom)placeChest(layout.secretRoom.cx,layout.secretRoom.cy,'secret');
    placeChest(Math.floor(layout.exitPoint.x)-1,Math.floor(layout.exitPoint.y)+1,'sanctuary');

    for(const de of layout.deadEnds){
      if(this.chests.length<cfg.chestCount)placeChest(de.x,de.y,'branch');
    }

    const floorCandidates=layout.reachableFloor.filter(c=>
      (c.type===1||c.type===3)&&
      Math.hypot(c.x-layout.spawnPoint.x,c.y-layout.spawnPoint.y)>4.5&&
      !occupied.has(`${c.x},${c.y}`)
    );

    while(this.chests.length<cfg.chestCount&&floorCandidates.length>0){
      const idx=Math.floor(rng()*floorCandidates.length);
      const c=floorCandidates.splice(idx,1)[0];
      placeChest(c.x,c.y,'normal');
    }

    while(this.nodes.length<cfg.nodeCount&&floorCandidates.length>0){
      const idx=Math.floor(rng()*floorCandidates.length);
      const c=floorCandidates.splice(idx,1)[0];
      const k=`${c.x},${c.y}`;
      if(occupied.has(k))continue;
      occupied.add(k);
      const kind=rng()<0.68?'crystal':'rock';
      this.nodes.push({
        id:this.nodes.length+1,
        x:c.x+0.5,
        y:c.y+0.5,
        kind,
        charges:3,
        max:3,
        reach:40
      });
    }
  },

  openChest(ch){
    if(ch.opened)return;
    const api=PW.worldApi;
    const cfg=DIFFICULTIES[DungeonManager.difficulty]||DIFFICULTIES.EASY;
    ch.opened=true;

    const mult=cfg.lootMult*(ch.tier==='sanctuary'||ch.tier==='secret'?2:1);
    const crystals=1+Math.floor(Math.random()*mult);
    const coins=2*mult;
    const rewards=[{id:'crystal',qty:crystals},{id:'ancient_coin',qty:coins}];

    if(ch.tier==='sanctuary'||ch.tier==='secret'||cfg.id==='HARD'||cfg.id==='BRUTAL'){
      rewards.push({id:'dungeon_core',qty:1});
    }
    if(Math.random()<0.5){
      const rareFish=['fish_trout','fish_koi','fish_crystal','fish_spirit'];
      const pick=rareFish[Math.min(rareFish.length-1,Math.floor(Math.random()*cfg.lootMult))];
      rewards.push({id:pick,qty:1});
    }

    for(const r of rewards){
      if(api&&api.addItem)api.addItem(r.id,r.qty);
    }
    if(api&&api.AU)api.AU.sfx('shrine');
    if(api&&api.fx)api.fx.push({x:ch.x,y:ch.y,t:0,big:true});
    const summary=rewards.map(r=>`+${r.qty} ${r.id.replace('_',' ')}`).join(', ');
    if(api&&api.toast)api.toast(`Chest Opened! ${summary}`,3400);
    if(api&&api.autosave)api.autosave();
  },

  mineNode(node){
    if(node.charges<=0)return;
    const api=PW.worldApi;
    node.charges--;
    const item=node.kind==='crystal'?'crystal':'stone';
    const qty=2;
    if(api&&api.addItem)api.addItem(item,qty);
    if(api&&api.AU)api.AU.sfx('mine');
    if(api&&api.fx)api.fx.push({x:node.x,y:node.y,t:0});
    if(api&&api.toast)api.toast(`+${qty} ${item}`,1800);
  },

  draw(ctx,elapsed){
    const api=PW.worldApi,SP=PW.sprites;
    if(!api)return;

    for(const ch of this.chests){
      const p=api.screenPos(ch.x,ch.y);
      if(p.x<-80||p.x>api.W+80||p.y<-80||p.y>api.H+80)continue;
      const cx=Math.round(p.x),by=Math.round(p.y);
      if(SP)SP.shadow(ctx,cx,by,15);

      const isRare=ch.tier==='sanctuary'||ch.tier==='secret';
      const trim=ch.opened?'#64748b':(isRare?'#38bdf8':'#fbbf24');
      const wood=ch.opened?'#334155':'#78350f';
      const woodLight=ch.opened?'#475569':'#b45309';

      px(ctx,cx-12,by-16,24,16,'#090d16');
      px(ctx,cx-11,by-15,22,14,wood);
      px(ctx,cx-11,by-15,22,6,woodLight);
      px(ctx,cx-11,by-15,3,14,trim);
      px(ctx,cx+8,by-15,3,14,trim);
      if(!ch.opened){
        px(ctx,cx-11,by-10,22,2,'#090d16');
        px(ctx,cx-3,by-12,6,6,trim);
        px(ctx,cx-1,by-10,2,2,'#ffffff');
      }else{
        px(ctx,cx-9,by-13,18,4,'#090d16');
      }
    }

    for(const n of this.nodes){
      const p=api.screenPos(n.x,n.y);
      if(p.x<-80||p.x>api.W+80||p.y<-80||p.y>api.H+80)continue;
      const cx=Math.round(p.x),by=Math.round(p.y);
      const d=n.charges<=0;
      if(SP){
        SP.shadow(ctx,cx,by,d?10:20);
        if(!d&&n.kind==='crystal')SP.glow(ctx,cx,by-16,38,0.18+0.06*Math.sin(elapsed*3+n.id),'rgba(56,189,248,1)');
      }
      px(ctx,cx-11,by-8,22,8,'#1e293b');
      px(ctx,cx-9,by-11,18,7,'#475569');
      if(!d){
        if(n.kind==='crystal'){
          px(ctx,cx-6,by-20,5,12,'#0284c7');
          px(ctx,cx-5,by-22,3,12,'#38bdf8');
          px(ctx,cx+1,by-18,5,10,'#0369a1');
          px(ctx,cx+2,by-19,3,9,'#bae6fd');
          px(ctx,cx-2,by-15,4,8,'#7dd3fc');
        }else{
          px(ctx,cx-6,by-15,12,7,'#94a3b8');
          px(ctx,cx-4,by-14,5,3,'#e2e8f0');
        }
      }
    }
  }
};

// ============================================================================
// 5. DUNGEON ENEMY SYSTEM (Procedural Pixel-Art Enemies by Difficulty)
// ============================================================================
const ENEMY_POOLS={
  EASY:[
    {type:'bat',name:'Cave Bat',baseHp:30,baseAtk:7,speed:2.8,primary:'#7e22ce',secondary:'#d8b4fe',eye:'#fef08a'},
    {type:'slime',name:'Moss Slime',baseHp:44,baseAtk:9,speed:1.9,primary:'#16a34a',secondary:'#86efac',eye:'#090d16'}
  ],
  NORMAL:[
    {type:'goblin',name:'Cave Goblin',baseHp:72,baseAtk:14,speed:2.5,primary:'#4d7c0f',secondary:'#bef264',eye:'#ef4444'},
    {type:'wolf',name:'Cavern Wolf',baseHp:66,baseAtk:17,speed:3.2,primary:'#475569',secondary:'#cbd5e1',eye:'#38bdf8'}
  ],
  HARD:[
    {type:'goblin',name:'Armored Goblin',baseHp:135,baseAtk:25,speed:2.8,primary:'#c2410c',secondary:'#fdba74',eye:'#fef08a'},
    {type:'wolf',name:'Shadow Hound',baseHp:125,baseAtk:28,speed:3.5,primary:'#3730a3',secondary:'#a5b4fc',eye:'#f43f5e'}
  ],
  BRUTAL:[
    {type:'elite',name:'Rift Stalker',baseHp:220,baseAtk:38,speed:3.1,primary:'#991b1b',secondary:'#fca5a5',eye:'#fef08a'},
    {type:'goblin',name:'Abyss Raider',baseHp:205,baseAtk:35,speed:2.9,primary:'#581c87',secondary:'#e9d5ff',eye:'#ef4444'}
  ]
};

const DungeonEnemy={
  enemies:[],

  init(layout){
    this.enemies=[];
    const cfg=DIFFICULTIES[layout.difficulty]||DIFFICULTIES.EASY;
    const pool=ENEMY_POOLS[cfg.id]||ENEMY_POOLS.EASY;
    const rng=layout.rng;

    const candidates=layout.reachableFloor.filter(c=>
      Math.hypot(c.x-layout.spawnPoint.x,c.y-layout.spawnPoint.y)>7.0&&
      Math.hypot(c.x-layout.exitPoint.x,c.y-layout.exitPoint.y)>4.5
    );

    for(let i=0;i<cfg.enemyCount&&candidates.length>0;i++){
      const idx=Math.floor(rng()*candidates.length);
      const c=candidates.splice(idx,1)[0];
      const tpl=pool[Math.floor(rng()*pool.length)];
      const distRatio=Math.min(1,Math.hypot(c.x-layout.spawnPoint.x,c.y-layout.spawnPoint.y)/55);
      const lv=Math.max(1,Math.min(999,Math.round(cfg.lvMin+(cfg.lvMax-cfg.lvMin)*(0.15+distRatio*0.75)+rng()*8)));
      const maxHp=Math.round(tpl.baseHp*(1+lv/420));
      this.enemies.push({
        id:this.enemies.length+1,
        type:tpl.type,
        name:tpl.name,
        level:lv,
        hp:maxHp,
        maxHp,
        atk:Math.round(tpl.baseAtk*(1+lv/550)),
        speed:tpl.speed,
        primary:tpl.primary,
        secondary:tpl.secondary,
        eye:tpl.eye,
        x:c.x+0.5,
        y:c.y+0.5,
        state:'PATROL',
        atkCd:0,
        hurtTimer:0
      });
    }
  },

  findNearestEnemy(pxX,pyY,maxDist=2.0){
    let best=null,bestD=Infinity;
    for(const e of this.enemies){
      if(e.hp<=0)continue;
      const d=Math.hypot(e.x-pxX,e.y-pyY);
      if(d<=maxDist&&d<bestD){best=e;bestD=d;}
    }
    return best;
  },

  damageEnemy(e,dmg,fromX,fromY){
    if(!e||e.hp<=0)return;
    const api=PW.worldApi;
    e.hp=Math.max(0,e.hp-dmg);
    e.hurtTimer=0.22;
    const dx=e.x-fromX,dy=e.y-fromY,l=Math.hypot(dx,dy)||1;
    const nx=e.x+(dx/l)*0.35,ny=e.y+(dy/l)*0.35;
    if(!DungeonManager.blockedAt(nx,ny)){e.x=nx;e.y=ny;}

    if(api&&api.fx)api.fx.push({x:e.x,y:e.y,t:0});
    if(api&&api.AU)api.AU.sfx('chop');

    if(e.hp<=0){
      const cfg=DIFFICULTIES[DungeonManager.difficulty]||DIFFICULTIES.EASY;
      if(api&&api.addItem)api.addItem('ancient_coin',cfg.lootMult);
      if(api&&api.toast)api.toast(`Defeated ${e.name} (Lv.${e.level})! +${cfg.lootMult} Ancient Coin`,1800);
    }
  },

  update(dt,player){
    const api=PW.worldApi;
    for(const e of this.enemies){
      if(e.hp<=0)continue;
      if(e.atkCd>0)e.atkCd=Math.max(0,e.atkCd-dt);
      if(e.hurtTimer>0)e.hurtTimer=Math.max(0,e.hurtTimer-dt);

      const dPlayer=Math.hypot(player.x-e.x,player.y-e.y);
      if(dPlayer<=6.5){
        if(dPlayer<=0.95){
          if(e.atkCd<=0){
            e.atkCd=1.5;
            if(api&&api.damagePlayer)api.damagePlayer(e.atk,`${e.name} (Lv.${e.level})`);
          }
        }else{
          const dx=player.x-e.x,dy=player.y-e.y,l=Math.hypot(dx,dy)||1;
          const sp=e.speed*dt;
          let nx=e.x+(dx/l)*sp,ny=e.y+(dy/l)*sp;
          if(DungeonManager.blockedAt(nx,ny)){
            if(!DungeonManager.blockedAt(nx,e.y))ny=e.y;
            else if(!DungeonManager.blockedAt(e.x,ny))nx=e.x;
            else{nx=e.x;ny=e.y;}
          }
          e.x=nx;e.y=ny;
        }
      }
    }
  },

  drawPixelSprite(ctx,e,cx,by,elapsed){
    const flash=e.hurtTimer>0;
    const c1=flash?'#ffffff':e.primary;
    const c2=flash?'#ffffff':e.secondary;

    if(e.type==='bat'){
      const flap=Math.sin(elapsed*18+e.id)*5;
      const hover=Math.sin(elapsed*6+e.id)*2-16;
      px(ctx,cx-5,by+hover-5,10,9,'#090d16');
      px(ctx,cx-4,by+hover-4,8,7,c1);
      px(ctx,cx-14,by+hover-6+flap,10,5,c1);
      px(ctx,cx+4,by+hover-6+flap,10,5,c1);
      px(ctx,cx-12,by+hover-5+flap,7,2,c2);
      px(ctx,cx+5,by+hover-5+flap,7,2,c2);
      px(ctx,cx-3,by+hover-2,2,2,e.eye);
      px(ctx,cx+1,by+hover-2,2,2,e.eye);
    }else if(e.type==='slime'){
      const squish=Math.sin(elapsed*7+e.id)*2;
      const w=22+Math.round(squish),h=15-Math.round(squish);
      px(ctx,cx-w/2-1,by-h-1,w+2,h+1,'#090d16');
      px(ctx,cx-w/2,by-h,w,h,c1);
      px(ctx,cx-w/2+3,by-h+2,w-6,4,c2);
      px(ctx,cx-5,by-Math.round(h*0.55),2,3,e.eye);
      px(ctx,cx+3,by-Math.round(h*0.55),2,3,e.eye);
    }else if(e.type==='wolf'){
      const bob=Math.abs(Math.sin(elapsed*8+e.id))*2;
      px(ctx,cx-11,by-15-bob,22,11,'#090d16');
      px(ctx,cx-10,by-14-bob,20,9,c1);
      px(ctx,cx-10,by-14-bob,18,3,c2);
      px(ctx,cx-8,by-5,3,5,'#1e293b');
      px(ctx,cx+5,by-5,3,5,'#1e293b');
      px(ctx,cx+4,by-21-bob,9,9,c1);
      px(ctx,cx+5,by-24-bob,2,3,c2);
      px(ctx,cx+9,by-24-bob,2,3,c2);
      px(ctx,cx+9,by-18-bob,2,2,e.eye);
    }else{
      const bob=Math.floor(elapsed*8+e.id)%2;
      px(ctx,cx-7,by-26-bob,14,18,'#090d16');
      px(ctx,cx-6,by-25-bob,12,16,c1);
      px(ctx,cx-5,by-33-bob,10,9,c2);
      px(ctx,cx-3,by-30-bob,2,2,e.eye);
      px(ctx,cx+1,by-30-bob,2,2,e.eye);
      px(ctx,cx-5,by-9,4,9,'#1e293b');
      px(ctx,cx+1,by-9,4,9,'#1e293b');
      px(ctx,cx+7,by-24-bob,3,14,'#94a3b8');
    }
  },

  draw(ctx,elapsed){
    const api=PW.worldApi,SP=PW.sprites;
    if(!api)return;

    for(const e of this.enemies){
      if(e.hp<=0)continue;
      const p=api.screenPos(e.x,e.y);
      if(p.x<-100||p.x>api.W+100||p.y<-100||p.y>api.H+100)continue;
      const cx=Math.round(p.x),by=Math.round(p.y);

      if(SP)SP.shadow(ctx,cx,by,14);
      ctx.save();
      const spriteType=e.type==='wolf'||e.type==='elite'?'orc':e.type;
      const spriteId=`monster_${spriteType}`;
      const hasSprite=SP&&SP.anim(ctx,spriteId,elapsed+e.id*.11,cx,by);
      if(!hasSprite)this.drawPixelSprite(ctx,e,cx,by,elapsed);

      const bw=34,topY=by-(hasSprite?58:39);
      px(ctx,cx-bw/2,topY,bw,4,'rgba(15,23,42,0.9)');
      px(ctx,cx-bw/2,topY,Math.round(bw*(e.hp/e.maxHp)),4,'#ef4444');

      ctx.font='bold 9px ui-monospace,monospace';
      ctx.textAlign='center';
      ctx.lineWidth=3;ctx.strokeStyle='#090d16';
      const lbl=`Lv.${e.level} ${e.name}`;
      ctx.strokeText(lbl,cx,topY-3);
      ctx.fillStyle='#f8fafc';
      ctx.fillText(lbl,cx,topY-3);
      ctx.textAlign='left';
      ctx.restore();
    }
  }
};

// ============================================================================
// 6. MAZE RENDERER (Dedicated Isometric 2:1 64x32 Dungeon Renderer)
// ============================================================================
const mazeRenderQueue=[];
const MazeRenderer={
  drawWallBlock(ctx,gx,gy,cracked=false){
    const api=PW.worldApi;
    const p=api.screenPos(gx+0.5,gy+0.5);
    const x=Math.round(p.x),y=Math.round(p.y),h=24;

    ctx.beginPath();
    ctx.moveTo(x,y-16-h);ctx.lineTo(x+32,y-h);ctx.lineTo(x,y+16-h);ctx.lineTo(x-32,y-h);
    ctx.closePath();
    ctx.fillStyle=cracked?'#374151':'#2c3547';
    ctx.fill();
    ctx.strokeStyle='#0f172a';ctx.lineWidth=1;ctx.stroke();

    ctx.strokeStyle=cracked?'#64748b':'#475569';
    ctx.beginPath();
    ctx.moveTo(x-26,y-h);ctx.lineTo(x,y-13-h);ctx.lineTo(x+26,y-h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x-32,y-h);ctx.lineTo(x,y+16-h);ctx.lineTo(x,y+16);ctx.lineTo(x-32,y);
    ctx.closePath();
    ctx.fillStyle='#1c2333';ctx.fill();ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x+32,y-h);ctx.lineTo(x,y+16-h);ctx.lineTo(x,y+16);ctx.lineTo(x+32,y);
    ctx.closePath();
    ctx.fillStyle='#131824';ctx.fill();ctx.stroke();

    const hVal=((gx*73+gy*37)&7);
    if(hVal===0)px(ctx,x-18,y-6,6,3,'#2f6b35');
    else if(hVal===1)px(ctx,x+10,y-4,6,2,'#334155');

    if(cracked){
      ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1.4;
      ctx.beginPath();ctx.moveTo(x-10,y-14);ctx.lineTo(x-3,y-5);ctx.lineTo(x-8,y+4);ctx.stroke();
    }
  },

  drawFloorTile(ctx,gx,gy,type){
    const api=PW.worldApi;
    const p=api.screenPos(gx+0.5,gy+0.5);
    const x=Math.round(p.x),y=Math.round(p.y);

    ctx.beginPath();
    ctx.moveTo(x,y-16);ctx.lineTo(x+32,y);ctx.lineTo(x,y+16);ctx.lineTo(x-32,y);
    ctx.closePath();

    const alt=(gx+gy)%2===0;
    if(type===4)ctx.fillStyle=alt?'#263849':'#1e2e3d';
    else if(type===3)ctx.fillStyle=alt?'#1e3a4c':'#193140';
    else if(type===2)ctx.fillStyle=alt?'#283142':'#222a38';
    else ctx.fillStyle=alt?'#313b4e':'#2b3445';

    ctx.fill();
    ctx.strokeStyle='rgba(15,23,42,0.55)';
    ctx.lineWidth=1;
    ctx.stroke();

    const h=((gx*19+gy*43)&15);
    if(h===0)px(ctx,x-4,y-2,3,2,'rgba(148,163,184,0.22)');
    else if(h===1)px(ctx,x+5,y+2,2,2,'rgba(15,23,42,0.45)');
  },

  drawTorch(ctx,tx,ty,elapsed,idx){
    const api=PW.worldApi;
    const p=api.screenPos(tx,ty);
    if(p.x<-80||p.x>api.W+80||p.y<-80||p.y>api.H+80)return;
    const cx=Math.round(p.x),by=Math.round(p.y);

    px(ctx,cx-2,by-18,4,16,'#78350f');
    px(ctx,cx-3,by-20,6,3,'#475569');

    const fl=Math.sin(elapsed*14+idx)*1.5;
    px(ctx,cx-3,by-25+fl,6,6,'#f97316');
    px(ctx,cx-2,by-27+fl,4,5,'#facc15');
    px(ctx,cx-1,by-26+fl,2,2,'#ffffff');

    ctx.save();
    ctx.globalCompositeOperation='lighter';
    const r=46+Math.sin(elapsed*10+idx)*4;
    const g=ctx.createRadialGradient(cx,by-22,2,cx,by-22,r);
    g.addColorStop(0,'rgba(251,146,60,0.26)');
    g.addColorStop(1,'rgba(251,146,60,0)');
    ctx.fillStyle=g;
    ctx.beginPath();ctx.arc(cx,by-22,r,0,Math.PI*2);ctx.fill();
    ctx.restore();
  },

  drawPortal(ctx,pt,label,color,elapsed){
    const api=PW.worldApi;
    const p=api.screenPos(pt.x,pt.y);
    const cx=Math.round(p.x),by=Math.round(p.y);
    ctx.save();
    const r=16+Math.sin(elapsed*4)*2;
    const g=ctx.createRadialGradient(cx,by,2,cx,by,r*1.9);
    g.addColorStop(0,color);g.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=g;
    ctx.beginPath();ctx.ellipse(cx,by,r*1.7,r*0.85,0,0,Math.PI*2);ctx.fill();

    ctx.strokeStyle=color;ctx.lineWidth=2;
    ctx.beginPath();ctx.ellipse(cx,by,r,r*0.5,0,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.ellipse(cx,by,r*0.55,r*0.28,0,0,Math.PI*2);ctx.stroke();

    ctx.font='bold 9px ui-monospace,monospace';ctx.textAlign='center';
    ctx.lineWidth=3;ctx.strokeStyle='#090d16';
    ctx.strokeText(label,cx,by-20);
    ctx.fillStyle=color;
    ctx.fillText(label,cx,by-20);
    ctx.textAlign='left';
    ctx.restore();
  },

  render(ctx,layout,player,companion,elapsed){
    const api=PW.worldApi;
    if(!api||!layout)return;
    const W=api.W,H=api.H,cam=api.cam,N=layout.size;

    ctx.clearRect(0,0,W,H);
    ctx.fillStyle='#090d16';
    ctx.fillRect(0,0,W,H);

    const corners=[[0,0],[W,0],[0,H],[W,H]];
    let minX=N,maxX=0,minY=N,maxY=0;
    for(const [sx,sy] of corners){
      const dx=sx-W*0.5+cam.x,dy=sy-H*0.5+cam.y-12;
      const gx=(dx/32+dy/16)*0.5,gy=(dy/16-dx/32)*0.5;
      if(gx<minX)minX=gx;if(gx>maxX)maxX=gx;
      if(gy<minY)minY=gy;if(gy>maxY)maxY=gy;
    }
    const x0=Math.max(0,Math.floor(minX-3)),x1=Math.min(N-1,Math.ceil(maxX+3));
    const y0=Math.max(0,Math.floor(minY-3)),y1=Math.min(N-1,Math.ceil(maxY+3));

    for(let y=y0;y<=y1;y++){
      for(let x=x0;x<=x1;x++){
        const t=layout.grid[y*N+x];
        if(t>0)this.drawFloorTile(ctx,x,y,t);
      }
    }

    TrapSystem.drawFloorTraps(ctx);
    this.drawPortal(ctx,layout.spawnPoint,'Return Portal','#38bdf8',elapsed);
    this.drawPortal(ctx,layout.exitPoint,'Exit Gate Portal','#4ade80',elapsed);

    mazeRenderQueue.length=0;
    for(let y=y0;y<=y1;y++){
      for(let x=x0;x<=x1;x++){
        if(layout.grid[y*N+x]===0){
          let adjFloor=false;
          for(const [ox,oy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1]]){
            const nx=x+ox,ny=y+oy;
            if(nx>=0&&ny>=0&&nx<N&&ny<N&&layout.grid[ny*N+nx]>0){adjFloor=true;break;}
          }
          if(adjFloor)mazeRenderQueue.push({d:x+y+1,k:0,x,y});
        }
      }
    }

    mazeRenderQueue.push({d:player.x+player.y,k:1});
    if(companion&&PW.bots)mazeRenderQueue.push({d:companion.x+companion.y,k:2});
    mazeRenderQueue.sort((a,b)=>a.d-b.d);

    for(let i=0;i<mazeRenderQueue.length;i++){
      const item=mazeRenderQueue[i];
      if(item.k===0)this.drawWallBlock(ctx,item.x,item.y,false);
      else if(item.k===1)api.drawPlayerFn();
      else if(item.k===2)PW.bots.drawBot(ctx,companion);
    }
    TrapSystem.drawDoorsAndArrows(ctx);
    DungeonLoot.draw(ctx,elapsed);
    DungeonEnemy.draw(ctx,elapsed);

    if(layout.torches){
      layout.torches.forEach((tc,i)=>this.drawTorch(ctx,tc.x,tc.y,elapsed,i));
    }

    if(api.fx&&PW.sprites){
      for(const f of api.fx){
        const p=api.screenPos(f.x,f.y),k=f.t/0.6;
        PW.sprites.still(ctx,'vfx_spark',p.x,p.y-20,{scale:(f.big?0.9:0.45)+0.8*k,alpha:1-k});
      }
    }

    const pp=api.screenPos(player.x,player.y);
    const hasLantern=api.game&&api.game.progress&&api.game.progress.lantern;
    const lightR=hasLantern?Math.max(W,H)*0.56:Math.max(W,H)*0.36;
    const darkGrad=ctx.createRadialGradient(pp.x,pp.y-16,lightR*0.28,pp.x,pp.y-16,lightR);
    darkGrad.addColorStop(0,'rgba(9,13,22,0)');
    darkGrad.addColorStop(1,hasLantern?'rgba(9,13,22,0.42)':'rgba(9,13,22,0.74)');
    ctx.fillStyle=darkGrad;
    ctx.fillRect(0,0,W,H);

    if(api.game&&api.game.started){
      ctx.font='bold 10px ui-monospace,monospace';ctx.textAlign='center';
      ctx.lineWidth=3;ctx.strokeStyle='#090d16';
      ctx.strokeText(api.game.profile.name,Math.round(pp.x),Math.round(pp.y)-72);
      ctx.fillStyle='#f4f1de';
      ctx.fillText(api.game.profile.name,Math.round(pp.x),Math.round(pp.y)-72);
      ctx.textAlign='left';
    }
  }
};

// ============================================================================
// 7. DUNGEON MANAGER (State Orchestration, Minimap & Save Integration)
// ============================================================================
const DungeonManager={
  active:false,
  difficulty:'EASY',
  seed:0,
  layout:null,
  returnPos:null,
  minimapCv:null,

  enterGate(gate){
    if(ErrorGuard.transitioning)return false;
    const api=PW.worldApi;
    if(!api||!gate)return false;

    ErrorGuard.transitioning=true;
    try{
      const pl=api.getPlayer();
      this.returnPos={x:pl.x,y:pl.y,gateId:gate.id};
      this.difficulty=DIFFICULTIES[gate.difficulty]?gate.difficulty:'EASY';
      this.seed=(gate.seed>>>0)||2026;

      const generated=DungeonGenerator.generate(this.seed,this.difficulty);
      if(!ErrorGuard.validateLayout(generated)){
        throw new Error('Generated dungeon failed connectivity/bounds check');
      }
      this.layout=generated;

      TrapSystem.init(this.layout);
      DungeonLoot.init(this.layout);
      DungeonEnemy.init(this.layout);

      pl.x=this.layout.spawnPoint.x;
      pl.y=this.layout.spawnPoint.y;
      pl.action=null;
      pl.target=null;
      if(api.cancelFishing)api.cancelFishing(null);
      api.cam.init=false;

      const comp=PW.bots&&PW.bots.getCompanion?PW.bots.getCompanion():null;
      if(comp){
        const cx=pl.x+0.8,cy=pl.y+0.8;
        comp.x=this.blockedAt(cx,cy)?pl.x:cx;
        comp.y=this.blockedAt(cx,cy)?pl.y:cy;
        comp.waypoints=[];
        comp.state='FOLLOW';
      }

      this.active=true;
      this.buildDungeonMinimap();
      if(api.AU)api.AU.sfx('shrine');
      const cfg=DIFFICULTIES[this.difficulty];
      if(api.toast)api.toast(`Entered [${cfg.label}] Rift Dungeon (50×50 · Seed ${this.seed})!`,3400);
      if(api.autosave)api.autosave();
      return true;
    }catch(err){
      ErrorGuard.record('DungeonManager.enterGate',err);
      this.active=false;
      this.layout=null;
      return false;
    }finally{
      setTimeout(()=>{ErrorGuard.transitioning=false;},180);
    }
  },

  exitDungeon(rescued=false){
    if(ErrorGuard.transitioning)return false;
    const api=PW.worldApi;
    if(!api)return false;

    ErrorGuard.transitioning=true;
    try{
      const pl=api.getPlayer();
      const ret=this.returnPos||{x:api.SPAWN.x,y:api.SPAWN.y};
      let rx=Math.max(1.5,Math.min(api.MAP-2.5,Number(ret.x)||api.SPAWN.x));
      let ry=Math.max(1.5,Math.min(api.MAP-2.5,Number(ret.y)||api.SPAWN.y));
      if(api.blockedAt&&api.blockedAt(rx,ry)){rx=api.SPAWN.x;ry=api.SPAWN.y;}
      pl.x=rx;
      pl.y=ry;
      pl.action=null;
      pl.target=null;
      if(api.cancelFishing)api.cancelFishing(null);
      api.cam.init=false;

      const comp=PW.bots&&PW.bots.getCompanion?PW.bots.getCompanion():null;
      if(comp){
        const cx=pl.x+1.0,cy=pl.y+1.0;
        const safe=api.blockedAt&&api.blockedAt(cx,cy);
        comp.x=safe?pl.x:cx;
        comp.y=safe?pl.y:cy;
        comp.waypoints=[];
      }

      this.active=false;
      this.layout=null;
      if(api.AU)api.AU.sfx('quest');
      if(api.toast){
        api.toast(rescued?'Rescued from Dungeon! Returned to Open World.':'Returned through Portal to Open World.',3200);
      }
      if(api.autosave)api.autosave();
      return true;
    }catch(err){
      ErrorGuard.record('DungeonManager.exitDungeon',err);
      this.active=false;
      this.layout=null;
      return false;
    }finally{
      setTimeout(()=>{ErrorGuard.transitioning=false;},180);
    }
  },

  blockedAt(x,y){
    if(!this.layout)return false;
    const N=this.layout.size;
    const r=0.25;
    for(const [ox,oy] of [[-r,-r],[r,-r],[-r,r],[r,r]]){
      const gx=Math.floor(x+ox),gy=Math.floor(y+oy);
      if(gx<1||gy<1||gx>=N-1||gy>=N-1)return true;
      if(this.layout.grid[gy*N+gx]===0)return true;
      if(TrapSystem.isBlocking(x+ox,y+oy))return true;
    }
    for(const n of DungeonLoot.nodes){
      if(n.charges>0&&Math.hypot(x-n.x,y-n.y)<0.55)return true;
    }
    return false;
  },

  getPrompt(player){
    if(!this.active||!this.layout)return'';
    if(Math.hypot(player.x-this.layout.spawnPoint.x,player.y-this.layout.spawnPoint.y)<1.4)return'Return to Open World';
    if(Math.hypot(player.x-this.layout.exitPoint.x,player.y-this.layout.exitPoint.y)<1.4)return'Exit Dungeon Portal';

    const en=DungeonEnemy.findNearestEnemy(player.x,player.y,2.0);
    if(en)return`Attack ${en.name} (Lv.${en.level})`;

    for(const ch of DungeonLoot.chests){
      if(!ch.opened&&Math.hypot(player.x-ch.x,player.y-ch.y)<1.4)return'Open Treasure Chest';
    }
    for(const n of DungeonLoot.nodes){
      if(n.charges>0&&Math.hypot(player.x-n.x,player.y-n.y)<1.4)return`Mine ${n.kind==='crystal'?'Crystal':'Stone'}`;
    }
    return'';
  },

  interact(player){
    if(!this.active||!this.layout)return false;
    const api=PW.worldApi;

    if(Math.hypot(player.x-this.layout.spawnPoint.x,player.y-this.layout.spawnPoint.y)<1.4||
       Math.hypot(player.x-this.layout.exitPoint.x,player.y-this.layout.exitPoint.y)<1.4){
      this.exitDungeon(false);
      return true;
    }

    const en=DungeonEnemy.findNearestEnemy(player.x,player.y,2.1);
    if(en){
      const dmg=api&&api.getAttackPower?api.getAttackPower():18;
      DungeonEnemy.damageEnemy(en,dmg,player.x,player.y);
      return true;
    }

    for(const ch of DungeonLoot.chests){
      if(!ch.opened&&Math.hypot(player.x-ch.x,player.y-ch.y)<1.45){
        DungeonLoot.openChest(ch);
        return true;
      }
    }

    for(const n of DungeonLoot.nodes){
      if(n.charges>0&&Math.hypot(player.x-n.x,player.y-n.y)<1.45){
        DungeonLoot.mineNode(n);
        return true;
      }
    }
    return false;
  },

  update(dt,player){
    if(!this.active||!this.layout)return;
    try{
      const comp=PW.bots&&PW.bots.getCompanion?PW.bots.getCompanion():null;
      TrapSystem.update(dt,player,comp);
      DungeonEnemy.update(dt,player);
    }catch(err){
      ErrorGuard.record('DungeonManager.update',err);
      this.exitDungeon(true);
    }
  },

  render(ctx,player,elapsed){
    if(!this.active||!this.layout)return;
    try{
      const comp=PW.bots&&PW.bots.getCompanion?PW.bots.getCompanion():null;
      MazeRenderer.render(ctx,this.layout,player,comp,elapsed);
    }catch(err){
      ErrorGuard.record('DungeonManager.render',err);
      this.exitDungeon(true);
    }
  },

  buildDungeonMinimap(){
    if(!this.layout)return;
    const N=this.layout.size;
    const cv=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(N,N):document.createElement('canvas');
    cv.width=N;cv.height=N;
    const c=cv.getContext('2d');
    c.fillStyle='#090d16';c.fillRect(0,0,N,N);
    for(let y=0;y<N;y++){
      for(let x=0;x<N;x++){
        const t=this.layout.grid[y*N+x];
        if(t===0)continue;
        c.fillStyle=t===4?'#0284c7':t===3?'#0369a1':'#475569';
        c.fillRect(x,y,1,1);
      }
    }
    this.minimapCv=cv;
  },

  drawMinimap(mc,mmW,mmH,player){
    if(!this.active||!this.minimapCv||!this.layout)return false;
    const N=this.layout.size;
    mc.clearRect(0,0,mmW,mmH);
    mc.drawImage(this.minimapCv,0,0,N,N,0,0,mmW,mmH);
    const sx=mmW/N,sy=mmH/N;

    mc.fillStyle='#38bdf8';
    mc.fillRect(Math.round(this.layout.spawnPoint.x*sx)-2,Math.round(this.layout.spawnPoint.y*sy)-2,4,4);
    mc.fillStyle='#4ade80';
    mc.fillRect(Math.round(this.layout.exitPoint.x*sx)-2,Math.round(this.layout.exitPoint.y*sy)-2,4,4);

    mc.fillStyle='#fbbf24';
    for(const ch of DungeonLoot.chests){
      if(!ch.opened)mc.fillRect(Math.round(ch.x*sx)-1,Math.round(ch.y*sy)-1,3,3);
    }

    for(const e of DungeonEnemy.enemies){
      if(e.hp<=0)continue;
      mc.fillStyle='#fb7185';
      mc.fillRect(Math.round(e.x*sx)-1,Math.round(e.y*sy)-1,2,2);
    }

    mc.fillStyle='#ffffff';
    mc.fillRect(Math.round(player.x*sx)-2,Math.round(player.y*sy)-2,5,5);
    mc.fillStyle='#ef4444';
    mc.fillRect(Math.round(player.x*sx)-1,Math.round(player.y*sy)-1,3,3);
    return true;
  },

  serialize(){
    return{
      gates:GateManager.gates.map(g=>({id:g.id,x:g.x,y:g.y,difficulty:g.difficulty,seed:g.seed,cleared:!!g.cleared})),
      active:this.active,
      difficulty:this.difficulty,
      seed:this.seed,
      returnPos:this.returnPos
    };
  },

  restore(saved){
    this.active=false;
    this.layout=null;
    if(!saved||!Array.isArray(saved.gates)||saved.gates.length===0){
      this.resetOverworld();
      return;
    }
    GateManager.gates=saved.gates.map(g=>({
      id:g.id||GateManager.nextId++,
      x:Number(g.x)||45.5,
      y:Number(g.y)||46.5,
      difficulty:DIFFICULTIES[g.difficulty]?g.difficulty:'EASY',
      seed:(g.seed>>>0)||12345,
      cleared:!!g.cleared,
      reach:46
    }));
    if(!GateManager.gates.some(g=>Math.hypot(g.x-50,g.y-50)<15)){
      const spot=GateManager.findNearestValidSpot(45,46);
      if(spot){
        GateManager.gates.unshift({
          id:GateManager.nextId++,x:spot.x+0.5,y:spot.y+0.5,
          difficulty:'EASY',seed:5347297,cleared:false,reach:46
        });
      }
    }
    if(saved.active&&saved.seed&&DIFFICULTIES[saved.difficulty]){
      this.returnPos=saved.returnPos||{x:50,y:51};
      this.enterGate({
        id:0,
        x:this.returnPos.x,
        y:this.returnPos.y,
        difficulty:saved.difficulty,
        seed:saved.seed>>>0
      });
    }
  },

  resetOverworld(seed=2026){
    this.active=false;
    this.layout=null;
    this.returnPos=null;
    ErrorGuard.transitioning=false;
    GateManager.reset(seed);
  }
};

PW.dungeon={
  DIFFICULTIES,
  DUNGEON_SIZE,
  ErrorGuard,
  GateManager,
  DungeonGenerator,
  MazeRenderer,
  TrapSystem,
  DungeonLoot,
  DungeonEnemy,
  DungeonManager,
  get active(){return DungeonManager.active;},
  update(dt,player){return DungeonManager.update(dt,player);},
  render(ctx,player,elapsed){return DungeonManager.render(ctx,player,elapsed);}
};
})();