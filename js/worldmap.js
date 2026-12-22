/* Pixel World — Modular World Map, Terrain, Landmarks, Farm Garden & NPC Patrols (js/worldmap.js)
   Separated from js/game.js for clean map management and zero-regression scalability. */
(function(){
'use strict';
const PW=window.PW=window.PW||{};

const MAP=128,SEED=1337;
const TERRAIN_IDS=Object.freeze({grass:0,grass2:1,dirt:2,stone:3,water:4,sand:5,straw:6,gravel:7,mud:8});
const PATH_KINDS=new Set(['mainRoad','farmSoil','bridge','villagePlaza','sanctuaryCourt']);
const CONSTRUCTION=window.PW_CONSTRUCTION;
const SPAWN={x:64,y:65};

const BRIDGES=[
  {x:64.0,y:80.0,hw:1.75,hh:3.1,dir:'ns',deckSprite:'building_parts_005'},
  {x:44.2,y:64.0,hw:3.4,hh:1.65,dir:'ew',deckSprite:'building_parts_005'},
  {x:83.8,y:64.0,hw:3.4,hh:1.65,dir:'ew',deckSprite:'building_parts_005'},
  {x:88.0,y:47.0,hw:3.0,hh:1.65,dir:'ew',deckSprite:'building_parts_001'}
];

function hash(x,y){
  let n=(x*374761393+y*668265263+SEED*1442695041)|0;
  n=(n^(n>>>13))*1274126177;
  return(n^(n>>>16))>>>0;
}

function randGen(seed){
  let a=seed>>>0;
  return()=>{
    a=(a+0x6D2B79F5)|0;
    let t=a;
    t=Math.imul(t^(t>>>15),t|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return((t^(t>>>14))>>>0)/4294967296;
  };
}

function migrateLegacyPosition(x,y,oldMapSize){
  if(!Number.isFinite(x)||!Number.isFinite(y))return{x:SPAWN.x,y:SPAWN.y};
  if(oldMapSize===100)return{
    x:Math.max(.7,Math.min(MAP-1.7,x+14)),
    y:Math.max(.7,Math.min(MAP-1.7,y+14))
  };
  if(oldMapSize>0&&oldMapSize!==MAP){
    return{
      x:Math.max(.7,Math.min(MAP-1.7,x*(MAP/oldMapSize))),
      y:Math.max(.7,Math.min(MAP-1.7,y*(MAP/oldMapSize)))
    };
  }
  return{x,y};
}

const iso=(x,y)=>({x:(x-y)*32,y:(x+y)*16});
const distIso=(a,b)=>{const p=iso(a.x-b.x,a.y-b.y);return Math.hypot(p.x,p.y);};

function waterKindAt(x,y){
  // Open ocean occupies the expanded eastern and southern margins.
  if((x>=112&&y>=14)||(y>=112&&x>=14))return'sea';
  const lake=(cx,cy,phase)=>{
    const dx=(x-cx)/9.2,dy=(y-cy)/9.8;
    const angle=Math.atan2(dy,dx);
    const edge=1+.065*Math.sin(angle*3+phase)+.035*Math.sin(angle*5-phase)+.02*Math.cos(angle*2+phase);
    return dx*dx+dy*dy<=edge*edge;
  };
  if(lake(35,64,.35)||lake(93,64,1.1))return'lake';
  if(x>=38&&x<=90){
    const ry=80+Math.sin((x-64)*0.11)*1.8+Math.sin((x-64)*0.29)*.42;
    const halfWidth=1.28+.18*Math.sin((x-14)*.31)+.12*Math.cos((x-14)*.17);
    if(Math.abs(y-ry)<=halfWidth)return'river';
  }
  if(y>=36&&y<=57){
    const bx=88+Math.sin((y-47)*0.22)*1.5+Math.sin((y-14)*.47)*.34;
    const halfWidth=1.08+.12*Math.sin((y-14)*.39);
    if(Math.abs(x-bx)<=halfWidth)return'river';
  }
  if(y>=71&&y<=81){
    const t=(y-71)/10;
    const westX=36.3+2.2*t+Math.sin(t*3)*.35;
    const eastX=92.7-2.2*t+Math.sin(t*2.7+1)*.32;
    const width=1.48+.16*Math.sin((y-14)*.43);
    if(Math.abs(x-westX)<=width||Math.abs(x-eastX)<=width)return'river';
  }
  if(y>=80&&y<=93){
    const t=(93-y)/13;
    const cascadeX=95-5*t+Math.sin(t*7)*.42;
    if(Math.abs(x-cascadeX)<=1.38)return y>=87&&y<=91?'waterfall':'river';
  }
  return null;
}
const isLakeOrRiver=(x,y)=>waterKindAt(x,y)!==null;

function onBridge(x,y){
  for(const b of BRIDGES){
    if(Math.abs(x-b.x)<=b.hw&&Math.abs(y-b.y)<=b.hh)return b;
  }
  return null;
}

function nearBridgeApproach(x,y){
  for(const b of BRIDGES){
    if(Math.abs(x-b.x)<=b.hw+2.4&&Math.abs(y-b.y)<=b.hh+2.4)return true;
  }
  return false;
}

const inWater=(x,y)=>isLakeOrRiver(x,y)&&!onBridge(x,y);

const reservedAt=(x,y)=>isLakeOrRiver(x,y)||!!onBridge(x,y)||nearBridgeApproach(x,y)||
  (x>=52&&x<=76&&y>=52&&y<=75)||
  (x>=54&&x<=74&&y>=20&&y<=36)||
  (Math.abs(x-64)<=3&&y>=31&&y<=100)||
  (Math.abs(y-64)<=3&&x>=38&&x<=90);

function grid(n,r){
  const c=[];
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)c.push([i-(n-1)/2,j-(n-1)/2,r]);
  return c;
}

// Smooth value-noise (0..1) used to build large coherent terrain patches instead of per-tile salt-and-pepper.
function vnoise(x,y,scale,salt){
  const gx=x/scale,gy=y/scale,x0=Math.floor(gx),y0=Math.floor(gy),fx=gx-x0,fy=gy-y0;
  const r=(i,j)=>(hash(i+salt*131,j+salt*977)%1000)/1000;
  const sm=t=>t*t*(3-2*t),u=sm(fx),v=sm(fy);
  return (r(x0,y0)*(1-u)+r(x0+1,y0)*u)*(1-v)+(r(x0,y0+1)*(1-u)+r(x0+1,y0+1)*u)*v;
}
// Village layout constants (single source of truth for terrain, fences and NPC patrol bounds).
const PLAZA={x0:60,x1:68,y0:60,y1:68};
const CAMPFIRE={x:64.0,y:62.2};
const FARM={x0:53.6,x1:59.4,y0:59.6,y1:65.4};
const SHRINE_PLATEAU={x0:58,x1:70,y0:23,y1:34,level:1};
const MOSS_PATROL={x0:60.8,x1:68.4,y0:60.8,y1:67.6};

// Expanded overworld regions. Layout data stays in one source of truth:
// geometry and bridges in worldmap.js; measured asset IDs in atlas.js/catalog.
const REGIONS=[
  {id:'mistwood',name:'Misty Pinewood',x0:21,x1:51,y0:22,y1:51,biome:'forest',level:1},
  {id:'sunmeadow',name:'Sunflower Meadow',x0:77,x1:107,y0:22,y1:51,biome:'meadow',level:1},
  {id:'ember_quarry',name:'Emberstone Quarry',x0:22,x1:54,y0:82,y1:107,biome:'quarry',level:2},
  {id:'crystal_highlands',name:'Crystal Highlands',x0:74,x1:106,y0:82,y1:107,biome:'crystal',level:2},
  {id:'west_lake',name:'Western Mirror Lake',x0:21,x1:49,y0:53,y1:76,biome:'lake',level:1},
  {id:'east_lake',name:'Eastern Sunburst Lake',x0:79,x1:107,y0:53,y1:76,biome:'lake',level:1},
  {id:'world_tree',name:'World Tree Sanctuary',x0:52,x1:76,y0:21,y1:37,biome:'sanctuary',level:3},
  {id:'village',name:'Central Village',x0:52,x1:76,y0:52,y1:76,biome:'village',level:1},
  {id:'south_bank',name:'Southern Crystal Bank',x0:54,x1:74,y0:80,y1:108,biome:'crystal',level:2},
  {id:'east_sea',name:'Azure Eastern Sea',x0:112,x1:127,y0:14,y1:127,biome:'sea',level:0},
  {id:'south_sea',name:'Southern Open Sea',x0:14,x1:127,y0:112,y1:127,biome:'sea',level:0}
];

function regionContains(region,x,y){
  const cx=(region.x0+region.x1)*.5,cy=(region.y0+region.y1)*.5;
  const rx=(region.x1-region.x0)*.5,ry=(region.y1-region.y0)*.5;
  const dx=(x-cx)/rx,dy=(y-cy)/ry;
  const n=vnoise(x+region.x0,y+region.y0,5,region.x0+region.y1);
  const rim=1+(n-.5)*.24+.035*Math.sin(x*.21+region.y0)*Math.cos(y*.17+region.x1);
  return dx*dx+dy*dy<=rim*rim;
}

class WorldMap{
  constructor(){
    this.MAP=MAP;
    this.SEED=SEED;
    this.SPAWN=SPAWN;
    this.BRIDGES=BRIDGES;

    this.world=[];
    this.tileGrid=[];
    this.waterDepth=new Uint8Array(MAP*MAP);
    this.waterTiles=[];
    this.resources=[];
    this.decor=[];
    this.farmPlots=[];
    this.structs=[];
    this.deer=[];
    this.animals=[];
    this.flies=[];
    this.colGrid=null;
    this.resGrid=null;
    this.minimapCache=null;
    // Explicit map layers (documented render order): ground -> elevation -> water -> bridge -> props (y-sorted by the renderer).
    this.groundLayer=new Uint8Array(MAP*MAP);     // 0 grass,1 dark grass,2 dirt,3 stone,4 water bed,5 sand shore
    this.elevationLayer=new Uint8Array(MAP*MAP);  // 0 flat; >0 raised plateau (smoothly sampled by elevAt)
    this.bridgeLayer=new Uint8Array(MAP*MAP);     // bridge index + 1, 0 = none
    this.biomeLayer=new Uint8Array(MAP*MAP);       // 0 open land, 1..N region biome
    this.ELEV_PX=9;

    // 1. Elder Moss — Central Plaza North-East
    this.npc={
      x:66.2,y:63.5,homeX:66.2,homeY:63.5,name:'Elder Moss',
      face:'down',walk:0,talking:false,state:'idle',timer:2.2,tx:52.2,ty:49.5,stuck:0,rng:randGen(SEED+404),
      lines:[
        'Welcome to the newly organized Pixel World, traveler!',
        'Chop Small, Medium, and Large oaks, mine crystals across the South Bridge, or tend our Village Farm Garden.',
        'Speak with Villager Clara near the farm plots, Forester Bram by the timber road, or Angler Finn by the West Lake!'
      ]
    };

    // 2. Angler Finn — Western Mirror Lake Pier Approach
    this.anglerNpc={
      x:48.2,y:62.2,name:'Angler Finn',walk:0,talking:false,
      lines:[
        'Ahoy! The West and East lakes teem with 9 species of fish.',
        'Craft a Fishing Rod at the village campfire (2 Wood + 1 Stone), face the shoreline, and press E or Space to cast!',
        'When a fish bites, keep the marker in the green zone and reel it in!'
      ]
    };

    // 3. Villager Clara — Village Farm Garden Caretaker (4-dir patrol + idle)
    this.femaleNpc={
      id:'female',
      x:59.2,y:61.2,homeX:59.2,homeY:61.2,
      face:'left',walk:0,running:false,talkTimer:0,
      waypoints:[{x:59.2,y:61.2},{x:59.2,y:64.5},{x:56.5,y:65.5},{x:59.2,y:64.5}],
      wpIdx:0,waitTimer:2.5,
      name:'Villager Clara',
      lines:[
        'Hello traveler! Welcome to our sunny Village Farm Garden on the west side of town.',
        'Use Wild Berries as seeds on the tilled soil plots (Empty -> Plowed -> Watered -> Seeds -> Sprout -> Mature -> Harvest)!',
        'Freshly harvested Golden Crops restore +38 HP and grant a speed boost!'
      ]
    };

    // 4. Forester Bram — Northern Grove & Plaza Patrol (4-dir patrol + idle)
    this.maleNpc={
      id:'male',
      x:62.2,y:58.0,homeX:62.2,homeY:58.0,
      face:'down',walk:0,running:false,talkTimer:0,
      waypoints:[{x:62.2,y:58.0},{x:65.8,y:58.0},{x:65.8,y:60.8},{x:62.2,y:60.8}],
      wpIdx:0,waitTimer:2.8,
      name:'Forester Bram',
      lines:[
        'Good day! I patrol the northern road between the Central Plaza and the Sacred World Tree.',
        'Look out for Small, Medium, and Large swaying oaks—each yields Oak Logs, and their animated stumps regrow over time.',
        'Cross the South Main Bridge if you are hunting for stone quarries and glowing crystal veins!'
      ]
    };
  }

  getNpcs(){
    return[this.npc,this.anglerNpc,this.femaleNpc,this.maleNpc];
  }

  getRegionAt(x,y){
    if(regionContains(REGIONS[6],x,y))return REGIONS[6];
    if(regionContains(REGIONS[7],x,y))return REGIONS[7];
    return REGIONS.find(r=>r.biome!=='lake'&&regionContains(r,x,y))||null;
  }

  getZoneLabel(x,y){
    const region=this.getRegionAt(x,y);
    if(region)return region.name;
    if(x>=112)return'Azure Eastern Sea';
    if(y>=112)return'Southern Open Sea';
    if(y>78)return'Southern Crystal Bank';
    return'Whispering Woods';
  }

  getRegions(){return REGIONS.map(r=>({...r}));}

  clearOf(x,y,r){
    if(reservedAt(x,y))return false;
    for(const o of this.resources)if(Math.hypot(o.x-x,o.y-y)<r)return false;
    for(const s of this.structs)if(Math.hypot(s.x-x,s.y-y)<(s.clear||2)+r-2)return false;
    if(Math.hypot(x-SPAWN.x,y-SPAWN.y)<3.5)return false;
    for(const n of this.getNpcs()){
      if(Math.hypot(x-n.x,y-n.y)<3.5)return false;
    }
    return true;
  }

  blockedAt(x,y,ignore){
    if(inWater(x,y))return true;
    const gx=Math.floor(x),gy=Math.floor(y);
    for(const s of this.structs){
      if(s===ignore||s.kind!=='building')continue;
      if(gx>=s.footprint.minCol&&gx<=s.footprint.maxCol&&gy>=s.footprint.minRow&&gy<=s.footprint.maxRow)return true;
    }
    if(gx>=0&&gy>=0&&gx<MAP&&gy<MAP&&this.colGrid&&this.resGrid){
      const idx=gy*MAP+gx;
      const statics=this.colGrid[idx];
      for(let i=0;i<statics.length;i++){const c=statics[i];if(distIso({x,y},c)<c.r)return true;}
      const resList=this.resGrid[idx];
      for(let i=0;i<resList.length;i++){const o=resList[i];if(o.kind!=='bush'&&o.charges>0&&distIso({x,y},o)<13)return true;}
    }
    for(const n of this.getNpcs()){
      if(n!==ignore&&distIso({x,y},n)<13)return true;
    }
    return false;
  }

  // Smooth elevation (tiles) at a world position: bilinear sample of elevationLayer so slopes/steps blend over one tile.
  elevAt(x,y){
    const E=this.elevationLayer;
    const cx=Math.max(0,Math.min(MAP-1.001,x)),cy=Math.max(0,Math.min(MAP-1.001,y));
    const x0=Math.floor(cx),y0=Math.floor(cy),fx=cx-x0,fy=cy-y0;
    const a=E[y0*MAP+x0],b=E[y0*MAP+x0+1],c=E[(y0+1)*MAP+x0],d=E[(y0+1)*MAP+x0+1];
    return (a*(1-fx)+b*fx)*(1-fy)+(c*(1-fx)+d*fx)*fy;
  }

  canTraverse(fromX,fromY,toX,toY,ignore){
    if(!Number.isFinite(toX)||!Number.isFinite(toY))return false;
    if(toX<0||toY<0||toX>=MAP||toY>=MAP)return false;
    if(this.blockedAt(toX,toY,ignore))return false;
    const rise=this.elevAt(toX,toY)-this.elevAt(fromX,fromY);
    return rise<=1.0;
  }

  safePointNear(x,y){
    const candidates=[[x,y]];
    for(let r=1;r<=12;r++){
      for(let dy=-r;dy<=r;dy++){
        for(let dx=-r;dx<=r;dx++){
          if(Math.abs(dx)!==r&&Math.abs(dy)!==r)continue;
          candidates.push([x+dx,y+dy]);
        }
      }
    }
    for(const [tx,ty] of candidates){
      if(tx<.7||ty<.7||tx>=MAP-1.7||ty>=MAP-1.7)continue;
      if(!this.blockedAt(tx,ty)){
        return{x:tx,y:ty};
      }
    }
    return{x:SPAWN.x,y:SPAWN.y};
  }

  rebuildSpatialGrids(){
    this.colGrid=Array.from({length:MAP*MAP},()=>[]);
    this.resGrid=Array.from({length:MAP*MAP},()=>[]);
    const addStatic=(gx,gy,cx,cy,rad)=>{
      const x0=Math.max(0,Math.floor(gx-1)),x1=Math.min(MAP-1,Math.ceil(gx+1));
      const y0=Math.max(0,Math.floor(gy-1)),y1=Math.min(MAP-1,Math.ceil(gy+1));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)this.colGrid[y*MAP+x].push({x:cx,y:cy,r:rad});
    };
    for(const o of this.decor)addStatic(o.x,o.y,o.x,o.y,13);
    for(const s of this.structs)for(const c of s.col)addStatic(s.x+c[0],s.y+c[1],s.x+c[0],s.y+c[1],c[2]);
    for(const r of this.resources){
      const x0=Math.max(0,Math.floor(r.x-1)),x1=Math.min(MAP-1,Math.ceil(r.x+1));
      const y0=Math.max(0,Math.floor(r.y-1)),y1=Math.min(MAP-1,Math.ceil(r.y+1));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)this.resGrid[y*MAP+x].push(r);
    }
  }

  buildMinimapCache(){
    const cv=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(MAP,MAP):document.createElement('canvas');
    cv.width=MAP;cv.height=MAP;
    const c=cv.getContext('2d');
    for(let y=0;y<MAP;y++){
      for(let x=0;x<MAP;x++){
        const idx=y*MAP+x,t=this.tileGrid[idx];
        if(!t)continue;
        if(t.type==='water')c.fillStyle=this.waterDepth[idx]===1?'#5ec8e5':'#247ba0';
        else if(t.type==='dirt')c.fillStyle='#a8774a';
        else if(t.type==='stone')c.fillStyle='#78828e';
        else if(t.type==='sand')c.fillStyle='#d9c28a';
        else if(t.type==='grass2')c.fillStyle='#2f6b35';
        else c.fillStyle=(x+y)%2===0?'#4c9441':'#428439';
        c.fillRect(x,y,1,1);
      }
    }
    c.fillStyle='#c47d3b';
    for(const b of BRIDGES)c.fillRect(Math.floor(b.x-b.hw),Math.floor(b.y-b.hh),Math.ceil(b.hw*2),Math.ceil(b.hh*2));
    c.fillStyle='#e2e8f0';
    for(const s of this.structs)if(s.kind==='building')c.fillRect(s.footprint.minCol,s.footprint.minRow,
      s.footprint.maxCol-s.footprint.minCol+1,s.footprint.maxRow-s.footprint.minRow+1);
    c.fillStyle='#1f4d26';
    for(const o of this.resources)if(o.kind==='tree')c.fillRect(Math.round(o.x),Math.round(o.y),1,1);
    this.minimapCache=cv;
  }

  initFarmPlots(){
    this.farmPlots=[];
    const coords=[
      [55.0,61.0],[56.5,61.0],[58.0,61.0],
      [55.0,62.5],[56.5,62.5],[58.0,62.5],
      [55.0,64.0],[56.5,64.0],[58.0,64.0]
    ];
    const initialStates=[
      {soil:'watered',stage:4,grow:0},
      {soil:'watered',stage:3,grow:4},
      {soil:'watered',stage:2,grow:5},
      {soil:'watered',stage:1,grow:6},
      {soil:'plowed',stage:0,grow:0},
      {soil:'empty',stage:0,grow:0},
      {soil:'watered',stage:4,grow:0},
      {soil:'plowed',stage:0,grow:0},
      {soil:'empty',stage:0,grow:0}
    ];
    coords.forEach(([x,y],i)=>{
      const st=initialStates[i];
      this.farmPlots.push({
        id:i,x,y,
        soil:st.soil,
        stage:st.stage,
        grow:st.grow,
        reach:34
      });
    });
  }

  placeScenery(rng,callbacks){
    this.structs=[];this.deer=[];this.animals=[];this.flies=[];
    const add=s=>{
      this.structs.push(s);
      this.decor=this.decor.filter(d=>Math.hypot(d.x-s.x,d.y-s.y)>(s.clear||2));
      return s;
    };

    // House front cells are the measured front-most footprint cells; entry paths meet the north/south roads.
    const addBuilding=(id,fc,fr)=>{
      const meta=CONSTRUCTION.entries[id],{cols,rows}=meta.footprint,door=meta.door;
      const entrance=door?(door.face==='R'?{x:fc+1,y:fr-door.index_from_front}:{x:fc-door.index_from_front,y:fr+1}):null;
      add({
        kind:'building',buildingId:id,frontCell:{col:fc,row:fr},
        footprint:{minCol:fc-cols+1,maxCol:fc,minRow:fr-rows+1,maxRow:fr},
        entrance,x:fc,y:fr,clear:Math.max(cols,rows)+1,col:[]
      });
    };
    addBuilding('H01',58,58);
    addBuilding('H02',70,58);
    addBuilding('H03',58,72);
    addBuilding('H04',70,72);

    // Measured two-cell fence pieces follow isometric grid edges; gaps stay open for existing traversal.
    const fenceLine=(x0,y0,x1,y1,gaps=[])=>{
      const alongX=Math.abs(x1-x0)>=Math.abs(y1-y0),start=alongX?Math.min(x0,x1):Math.min(y0,y1);
      const end=alongX?Math.max(x0,x1):Math.max(y0,y1),fixed=Math.round(alongX?y0:x0);
      const orientation=alongX?'backslash':'slash';
      for(let offset=0;offset+2<=end-start;offset+=2){
        const segmentStart=start+offset,mid=segmentStart+1;
        const gate=gaps.some(([lo,hi])=>mid>=lo&&mid<=hi);
        const i=alongX?Math.round(segmentStart):fixed,j=alongX?fixed:Math.round(segmentStart+2);
        const x=alongX?i+1:i,y=alongX?j:j-1;
        const depthBounds=orientation==='slash'
          ?{minCol:i-.5,maxCol:i-.5,minRow:j-2,maxRow:j-1}
          :{minCol:i,maxCol:i+1,minRow:j-.5,maxRow:j-.5};
        const collider=orientation==='slash'?[[0,-.5,11],[0,.5,11]]:[[-.5,0,11],[.5,0,11]];
        add({
          kind:gate?'fenceGate':'fenceSegment',fenceId:gate?'FW-07':'FW-01',orientation,
          i,j,x,y,depthBounds,clear:.6,col:gate?[]:collider
        });
      }
    };
    const fenceRect=(x0,y0,x1,y1,gaps={})=>{
      fenceLine(x0,y0,x1,y0,gaps.n);fenceLine(x0,y1,x1,y1,gaps.s);
      fenceLine(x0,y0,x0,y1,gaps.w);fenceLine(x1,y0,x1,y1,gaps.e);
    };
    // Farm: wide gate on the plaza (east) side, second opening on the south side.
    fenceRect(FARM.x0,FARM.y0,FARM.x1+.6,FARM.y1,{e:[[61.5,64.2]],s:[[55,57]]});
    // Animal pen west of the farm, gate towards the road.
    fenceRect(49,67,53,71,{n:[[50,52]]});
    // Cottage yards: only the two outer sides are fenced, the plaza-facing sides stay open.
    fenceLine(51.5,52,51.5,59,[[54,56]]);fenceLine(51.5,52,59.5,52,[[55,57]]);
    fenceLine(76.5,52,76.5,59,[[54,56]]);fenceLine(68.5,52,76.5,52,[[71,73]]);
    fenceLine(54.5,68,54.5,75,[]);fenceLine(51.5,75,59.5,75,[[55,57]]);
    fenceLine(76.5,68,76.5,75,[]);fenceLine(68.5,75,76.5,75,[[71,73]]);

    // Central Campfire Crafting Hub (animated campfire sheet)
    add({kind:'campfire',x:CAMPFIRE.x,y:CAMPFIRE.y,clear:1.2,col:[[0,0,16]],prompt:'Craft at campfire',reach:48,onUse:callbacks.openCraft});
    this.flies.push({x:65.0,y:61.4});

    // Northern Sacred Grove — Giant World Tree & Ancient Shrine
    add({kind:'world_tree',x:64,y:25.5,still:'tree_ancient',scale:1.25,shadow:66,clear:4.5,col:grid(3,24)});
    add({kind:'shrine',x:64,y:31,still:'shrine',scale:1,shadow:34,clear:3.0,col:[[0,0,18]],prompt:'Examine shrine',promptFn:callbacks.shrinePrompt,onUse:callbacks.shrineUse,reach:54,idx:0,
      lines:[
        'The crystal hums beneath the towering World Tree. Ancient roots coil around the stone altar.',
        'Faint emerald sparks drift upward, resonating with the waters of the East and West lakes.',
        'Bring crystals from the southern bank and rare fish from the lakes to awaken the Shrine.'
      ]
    });
    this.flies.push({x:64,y:30},{x:62,y:27},{x:66,y:27});

    // Flanking Guardian Trees
    add({kind:'ancient',x:56,y:28.5,still:'tree_ancient',scale:1,shadow:48,clear:3,col:[[0,0,18]]});
    add({kind:'ancient',x:72,y:28.5,still:'tree_ancient',scale:1,shadow:48,clear:3,col:[[0,0,18]]});
    add({kind:'ancient',x:30,y:34,still:'tree_ancient',shadow:44,clear:3,col:[[0,0,18]]});
    add({kind:'ancient',x:98,y:34,still:'tree_ancient',shadow:44,clear:3,col:[[0,0,18]]});

    // Scenic Rock Clusters
    for(let i=0,n=0;i<260&&n<14;i++){
      const x=6+rng()*(MAP-12),y=6+rng()*(MAP-12);
      if(this.clearOf(x,y,3.2)&&this.decor.every(d=>Math.hypot(d.x-x,d.y-y)>2.5)){
        add({kind:'rocks',x,y,still:'rock_cluster',shadow:22,clear:2.5,col:[[0,0,15]],flip:rng()<.5});
        n++;
      }
    }

    // Forest Deer Herds
    const deerHomes=[[50,46],[78,46],[48,88],[80,88],[36,40],[92,40]];
    deerHomes.forEach(([hx,hy],n)=>{
      this.deer.push({x:hx,y:hy,hx,hy,species:'deer',hp:45,maxHp:45,dead:false,respawn:0,hitT:0,hpShowT:0,fleeT:0,state:'idle',timer:1+rng()*3,tx:hx,ty:hy,flip:false,id:n,rng:randGen(SEED+77+n)});
    });

    // Land fauna are spread evenly across four forest sectors; only boars are hostile.
    const landSectors=[
      {x0:21,x1:51,y0:22,y1:50}, {x0:77,x1:107,y0:22,y1:50},
      {x0:21,x1:51,y0:78,y1:107}, {x0:77,x1:107,y0:78,y1:107}
    ];
    let animalId=0;const faunaPlaced=[];
    const freeFaunaSpot=(x0,x1,y0,y1,minD)=>{
      for(let tries=0;tries<500;tries++){
        const x=x0+Math.floor(rng()*(x1-x0)),y=y0+Math.floor(rng()*(y1-y0));
        if(!this.clearOf(x,y,minD))continue;
        if(faunaPlaced.some(q=>Math.hypot(q.x-x,q.y-y)<minD))continue;
        const pt={x,y};faunaPlaced.push(pt);return pt;
      }
      return null;
    };
    const ANIMAL_HP={boar:60,rabbit:14,fox:30,chicken:12};
    const mkAnimal=(pt,species,hostile)=>({...pt,id:animalId++,species,hostile,hp:ANIMAL_HP[species]||20,maxHp:ANIMAL_HP[species]||20,
      dead:false,respawn:0,hitT:0,hpShowT:0,fleeT:0,aggroT:0,state:'idle',timer:1+rng()*4,
      tx:pt.x,ty:pt.y,homeX:pt.x,homeY:pt.y,flip:false,attackCd:rng()*.5,attackT:0,
      vx:(rng()-.5)*.5,vy:(rng()-.5)*.5,rng:randGen(SEED+9100+animalId)});
    // Land fauna spawn in natural groups: one anchor per group, members stay within ~2 tiles of it.
    const addLandAnimal=(species,sectorIndex,count,hostile=false)=>{
      const z=landSectors[sectorIndex];
      const anchor=freeFaunaSpot(z.x0,z.x1,z.y0,z.y1,hostile?5.5:2.8);
      if(!anchor)return;
      this.animals.push(mkAnimal(anchor,species,hostile));
      for(let k=1;k<count;k++){
        for(let t=0;t<30;t++){
          const a=rng()*Math.PI*2,r=1+rng()*1.2,x=Math.round(anchor.x+Math.cos(a)*r),y=Math.round(anchor.y+Math.sin(a)*r);
          if(!this.clearOf(x,y,.9)||faunaPlaced.some(q=>Math.hypot(q.x-x,q.y-y)<.9))continue;
          const pt={x,y};faunaPlaced.push(pt);this.animals.push(mkAnimal(pt,species,hostile));break;
        }
      }
    };
    // Four solitary boars: one per forest sector, never a clustered pack.
    landSectors.forEach((_,i)=>addLandAnimal('boar',i,1,true));
    landSectors.forEach((_,i)=>addLandAnimal('rabbit',i,3));
    landSectors.forEach((_,i)=>addLandAnimal('fox',i,1));
    landSectors.forEach((_,i)=>addLandAnimal('chicken',i,2));
    // Two hens live inside the animal pen next to the farm.
    this.animals.push(
      {...mkAnimal({x:50.5,y:69.0},'chicken',false),pen:true},
      {...mkAnimal({x:51.8,y:69.6},'chicken',false),pen:true}
    );

    // Fish spawn only on water tiles, balanced between the west and east lakes.
    const fishKinds=['fish_green','fish_blue','fish_silver','fish_gold','aquatic_01','aquatic_02'];
    let fishId=0;
    for(let lake=0;lake<2;lake++){
      const cx=lake===0?35:93,cy=64;
      let made=0,tries=0;
      while(made<10&&tries++<1200){
        const a=rng()*Math.PI*2,rad=Math.sqrt(rng())*7.7;
        const fx=cx+Math.cos(a)*rad,fy=cy+Math.sin(a)*rad*1.05;
        if(!inWater(fx,fy))continue;
        const kind=fishKinds[(made+lake*3)%fishKinds.length];
        this.animals.push({id:animalId++,species:kind,x:fx,y:fy,state:'swim',flip:rng()<.5,
          vx:(rng()-.5)*.55,vy:(rng()-.5)*.35,timer:2+rng()*4,rng:randGen(SEED+12000+fishId++)});
        made++;
      }
    }

    const b=this.resources.find(r=>r.kind==='bush');
    if(b)this.flies.push({x:b.x,y:b.y});
  }

  build(callbacks){
    this.world=[];
    this.resources=[];
    this.decor=[];
    this.tileGrid=new Array(MAP*MAP);
    this.waterDepth=new Uint8Array(MAP*MAP);

    // Reset NPC patrol starting points cleanly
    Object.assign(this.npc,{x:this.npc.homeX,y:this.npc.homeY,face:'down',walk:0,talking:false,state:'idle',timer:2.2,tx:this.npc.homeX,ty:this.npc.homeY,stuck:0});
    Object.assign(this.femaleNpc,{x:59.2,y:61.2,face:'left',walk:0,running:false,talkTimer:0,wpIdx:0,waitTimer:2.5});
    Object.assign(this.maleNpc,{x:62.2,y:58.0,face:'down',walk:0,running:false,talkTimer:0,wpIdx:0,waitTimer:2.8});

    this.groundLayer.fill(0);this.elevationLayer.fill(0);this.bridgeLayer.fill(0);this.biomeLayer.fill(0);
    const CODE=TERRAIN_IDS;
    const nearWaterRing=(x,y)=>{
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
        if(Math.hypot(dx,dy)<=1.5&&isLakeOrRiver(x+dx,y+dy))return true;
      }
      return false;
    };
    for(let y=0;y<MAP;y++){
      for(let x=0;x<MAP;x++){
        // Terrain is built from large smooth patches (value-noise), never from a per-tile hash.
        const forestWest=regionContains(REGIONS[0],x,y),meadowEast=regionContains(REGIONS[1],x,y);
        const quarryWest=regionContains(REGIONS[2],x,y),highlandsEast=regionContains(REGIONS[3],x,y);
        const inNorthGrove=forestWest||meadowEast;
        const inSouthQuarry=quarryWest||highlandsEast;
        let type='grass';
        const biomeRegion=this.getRegionAt(x,y),biomeIndex=biomeRegion?REGIONS.indexOf(biomeRegion)+1:0;
        if(forestWest){
          const shade=vnoise(x,y,7,11),roots=vnoise(x,y,4,25);
          if(shade>.43)type='grass2';
          else if(roots>.83)type='mud';
        }else if(meadowEast){
          const bloom=vnoise(x,y,9,12),dry=vnoise(x,y,5,26);
          if(dry>.64)type='straw';
          else if(bloom>.63)type=vnoise(x,y,4,22)>.56?'dirt':'grass2';
        }else if(quarryWest){
          const rock=vnoise(x,y,7,13),loose=vnoise(x,y,4,27);
          if(rock>.39)type=loose>.55?'gravel':'stone';
          else if(loose>.82)type='dirt';
          const soilBand=Math.hypot((x-38)*.9,y-94);
          if(soilBand>4.5&&soilBand<7.5&&vnoise(x,y,3,55)>.56)type='dirt';
        }else if(highlandsEast){
          const rock=vnoise(x,y,8,14),loose=vnoise(x,y,5,28);
          if(rock>.40)type=loose>.62?'gravel':'stone';
          else if(loose>.84)type='grass2';
        }else if(biomeRegion&&biomeRegion.id==='world_tree'&&vnoise(x,y,5,29)>.87){
          type='mud';
        }
        else if(inNorthGrove&&vnoise(x,y,12,1)>0.52)type='grass2';
        else if(inSouthQuarry&&vnoise(x,y,10,2)>0.6)type='stone';

        const inPlaza=x>=PLAZA.x0&&x<=PLAZA.x1&&y>=PLAZA.y0&&y<=PLAZA.y1;
        const onNorthRoad=x===64&&y>=31&&y<=59;
        const onSouthRoad=x===64&&y>=69&&y<=100;
        const onEastWestRoad=y===64&&x>=40&&x<=88;
        const onBrookRoad=y===47&&x>=83&&x<=93;
        const onShrineCourt=Math.hypot(x-64,y-29)<=6.2;
        // Door-aligned trails route around measured footprints and join the north/south roads.
        const onHouseTrail=(y===57&&x>=59&&x<=64)||(y===58&&x>=59&&x<=67)||
          (y===53&&x>=64&&x<=71)||
          (x===71&&(y===54||y===55))||(y===71&&x>=59&&x<=64)||
          (y===69&&x>=59&&x<=66)||(y===73&&x>=64&&x<=68)||
          (x===64&&(y===70||y===72));
        const inFarmYard=x>=FARM.x0&&x<=FARM.x1&&y>=FARM.y0&&y<=FARM.y1;

        let pathKind=null;
        if(onNorthRoad||onSouthRoad||onEastWestRoad||onBrookRoad||onHouseTrail)pathKind='mainRoad';
        if(inFarmYard)pathKind='farmSoil';
        if(onBridge(x,y))pathKind='bridge';
        if(onNorthRoad||onSouthRoad||onEastWestRoad||onBrookRoad||onHouseTrail||inFarmYard||onBridge(x,y))type='dirt';
        if(inPlaza||onShrineCourt){type='stone';pathKind=inPlaza?'villagePlaza':'sanctuaryCourt';}
        if((type==='grass'||type==='grass2')&&!isLakeOrRiver(x,y)&&nearWaterRing(x,y))type='sand'; // one-tile beach ring = soft shore transition
        if(onBridge(x,y))type='dirt';
        const waterKind=waterKindAt(x,y);
        if(waterKind)type='water';

        const t={id:y*MAP+x,x,y,type,terrainId:CODE[type],biome:biomeIndex,waterKind,pathKind,pathMask:0};
        this.world.push(t);
        this.tileGrid[y*MAP+x]=t;
        this.groundLayer[y*MAP+x]=CODE[type];
        this.biomeLayer[y*MAP+x]=biomeIndex;
        const bi=BRIDGES.findIndex(br=>Math.abs(x-br.x)<=br.hw&&Math.abs(y-br.y)<=br.hh);
        if(bi>=0)this.bridgeLayer[y*MAP+x]=bi+1;
        if(x>=SHRINE_PLATEAU.x0&&x<=SHRINE_PLATEAU.x1&&y>=SHRINE_PLATEAU.y0&&y<=SHRINE_PLATEAU.y1){
          this.elevationLayer[y*MAP+x]=SHRINE_PLATEAU.level;
        }else if(quarryWest||highlandsEast){
          const cx=quarryWest?38:92,cy=quarryWest?94:95;
          const d=Math.hypot((x-cx)*.9,y-cy);
          const rough=vnoise(x,y,8,quarryWest?31:32);
          const rim=vnoise(x,y,5,quarryWest?41:42);
          const summit=4.4+(rim-.5)*1.4,foothill=8.1+(rim-.5)*2.2;
          this.elevationLayer[y*MAP+x]=d<summit&&rough>.3?2:d<foothill&&rough>.34?1:0;
        }else if(forestWest){
          const d=Math.hypot((x-35)*.92,y-36),rough=vnoise(x,y,5,51);
          if(d<6.4&&rough>.42)this.elevationLayer[y*MAP+x]=1;
        }else if(meadowEast){
          const d=Math.hypot((x-94)*.92,y-36),rough=vnoise(x,y,6,52);
          if(d<7.2&&rough>.48)this.elevationLayer[y*MAP+x]=1;
        }else if(type==='sand'&&nearWaterRing(x,y)&&vnoise(x,y,3,53)>.66){
          this.elevationLayer[y*MAP+x]=1;
        }
      }
    }

    for(const t of this.world){
      if(!t.pathKind)continue;
      let mask=0;
      for(const [dx,dy,bit] of [[0,-1,1],[1,0,2],[0,1,4],[-1,0,8]]){
        const nx=t.x+dx,ny=t.y+dy;
        if(nx<0||ny<0||nx>=MAP||ny>=MAP)continue;
        const neighbor=this.tileGrid[ny*MAP+nx];
        if(neighbor&&PATH_KINDS.has(neighbor.pathKind))mask|=bit;
      }
      t.pathMask=mask;
    }

    for(let y=0;y<MAP;y++){
      for(let x=0;x<MAP;x++){
        if(this.tileGrid[y*MAP+x].type!=='water'){this.waterDepth[y*MAP+x]=0;continue;}
        let nearLand=false;
        for(let dy=-1;dy<=1;dy++){
          for(let dx=-1;dx<=1;dx++){
            const nx=x+dx,ny=y+dy;
            if(nx>=0&&ny>=0&&nx<MAP&&ny<MAP&&this.tileGrid[ny*MAP+nx].type!=='water'){
              nearLand=true;break;
            }
          }
          if(nearLand)break;
        }
        this.waterDepth[y*MAP+x]=nearLand?1:2;
      }
    }

    const rng=randGen(SEED),placed=[];
    const farFromAll=(x,y,minD)=>{
      if(reservedAt(x,y))return false;
      if(Math.hypot(x-SPAWN.x,y-SPAWN.y)<4)return false;
      for(const n of this.getNpcs()){
        if(Math.hypot(x-n.x,y-n.y)<3.8)return false;
      }
      for(const p of placed)if(Math.hypot(p.x-x,p.y-y)<minD)return false;
      return true;
    };
    const freeInZone=(xMin,xMax,yMin,yMax,minD=3.6)=>{
      for(let i=0;i<400;i++){
        const x=xMin+Math.floor(rng()*(xMax-xMin));
        const y=yMin+Math.floor(rng()*(yMax-yMin));
        if(!farFromAll(x,y,minD))continue;
        const pt={x,y};placed.push(pt);return pt;
      }
      return null;
    };

    // Natural clusters: resources are grouped around a few cluster centres with open clearings between them
    // (cluster ring radius >= 1.8 keeps a walkable glade in the middle; centres are >= 11 tiles apart).
    const cluster=(zone,wantCenters,total,minRing,maxRing,minD,make)=>{
      const [xMin,xMax,yMin,yMax]=zone,centres=[];
      for(let i=0;i<120&&centres.length<wantCenters;i++){
        const cx=xMin+3+rng()*(xMax-xMin-6),cy=yMin+3+rng()*(yMax-yMin-6);
        if(reservedAt(cx,cy))continue;
        if(centres.some(c=>Math.hypot(c.x-cx,c.y-cy)<11))continue;
        centres.push({x:cx,y:cy});
      }
      let n=0;const per=Math.ceil(total/Math.max(1,centres.length));
      for(const c of centres){
        for(let k=0;k<per&&n<total;k++){
          for(let tries=0;tries<40;tries++){
            const a=rng()*Math.PI*2,r=minRing+rng()*(maxRing-minRing);
            const x=Math.round(c.x+Math.cos(a)*r),y=Math.round(c.y+Math.sin(a)*r);
            if(x<xMin||x>xMax||y<yMin||y>yMax)continue;
            if(!farFromAll(x,y,minD))continue;
            placed.push({x,y});make({x,y},n++);break;
          }
        }
      }
    };
    const mkTree=(off)=>(p,i)=>this.resources.push({...p,kind:'tree',variant:(i+off)%3,charges:3,max:3,respawn:0,action:1.5,collider:8});
    const mkPineTree=(p,i)=>this.resources.push({...p,kind:'tree',variant:i%4===0?1:0,charges:3,max:3,respawn:0,action:1.5,collider:8});
    const mkMeadowTree=(p,i)=>this.resources.push({...p,kind:'tree',variant:i%3===0?2:1,charges:3,max:3,respawn:0,action:1.5,collider:8});
    const oreTypes=['stone','coal','copper','iron','gold'];
    const mkRock=(p,i)=>this.resources.push({...p,kind:'rock',mineral:oreTypes[i%oreTypes.length],charges:3,max:3,respawn:0,action:2,collider:8});
    // Misty Pinewood and Sunflower Meadow use their matching measured tree sheets.
    cluster([22,52,24,50],4,18,1.8,4.4,3.0,mkPineTree);
    cluster([76,106,24,52],4,18,1.8,4.4,3.0,mkMeadowTree);
    // South quarries: rocks in outcrop clusters
    cluster([24,54,85,104],3,12,1.6,3.6,3.0,mkRock);
    cluster([74,104,85,104],3,12,1.6,3.6,3.0,mkRock);
    // Berry bushes: small thickets of 3
    cluster([26,102,28,98],8,24,1.3,2.6,2.0,(p)=>this.resources.push({...p,kind:'bush',charges:2,max:2,respawn:0,action:1,collider:0}));

    // Region-specific resource pockets use existing renderable resource types.
    cluster([23,49,24,49],3,12,2.0,4.8,3.2,mkPineTree);
    cluster([79,105,24,49],3,10,1.8,4.0,2.8,mkMeadowTree);
    cluster([80,104,26,48],3,9,1.2,2.5,1.9,(p)=>this.resources.push({...p,kind:'bush',charges:2,max:2,respawn:0,action:1,collider:0}));
    cluster([24,52,86,104],3,14,1.5,3.8,2.8,mkRock);
    const highlandCrystals=[[81,87],[87,95],[96,88],[102,99],[91,103],[79,101]];
    for(const [x,y] of highlandCrystals){
      if(!reservedAt(x,y)&&this.resources.every(r=>Math.hypot(r.x-x,r.y-y)>1.5))
        this.resources.push({x,y,kind:'crystal',charges:3,max:3,respawn:0,action:3,collider:8});
    }
    // Perimeter scenic trees hug the outer border of the map instead of sprinkling the playable area
    cluster([18,110,19,30],3,8,1.8,4.2,3.2,(p,i)=>this.decor.push({...p,kind:'tree',variant:i%3}));
    cluster([18,110,98,109],3,8,1.8,4.2,3.2,(p,i)=>this.decor.push({...p,kind:'tree',variant:(i+1)%3}));
    cluster([18,28,30,98],3,7,1.8,4.2,3.2,(p,i)=>this.decor.push({...p,kind:'tree',variant:(i+2)%3}));
    cluster([100,110,30,98],3,7,1.8,4.2,3.2,(p,i)=>this.decor.push({...p,kind:'tree',variant:i%3}));

    // World flora from plant_and_shrub_variants_sheet.webp (measured static crops).
    const floraTypes=['flora_fern_small','flora_fern_large','flora_yellow_flower','flora_purple_flower','flora_wildflowers','flora_mushroom_red','flora_mushroom_brown','flora_mushroom_glow'];
    for(let i=0;i<72;i++){
      const p=freeInZone(20,108,21,108,1.7);
      if(p)this.decor.push({...p,kind:'flora',flora:floraTypes[i%floraTypes.length],scale:i%9===0?1.05:1,flip:(i&1)===1});
    }

    const themedFlora=[
      {box:[22,50,23,50],types:['flora_fern_large','flora_mushroom_glow','flora_mushroom_brown'],count:22},
      {box:[78,106,23,50],types:['flora_yellow_flower','flora_wildflowers','flora_purple_flower'],count:30},
      {box:[23,53,83,106],types:['flora_mushroom_brown','flora_fern_small'],count:16},
      {box:[75,105,83,106],types:['flora_mushroom_glow','flora_purple_flower'],count:18}
    ];
    for(const theme of themedFlora){
      for(let i=0;i<theme.count;i++){
        const [x0,x1,y0,y1]=theme.box,p=freeInZone(x0,x1,y0,y1,1.8);
        if(p)this.decor.push({...p,kind:'flora',flora:theme.types[i%theme.types.length],scale:i%7===0?1.08:1,flip:(i&1)===1});
      }
    }

    // Crystal Ore Veins (South Crystal Bank & Northern Foothills)
    const crystalSpots=[
      [57,86],[71,86],[61,91],[67,93],[51,89],[77,89],
      [53,36],[75,36],[47,32],[81,32]
    ];
    for(const [tx,ty] of crystalSpots){
      if(!reservedAt(tx,ty)){
        this.resources.push({x:tx,y:ty,kind:'crystal',charges:3,max:3,respawn:0,action:3,collider:8});
        this.decor=this.decor.filter(d=>Math.hypot(d.x-tx,d.y-ty)>3.0);
      }
    }

    this.waterTiles=this.world.filter(t=>t.type==='water');
    this.world.sort((a,b)=>(a.x+a.y)-(b.x+b.y));
    this.initFarmPlots();
    this.placeScenery(rng,callbacks);
    this.rebuildSpatialGrids();
    this.buildMinimapCache();
  }

  updatePatrolNpc(n,dt,player){
    if(n.talkTimer>0){
      n.talkTimer=Math.max(0,n.talkTimer-dt);
      n.walk=0;
      const dx=player.x-n.x,dy=player.y-n.y;
      const sx=(dx-dy),sy=(dx+dy);
      if(Math.abs(sy)>Math.abs(sx))n.face=sy<0?'up':'down';
      else n.face=sx<0?'left':'right';
      return;
    }

    if(n.waitTimer>0){
      n.waitTimer-=dt;
      n.walk=0;
      return;
    }

    const wp=n.waypoints[n.wpIdx];
    const dx=wp.x-n.x,dy=wp.y-n.y,dist=Math.hypot(dx,dy);
    if(dist<0.18){
      n.x=wp.x;n.y=wp.y;
      n.walk=0;
      n.waitTimer=2.4+(n.wpIdx%2)*1.1;
      n.wpIdx=(n.wpIdx+1)%n.waypoints.length;
      return;
    }

    const spd=1.35*dt;
    const nx=n.x+(dx/dist)*spd,ny=n.y+(dy/dist)*spd;
    if(distIso({x:nx,y:ny},player)<20){
      n.walk=0;
      return;
    }
    if(!this.canTraverse(n.x,n.y,nx,ny,n)){
      n.waitTimer=.35;
      n.walk=0;
      n.wpIdx=(n.wpIdx+1)%n.waypoints.length;
      return;
    }
    n.x=nx;n.y=ny;
    n.walk+=dt;

    const sx=(dx-dy),sy=(dx+dy);
    if(Math.abs(sy)>Math.abs(sx))n.face=sy<0?'up':'down';
    else n.face=sx<0?'left':'right';
  }

  // Elder Moss: idle <-> patrol state machine inside MOSS_PATROL (plaza). Picks only valid, clear, water-free targets,
  // yields to the player, and freezes + turns to face the player while a dialogue/quest talk is active.
  updateElderMoss(dt,player){
    const n=this.npc,P=MOSS_PATROL;
    const faceToward=(tx,ty)=>{const dx=tx-n.x,dy=ty-n.y,sx=(dx-dy)*32,sy=(dx+dy)*16;n.face=Math.abs(sy)>Math.abs(sx)?(sy<0?'up':'down'):(sx<0?'left':'right');};
    if(n.talking){n.walk=0;n.state='talk';faceToward(player.x,player.y);return;}
    if(n.state==='talk'){n.state='idle';n.timer=1.5+n.rng()*1.5;}
    if(n.state==='idle'){
      n.walk=0;n.timer-=dt;
      if(n.timer>0)return;
      for(let i=0;i<14;i++){
        const tx=P.x0+n.rng()*(P.x1-P.x0),ty=P.y0+n.rng()*(P.y1-P.y0);
        if(Math.hypot(tx-n.x,ty-n.y)<1.2||Math.hypot(tx-CAMPFIRE.x,ty-CAMPFIRE.y)<1.9)continue;
        if(this.blockedAt(tx,ty,n)||distIso({x:tx,y:ty},player)<44)continue;
        let clear=true;const L=Math.hypot(tx-n.x,ty-n.y),steps=Math.ceil(L/.35);
        for(let k=1;k<=steps;k++){
          const px=n.x+(tx-n.x)*k/steps,py=n.y+(ty-n.y)*k/steps;
          if(this.blockedAt(px,py,n)||Math.hypot(px-CAMPFIRE.x,py-CAMPFIRE.y)<1.5){clear=false;break;}
        }
        if(!clear)continue;
        n.tx=tx;n.ty=ty;n.state='walk';n.timer=12;n.stuck=0;faceToward(tx,ty);return;
      }
      n.timer=1+n.rng()*1.5; // no valid target this time, retry soon
      return;
    }
    // walk
    n.timer-=dt;
    const dx=n.tx-n.x,dy=n.ty-n.y,l=Math.hypot(dx,dy);
    if(l<.12||n.timer<=0){n.state='idle';n.walk=0;n.timer=2.5+n.rng()*3.5;return;}
    const step=Math.min(l,.85*dt),nx=n.x+dx/l*step,ny=n.y+dy/l*step;
    if(this.blockedAt(nx,ny,n)||distIso({x:nx,y:ny},player)<24){
      n.walk=0;n.stuck+=dt;if(n.stuck>1.6){n.state='idle';n.timer=1.5;}return;
    }
    if(!this.canTraverse(n.x,n.y,nx,ny,n)){
      n.walk=0;n.stuck+=dt;if(n.stuck>1.6){n.state='idle';n.timer=1.5;}return;
    }
    n.stuck=0;n.x=nx;n.y=ny;n.walk+=dt;faceToward(n.tx,n.ty);
  }

  // ---- Combat helpers (used by the ATK button) ----
  attackableTargets(){
    const out=[];
    for(const a of this.animals)if(a.maxHp&&!a.dead)out.push(a);
    for(const d of this.deer)if(!d.dead)out.push(d);
    return out;
  }
  // fsx,fsy: unit SCREEN-space facing vector. Anything within 26px is always hit (point-blank); otherwise it must sit inside the facing cone.
  findAttackTarget(px,py,fsx,fsy,range,minDot){
    let best=null,bd=Infinity;
    for(const t of this.attackableTargets()){
      const s=iso(t.x-px,t.y-py),d=Math.hypot(s.x,s.y);
      if(d>range)continue;
      const dot=d<1?1:(s.x*fsx+s.y*fsy)/d;
      if(d>26&&dot<minDot)continue;
      if(d<bd){bd=d;best=t;}
    }
    return best;
  }
  damageTarget(t,dmg,fromX,fromY){
    t.hp=Math.max(0,t.hp-dmg);t.hitT=.24;t.hpShowT=3;
    const dx=t.x-fromX,dy=t.y-fromY,l=Math.max(.001,Math.hypot(dx,dy)),nx=t.x+dx/l*.4,ny=t.y+dy/l*.4;
    const penSafe=!t.pen||(nx>=49&&nx<=53&&ny>=67&&ny<=71&&!inWater(nx,ny));
    if(penSafe&&!this.blockedAt(nx,ny)){t.x=nx;t.y=ny;}
    if(t.species==='boar')t.aggroT=8;else t.fleeT=2.5;
    if(t.hp<=0){t.dead=true;t.respawn=45;return true;}
    return false;
  }

  update(dt,player,onPlayerDamage){
    for(const r of this.resources){
      if(r.charges===0&&r.respawn>0){
        r.respawn-=dt;
        if(r.respawn<=0){r.charges=r.max;r.respawn=0;}
      }
    }
    for(const fp of this.farmPlots){
      if(fp.soil==='watered'&&fp.stage>=1&&fp.stage<4){
        fp.grow+=dt;
        if(fp.grow>=8.0){fp.grow=0;fp.stage++;}
      }
    }
    this.updateElderMoss(dt,player);
    this.updatePatrolNpc(this.femaleNpc,dt,player);
    this.updatePatrolNpc(this.maleNpc,dt,player);

    for(const a of this.animals){
      if(a.dead){a.respawn-=dt;if(a.respawn<=0){a.dead=false;a.hp=a.maxHp;a.x=a.homeX;a.y=a.homeY;a.state='idle';a.timer=1;a.aggroT=0;a.fleeT=0;}continue;}
      if(a.hitT>0)a.hitT=Math.max(0,a.hitT-dt);
      if(a.hpShowT>0)a.hpShowT=Math.max(0,a.hpShowT-dt);
      if(a.fleeT>0)a.fleeT=Math.max(0,a.fleeT-dt);
      if(a.aggroT>0)a.aggroT=Math.max(0,a.aggroT-dt);
      a.timer-=dt;
      if(a.attackCd>0)a.attackCd=Math.max(0,a.attackCd-dt);
      if(a.attackT>0)a.attackT=Math.max(0,a.attackT-dt);
      if(a.species==='boar'){
        // A boar acquires the player only inside a 2x2-tile square (±2 tiles on each axis).
        const inAggro=(Math.abs(player.x-a.x)<=2&&Math.abs(player.y-a.y)<=2)||a.aggroT>0;
        const dx=player.x-a.x,dy=player.y-a.y,dist=Math.hypot(dx,dy);
        if(inAggro&&a.attackT<=0){
          if(dist<=.78){
            if(a.state!=='attack')a.attackT=.42;
            a.state='attack';
            if(a.attackCd<=0){a.attackCd=1.45;if(typeof onPlayerDamage==='function')onPlayerDamage(8,'Wild boar');}
          }else{
            a.state='charge';
            const step=1.65*dt,nx=a.x+dx/Math.max(.001,dist)*step,ny=a.y+dy/Math.max(.001,dist)*step;
            if(!this.blockedAt(nx,ny)){a.x=nx;a.y=ny;a.flip=(dx-dy)<0;}
          }
        }else if(!inAggro&&a.state!=='attack'){
          if(a.state==='charge'){a.state='idle';a.timer=1.2;}
          if(a.state==='idle'&&a.timer<=0){
            const r=a.rng,ang=r()*Math.PI*2,rad=1+r()*2;
            a.tx=Math.max(5,Math.min(MAP-5,a.homeX+Math.cos(ang)*rad));
            a.ty=Math.max(5,Math.min(MAP-5,a.homeY+Math.sin(ang)*rad));a.state='walk';a.timer=5;
          }
          if(a.state==='walk'){
            const wx=a.tx-a.x,wy=a.ty-a.y,wl=Math.hypot(wx,wy);
            if(wl<.15||a.timer<=0){a.state='idle';a.timer=2+a.rng()*3;}
            else{const nx=a.x+wx/wl*.55*dt,ny=a.y+wy/wl*.55*dt;if(!this.blockedAt(nx,ny)){a.x=nx;a.y=ny;a.flip=(wx-wy)<0;}}
          }
        }
        if(a.state==='attack'&&a.attackT<=0)a.state='idle';
      }else if(a.species.startsWith('fish_')||a.species.startsWith('aquatic_')){
        // Aquatic fauna are constrained to water on every simulation step.
        if(a.timer<=0){a.timer=2+a.rng()*4;a.vx=(a.rng()-.5)*.7;a.vy=(a.rng()-.5)*.45;}
        let nx=a.x+a.vx*dt,ny=a.y+a.vy*dt;
        if(!inWater(nx,ny)){a.vx=-a.vx;a.vy=-a.vy;nx=a.x+a.vx*dt;ny=a.y+a.vy*dt;}
        if(inWater(nx,ny)){a.x=nx;a.y=ny;}
        a.flip=a.vx<0;
      }else{
        // Peaceful wildlife state machine: idle -> look -> walk; close approach -> run away.
        const penClear=(tx,ty)=>!a.pen||(tx>=49&&tx<=53&&ty>=67&&ty<=71&&!inWater(tx,ty));
        const pdx=a.x-player.x,pdy=a.y-player.y,near=(Math.abs(pdx)<=2.5&&Math.abs(pdy)<=2.5)||a.fleeT>0;
        if(near){
          const l=Math.max(.001,Math.hypot(pdx,pdy)),nx=a.x+pdx/l*1.05*dt,ny=a.y+pdy/l*1.05*dt;
          if(penClear(nx,ny)&&!this.blockedAt(nx,ny)){a.x=nx;a.y=ny;a.flip=(pdx-pdy)<0;}
          a.state='run';a.timer=.65;
        }else if(a.state==='run'){
          a.state='idle';a.timer=1.2+a.rng()*1.2;
        }else if(a.state==='idle'){
          if(a.timer<=0){a.state='look';a.timer=.55+a.rng()*.9;}
        }else if(a.state==='look'){
          if(a.timer<=0){
            if(a.rng()<.28){a.state='idle';a.timer=1.5+a.rng()*2.5;}
            else{
              const r=a.rng,ang=r()*Math.PI*2,rad=.6+r()*2.2;
              let tx=a.homeX+Math.cos(ang)*rad,ty=a.homeY+Math.sin(ang)*rad;
              if(a.pen){tx=Math.max(49.5,Math.min(52.5,tx));ty=Math.max(67.5,Math.min(70.5,ty));}
              a.tx=tx;a.ty=ty;a.timer=2.5+r()*3.5;a.state='walk';
            }
          }
        }else if(a.state==='walk'){
          const dx=a.tx-a.x,dy=a.ty-a.y,l=Math.hypot(dx,dy);
          if(l<.12||a.timer<=0){a.state='idle';a.timer=1.5+a.rng()*3;}
          else{const nx=a.x+dx/l*.48*dt,ny=a.y+dy/l*.48*dt;if(penClear(nx,ny)&&!this.blockedAt(nx,ny)){a.x=nx;a.y=ny;a.flip=(dx-dy)<0;}}
        }
      }
    }

    for(const d of this.deer){
      if(d.dead){d.respawn-=dt;if(d.respawn<=0){d.dead=false;d.hp=d.maxHp;d.x=d.hx;d.y=d.hy;d.state='idle';d.timer=1;d.fleeT=0;}continue;}
      if(d.hitT>0)d.hitT=Math.max(0,d.hitT-dt);
      if(d.hpShowT>0)d.hpShowT=Math.max(0,d.hpShowT-dt);
      if(d.fleeT>0)d.fleeT=Math.max(0,d.fleeT-dt);
      d.timer-=dt;
      const pdx=d.x-player.x,pdy=d.y-player.y,near=(Math.abs(pdx)<=3&&Math.abs(pdy)<=3)||d.fleeT>0;
      if(near){
        const l=Math.max(.001,Math.hypot(pdx,pdy)),nx=d.x+pdx/l*1.35*dt,ny=d.y+pdy/l*1.35*dt;
        if(!this.blockedAt(nx,ny)){d.x=nx;d.y=ny;d.flip=(pdx-pdy)<0;}
        d.state='run';d.timer=.8;
      }else if(d.state==='run'){
        d.state='idle';d.timer=1.4+d.rng()*1.5;
      }else if(d.state==='idle'&&d.timer<=0){
        d.state='look';d.timer=.7+d.rng()*1.0;
      }else if(d.state==='look'&&d.timer<=0){
        const r=d.rng,a=r()*6.283,m=1+r()*3.0;
        d.tx=Math.max(4,Math.min(MAP-4,d.hx+Math.cos(a)*m));
        d.ty=Math.max(4,Math.min(MAP-4,d.hy+Math.sin(a)*m));d.state='walk';d.timer=5+r()*3;
      }else if(d.state==='walk'){
        const dx=d.tx-d.x,dy=d.ty-d.y,l=Math.hypot(dx,dy);
        if(l<.12||d.timer<=0){d.state='idle';d.timer=2+d.rng()*4;continue;}
        const nx=d.x+dx/l*.9*dt,ny=d.y+dy/l*.9*dt;
        if(this.blockedAt(nx,ny)){d.state='idle';d.timer=1.5+d.rng()*2;continue;}
        d.x=nx;d.y=ny;const sx=(dx-dy);if(Math.abs(sx)>.05)d.flip=sx<0;
      }
    }
  }
}

PW.worldMap=new WorldMap();
PW.terrainIds=TERRAIN_IDS;
PW.worldMap.LAYOUT={PLAZA,CAMPFIRE,FARM,SHRINE_PLATEAU,MOSS_PATROL,REGIONS};
PW.mapUtils={MAP,SEED,SPAWN,BRIDGES,REGIONS,hash,randGen,iso,distIso,isLakeOrRiver,onBridge,nearBridgeApproach,inWater,reservedAt,migrateLegacyPosition};
})();