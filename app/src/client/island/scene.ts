import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {baby,beacon,clamp,craterRatio,distance,docks,lots,north,patches,shadowAt,top,volcanoes,type Flight} from './world.ts';

const ink=0x203449, honey=0xffbc41, jade=0x26be99, white=0xfff9df, red=0xf04c38;
const tau=2*Math.PI;
export function scene(host:HTMLElement,w:Flight,lost:()=>void){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
  const canvas=renderer.domElement;
  host.prepend(canvas);
  canvas.addEventListener('webglcontextlost',lost);
  const world=new T.Scene(), camera=new T.PerspectiveCamera(54,1,.1,120);
  world.background=new T.Color(0xffe6bb);
  world.fog=new T.FogExp2(0xffedd5,.020);
  const sun=new T.DirectionalLight(0xffefd0,2.1);
  sun.position.set(-7,12,6);world.add(sun,new T.HemisphereLight(0xfff9f2,0xa0bdd6,2.05));
  const stone=0x728a91;
  const mat=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.98});
  const group=(parent:T.Object3D,x=0,y=0,z=0)=>{
    const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g;
  };
  function add(parent:T.Object3D,geom:T.BufferGeometry,c:number,x:number,y:number,z:number){
    const geometry=geom.index?geom.toNonIndexed():geom;
    if(geometry!==geom)geom.dispose();
    const color=new T.Color(c), rgb=new Float32Array(geometry.getAttribute('position').count*3);
    for(let i=0;i<rgb.length;i+=3)color.toArray(rgb,i);
    geometry.setAttribute('color',new T.BufferAttribute(rgb,3));
    const obj=new T.Mesh<T.BufferGeometry,T.Material>(geometry,mat);parent.add(obj);obj.position.set(x,y,z);
    return obj;
  }
  function orb(p:T.Object3D,c:number,x:number,y:number,z:number,a:number,b=a,d=a){
    const m=add(p,new T.IcosahedronGeometry(1,1),c,x,y,z);m.scale.set(a,b,d);return m;
  }
  function drum(p:T.Object3D,c:number,x:number,y:number,z:number,r:number,b:number,h:number,n=12){
    return add(p,new T.CylinderGeometry(r,b,h,n),c,x,y,z);
  }
  function box(p:T.Object3D,c:number,x:number,y:number,z:number,a:number,b:number,d:number){
    return add(p,new T.BoxGeometry(a,b,d),c,x,y,z);
  }
  // Bake each rigid paper assembly into one draw call; joints remain independent.
  function bake(p:T.Group){
    const parts:T.BufferGeometry[]=[];
    for(const child of [...p.children]){
      if(!(child instanceof T.Mesh)||child.material!==mat)continue;
      child.updateMatrix();parts.push(child.geometry.applyMatrix4(child.matrix));p.remove(child);
    }
    if(!parts.length)return;
    const shape=mergeGeometries(parts);for(const g of parts)g.dispose();
    p.add(new T.Mesh(shape,mat));
  }
  function dragon(color:number,small=false){
    const root=group(world),body=group(root),wings:T.Group[]=[];
    orb(body,color,0,.03,.18,.48,.48,.82);
    orb(body,white,0,-.12,-.1,.42,.33,.6);
    orb(body,color,0,.42,-.57,.65,.56,.63);
    orb(body,color,0,.28,-1,.49,.33,.43);
    for(const side of [-1,1]){
      const x=side*.51;
      orb(body,white,x,.56,-.88,.18,.205,.15);
      orb(body,ink,x,.57,-.98,.12,.14,.12);
      orb(body,white,x-.03,.63,-1.08,.04);
      drum(body,honey,side*.37,1,-.38,.025,.17,.55,6).rotation.x=.4;
      orb(body,color,x,.73,-.28,.25,.12,.12).rotation.z=side*.55;
      orb(body,color,side*.33,-.28,.46,.18,.19,.33);
      orb(body,ink,side*.19,.45,-1.33,.047);
      const wing=group(root,side*.29,.16,-.03);wings.push(wing);
      const outline=new T.Shape();
      outline.moveTo(0,0);outline.lineTo(.65,.56);outline.lineTo(1.48,.72);
      outline.quadraticCurveTo(1.18,.34,1.24,.06);
      outline.quadraticCurveTo(.83,.22,.71,-.19);
      outline.quadraticCurveTo(.37,.02,.1,-.33);outline.closePath();
      add(wing,new T.ExtrudeGeometry(outline,{depth:.052,bevelEnabled:false,curveSegments:5}),color,0,0,0);
      add(wing,new T.ShapeGeometry(outline,5),honey,0,0,.058).scale.set(.85,.76,1);
      wing.scale.x=side;wing.rotation.order='ZXY';wing.rotation.x=-1.05;
      bake(wing);
    }
    for(let i=0;i<6;i++)orb(body,color,.1*Math.sin(i),.04-i*.033,.74+i*.2,.27-i*.035);
    for(let i=0;i<5;i++)drum(body,honey,0,.55-i*.045,.04+i*.23,.01,.14,.27,5);
    drum(body,red,0,.31,-.27,.53,.52,.17);
    box(body,red,.2,.39,.19,.24,.055,.89).rotation.y=.25;
    bake(body);if(small)root.scale.setScalar(.68);
    return {root,wings};
  }
  const hero=dragon(jade),child=dragon(0xff9154,true),ghost=dragon(0x584788);
  const sea=group(world);
  drum(sea,0x39baca,0,-.29,0,72,72,.5,64);
  for(let i=1;i<470;i++){
    const x=Math.sin(i*42.97)*41,z=Math.cos(i*13.865)*41;
    box(sea,i%3?0x7bdad6:0xb6f3df,x,0,z,.3+(i%7)*.15,.016,.06);
  }
  for(let i=0;i<16;i++){
    const a=i*tau/16,r=36+6*Math.sin(i*8);
    drum(sea,0x508994,Math.cos(a)*r,0,Math.sin(a)*r,1,7,6+(i%6)*3,7);
  }
  bake(sea);
  const accents=group(world);
  const sections=patches.map((zone,i)=>{
    const part=group(world,zone.x,zone.height,zone.z);
    const r=zone.r;
    drum(part,0x976048,0,-2.62,0,r*.98,r*.76,4.6,22);
    drum(part,0xe29b63,0,-.64,0,r,r*.995,.6,22);
    drum(part,[0x8bc954,0x62c998,0xb7d660][i],0,-.18,0,r,r,.36,36);
    for(let j=0;j<20;j++){
      const a=j*tau/20,x=Math.sin(a)*(r-.95),z=Math.cos(a)*(r-.95);
      const p={x:x+zone.x,z:z+zone.z};
      if(w.volcanic&&volcanoes.some(vent=>distance(vent,p)<vent.r+.5))continue;
      if(docks.flat().some(d=>distance(p,d)<2.4)||Math.abs(p.x)<2.6||distance(p,baby)<2.2||i===0&&z>1)continue;
      const size=.68+.33*(1+Math.sin(j*25));
      drum(part,0x834c36,x,.51,z,.13,.2,1.2);
      for(let k=0;k<3;k++)drum(part,[0x147058,0x19986c,0x52bc65][k],x,.98+size*k*.61,z,0,size*(.85-.15*k),size*1.52,7);
    }
    for(let n=0;n<27;n++){
      const x=Math.cos(n*13.42)*(r-1.6),z=Math.sin(n*5.7)*(r-1.6);
      if(Math.hypot(x,z)>r-.35)continue;
      orb(part,n%3?0xffdfa0:0xff784d,x,.09,z,.13,.13,.13);
    }
    bake(part);return part;
  });
  const drafts=w.volcanic?volcanoes.map(vent=>{
    const zone=patches[vent.patch];
    const base=group(sections[vent.patch],vent.x-zone.x,0,vent.z-zone.z);
    const rim=vent.r*craterRatio;
    drum(base,0x584452,0,vent.height*.5,0,rim,vent.r,vent.height,12);
    const lip=add(base,new T.TorusGeometry(rim,.13,5,12),0x342b3b,0,vent.height,0);
    lip.rotation.x=-Math.PI/2;
    drum(base,0xff5032,0,vent.height,0,rim*.86,rim*.86,.06,12);
    for(let i=0;i<3;i++){
      const angle=i*tau/3,reach=(vent.r+rim)*.5;
      const lava=box(base,i===1?0xffa024:0xef492b,Math.sin(angle)*reach,vent.height*.5+.06,Math.cos(angle)*reach,.29,.1,Math.hypot(vent.r-rim,vent.height));
      lava.rotation.order='YXZ';lava.rotation.set(Math.atan2(vent.height,vent.r-rim),angle,0);
    }
    bake(base);
    const wisps=Array.from({length:4},(_,i)=>orb(base,i%2?0xffd284:0xffa865,0,vent.height,0,.21,.52,.21));
    return {height:vent.height,wisps};
  }):[];
  const forest=sections[0],ear=sections[1],head=sections[2];
  const tower=group(head,0,0,-2);
  for(let n=0;n<5;n++)drum(tower,n%2?red:white,0,.6+n*1.2,0,1.22-n*.13,1.35-n*.13,1.2,14);
  drum(tower,ink,0,6,0,1.18,1.18,.22);
  drum(tower,honey,0,6.85,0,.72,.72,1.6);
  for(let i=0;i<6;i++)drum(tower,ink,.68*Math.sin(i*tau/6),6.85,.68*Math.cos(i*tau/6),.055,.055,1.6);
  drum(tower,red,0,8,0,.05,1.32,1.25);
  orb(tower,honey,0,8.68,0,.15);
  box(tower,ink,0,.89,1.25,.78,1.77,.16);
  bake(tower);
  const beaconGlow=orb(tower,0xffdb60,0,6.85,0,1);
  beaconGlow.material=new T.MeshBasicMaterial({color:0xffe590,transparent:true,opacity:.31});
  orb(ear,stone,-2,.14,.46,2.2,1.5,2.4);
  orb(ear,0x455878,-2,.9,1,1.4,.91,1.3);
  const cascade=group(ear,-1,0,4);
  box(cascade,0x39cbe7,0,.18,0,2.55,.21,4.5);
  for(let j=0;j<11;j++){
    box(cascade,j%3?0x56cdea:0xceffff,(j-5)*.24,-1.7,2.14,.28,4.05,.26);
    orb(cascade,0xe7fff9,(j-5)*.28,-2.08,2.4,.47,.3,.44);
  }
  bake(cascade);
  const giant=group(world);
  orb(giant,stone,0,3.8,0,3.55,4.3,3.3);
  orb(giant,0x94bb5a,0,7.05,-.3,3.3,1.44,3);
  orb(giant,0x9ea69a,0,3.7,3.1,.85,.82,1.05);
  const eyes:T.Mesh[]=[];
  for(const s of [-1,1]){
    orb(giant,stone,s*3.23,3.6,.15,.78,1.35,.86);
    orb(giant,0x3c545f,s*1.39,5.87,2.55,.93,.17,.31).rotation.z=s*.07;
    eyes.push(orb(giant,ink,s*1.4,4.91,2.86,.52,.1,.16));
    box(giant,0xe4afa1,s*2.15,3.98,2.47,.73,.17,.15);
  }
  for(let i=-3;i<=3;i++)orb(giant,ink,i*.26,2.54+i*i*.04,3.15,.18,.095,.15);
  for(const e of eyes)giant.remove(e);bake(giant);giant.add(...eyes);
  const bridgeParts=docks.map(([a,b])=>{
    const d=distance(a,b),g=group(world);
    for(let i=0;i<Math.ceil(d*2);i++){
      const z=(i+.5)*d/Math.ceil(d*2);
      box(g,i%2?0xd59352:0xf5c879,0,0,z,1.94,.18,.46);
      if(i%3===0)for(const x of [-.9,.9])box(g,0x704132,x,.29,z,.12,.84,.12);
    }
    bake(g);g.rotation.order='YXZ';g.rotation.y=Math.atan2(b.x-a.x,b.z-a.z);return g;
  });
  const houses=lots.map((p,i)=>{
    const g=group(world,p.x,0,p.z);
    box(g,white,0,.5,0,1.48,1,1.38);drum(g,i%2?0xe67041:0x355d96,0,1.4,0,0,1.4,1.1,4).rotation.y=.785;
    box(g,ink,0,.32,.71,.44,.7,.08);bake(g);return g;
  });
  const mark=add(world,new T.TorusGeometry(1,.095,6,28),honey,0,0,0);mark.rotation.x=-Math.PI/2;
  const shade=drum(world,0x234355,0,0,0,.8,.8,.02,16);
  shade.material=new T.MeshBasicMaterial({color:0x142444,transparent:true,opacity:.28});
  const drops=Array.from({length:10},(_,i)=>orb(accents,white,-12.1+(i%5)*.53,1,6.4,.07,.29,.07));
  const trail=group(forest);
  for(let j=0;j<8;j++)box(trail,white,Math.sin(j*.7)*.4,.025,1-j*.72,.45,.04,.16);
  bake(trail);
  let low=false;
  function resize(){
    const width=host.clientWidth,height=host.clientHeight;
    if(!width||!height)return;
    renderer.setPixelRatio(low?1:Math.min(devicePixelRatio,1.65));
    renderer.setSize(width,height,false);camera.aspect=width/height;
    camera.fov=camera.aspect>1?58:68;camera.updateProjectionMatrix();
  }
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  function draw(clock:number,yaw:number,slow:boolean){
    sections.forEach((g,i)=>g.position.y=top(i,w.phase));
    giant.position.y=w.phase*8.15;
    for(const eye of eyes)eye.scale.y=.1+.39*w.phase;
    const f=north(w.heading),dir=north(yaw),{x,z}=w.pos;
    const bob=slow?0:Math.sin(clock*3)*.07;
    hero.root.position.set(x,w.height+bob,z);hero.root.rotation.y=-w.heading;
    hero.root.rotation.z=Math.sin(yaw-w.heading)*.26;
    const p=w.following?{x:x-f.x*1.7+f.z*1.25,z:z-f.z*1.7-f.x*1.25}:baby;
    const meet=clamp((5-distance(w.pos,baby))/3,0,1);
    const greet=w.following?0:meet;
    const nestX=x+dir.x*1.35-dir.z*2.15,nestZ=z+dir.z*1.35+dir.x*2.15;
    child.root.position.set(p.x+(nestX-p.x)*greet,w.following?w.height+.45:top(1,w.phase)+1.2+bob+meet*.75,p.z+(nestZ-p.z)*greet);
    child.root.visible=w.mode==='search';
    child.root.rotation.y=w.following?-w.heading:Math.atan2(child.root.position.x-x,child.root.position.z-z);
    const rival=shadowAt(w.elapsed);ghost.root.visible=w.mode==='race';
    ghost.root.position.set(rival.x+1,5.5+bob,rival.z);
    [hero,child,ghost].forEach((a,i)=>a.wings.forEach((wing,j)=>wing.rotation.z=(j?1:-1)*(.33+(slow?0:.46*Math.sin(clock*(w.speed?10:4)+i)))));
    shade.position.set(x,w.land(w.pos)+.06,z);
    const target=w.target();mark.visible=w.mode!=='race'||w.elapsed>0;
    mark.position.set(target.x,w.land(target)+.16,target.z);
    mark.scale.setScalar(1.18+(slow?0:Math.sin(clock*4)*.13));
    bridgeParts.forEach((g,i)=>{
      g.visible=w.save.bridges.includes(i);if(!g.visible)return;
      const [a,b]=docks[i],h=w.land(a,[]),rise=w.land(b,[])-h,len=distance(a,b);
      g.position.set(a.x,h+.13,a.z);g.rotation.x=-Math.atan2(rise,len);g.scale.z=Math.hypot(rise,len)/len;
    });
    houses.forEach((house,i)=>{house.visible=w.save.houses.includes(i);house.position.y=w.land(lots[i],[]);if(distance(lots[i],w.pos)<1.1)house.scale.setScalar(.52);else house.scale.setScalar(1)});
    drafts.forEach(({height,wisps})=>wisps.forEach((wisp,i)=>{
      const t=slow?i/4:(clock*.43+i/4)%1;
      wisp.visible=!low||i<2;
      wisp.position.set(Math.sin(i*tau/4+t)*.48,height+.5+t*4,Math.cos(i*tau/4+t)*.48);
    }));
    accents.visible=!low;
    drops.forEach((drop,i)=>drop.position.y=top(1,w.phase)-((clock*4+i*.52)%2.35));
    beaconGlow.scale.setScalar(1.07+(slow?0:Math.sin(clock*4)*.13));
    const back=camera.aspect>1?8:6.7;
    const near=w.mode==='search'&&!w.following?clamp((6-distance(w.pos,baby))/4,0,1):0;
    // At the nest, move to the dragon's shoulder so both faces remain visible.
    const side=near*3.1;
    camera.position.set(x-dir.x*back-dir.z*side,w.height+4.4+near*2.7,z-dir.z*back+dir.x*side);
    camera.lookAt(x+dir.x*(5-near*4),w.height-.6+near*.74,z+dir.z*(5-near*4));
    // Hide the moving arch and tower when either crosses the camera sight line.
    for(const [g,c,r] of [[giant,{x:0,z:0},3.7],[tower,beacon,1.6]] as const){
      const offset=(c.x-x)*dir.x+(c.z-z)*dir.z;
      g.visible=!(offset<0&&offset>-back-r&&distance(c,{x:x+dir.x*offset,z:z+dir.z*offset})<r);
    }
    renderer.render(world,camera);
  }
  return {draw,detail(value:boolean){low=value;resize()},dispose(){
    observer.disconnect();canvas.removeEventListener('webglcontextlost',lost);
    world.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();if(obj.material!==mat)obj.material.dispose()}});
    mat.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();
  }};
}
