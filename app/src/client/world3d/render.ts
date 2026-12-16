import * as T from 'three';
import { heroFigure } from '../studio/hero-figure.ts';
import { type WorldSpec,xyzOf,isLadder } from '../../shared/world3d/index.ts';
import type { View } from './index.ts';

export function render(host:HTMLElement,act:(id:number)=>void,lost:()=>void,spec:WorldSpec,heroArt?:string):View{
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  const canvas=renderer.domElement,scene=new T.Scene(),camera=new T.OrthographicCamera(-3,3,3,-3,.1,80);
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  host.replaceChildren(canvas);
  const light=new T.DirectionalLight(0xfff5df,2.1);light.position.set(-4,8,2);
  scene.add(light,new T.HemisphereLight(0xffffff,0x8292dd,1.9));
  const pos=(i:number)=>{
    const [x,y,z]=xyzOf(i);return new T.Vector3((x-1)*1.27,y*1.95-.95,(z-1)*1.27);
  };
  function mesh(parent:T.Object3D,geometry:T.BufferGeometry,color:number,x:number,y:number,z:number){
    const obj=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.93}));
    obj.position.set(x,y,z);parent.add(obj);return obj;
  }
  const box=(parent:T.Object3D,w:number,h:number,d:number,c:number,x:number,y:number,z:number)=>mesh(parent,new T.BoxGeometry(w,h,d),c,x,y,z);
  const ball=(parent:T.Object3D,r:number,c:number,x:number,y:number,z:number)=>mesh(parent,new T.SphereGeometry(r,16,12),c,x,y,z);
  const trim=new Map<number,T.Group>();
  const platforms=new Map<number,ReturnType<typeof mesh>>();
  for(const {id} of spec.nodes){
    const p=pos(id),base=mesh(scene,new T.BoxGeometry(1.09,.22,1.09),0xbbccee,p.x,p.y-.11,p.z);
    const group=new T.Group();scene.add(group);group.position.copy(p);trim.set(id,group);
    box(group,1.04,.065,1.04,0xc9794b,0,-.255,0);
    const stamp=document.createElement('canvas');stamp.width=stamp.height=128;
    const ctx=stamp.getContext('2d')!;ctx.fillStyle='#19234b';ctx.font='900 83px Arial';ctx.textAlign='center';ctx.fillText(String(id+1),64,94);
    const label=mesh(group,new T.PlaneGeometry(.76,.76),0xffffff,0,.009,0);
    label.rotation.x=-Math.PI/2;label.material.map=new T.CanvasTexture(stamp);label.material.map.anisotropy=renderer.capabilities.getMaxAnisotropy();label.material.transparent=true;
    if(id===1||id===6||id===10||id===15){
      const ring=mesh(group,new T.TorusGeometry(.44,.035,6,36),0xe55537,0,.04,0);ring.rotation.x=Math.PI/2;
    }
    platforms.set(id,base);base.userData.id=id;
  }
  const actor=new T.Group();scene.add(actor);
  const ink=0x18152c;
  const shadow=mesh(scene,new T.CircleGeometry(.33,24),0x1e1a3e,0,0,0);
  shadow.rotation.x=-Math.PI/2;shadow.material.transparent=true;shadow.material.opacity=.35;
  const figure = heroArt ? heroFigure(heroArt) : undefined;
  if (figure) {
    actor.add(figure);
    canvas.setAttribute('aria-label', 'Луна под столом: объёмный герой из рисунка');
  } else {
    for(const x of [-.135,.135])box(actor,.17,.14,.23,ink,x,.07,0);
    ball(actor,.23,ink,0,.29,0);
    ball(actor,.305,ink,0,.59,0).scale.set(1,.84,.72);
    for(const sign of [-1,1]){
      mesh(actor,new T.ConeGeometry(.15,.32,4),ink,sign*.18,.8,0).rotation.z=-sign*.24;
      ball(actor,.085,0xfff8dd,sign*.12,.61,.193);
      ball(actor,.042,ink,sign*.12+.02,.62,.261);
    }
    box(actor,.45,.085,.38,0xff512d,0,.34,0);
    box(actor,.25,.07,.07,ink,.24,.31,0);
    box(actor,.23,.26,.23,0xffc124,.4,.32,0).material.emissive.setHex(0xf48b0e);
    box(actor,.26,.05,.26,ink,.4,.47,0);
    mesh(actor,new T.TorusGeometry(.14,.055,7,18,4.2),ink,-.29,.29,0).rotation.z=-.8;
  }
  const moon=new T.Shape();moon.moveTo(.12,.38);moon.bezierCurveTo(-.53,.39,-.5,-.51,.21,-.29);moon.bezierCurveTo(-.12,-.2,-.18,.15,.12,.38);
  const targetMoon=mesh(scene,new T.ExtrudeGeometry(moon,{depth:.085,bevelSize:.02,bevelThickness:.02}),0xffda30,1.27,1.65,1.27);
  targetMoon.material.emissive.setHex(0x885500);
  const ladders=new T.Group();scene.add(ladders);
  for(const [a,b] of spec.edges){
    if(!isLadder(a,b))continue;const id=Math.min(a,b);
    const p=pos(id);
    for(const dx of [-.22,.22])box(ladders,.065,1.98,.065,0xfc9461,p.x+dx,0,p.z+.49);
    for(let i=0;i<7;i++)box(ladders,.5,.054,.06,0xffda85,p.x,-.82+.27*i,p.z+.49);
  }
  for(const [a,b] of spec.edges){
    const u=pos(a),v=pos(b);
    if(u.y!==v.y)continue;
    const parent=trim.get(a)!;
    box(parent,u.x===v.x?.36:.29,.12,u.x===v.x?.29:.36,0xedb578,(v.x-u.x)/2,-.11,(v.z-u.z)/2);
  }
  let angle=-.78,target=angle,frame=0,last=-1,legal:number[]=[],start=0,flight:T.Vector3[]=[];
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  function draw(){
    frame=0;const now=performance.now(),delta=target-angle;
    angle+=reduce.matches||Math.abs(delta)<.002?delta:delta*.19;
    camera.position.set(8*Math.sin(angle),5.6,8*Math.cos(angle));camera.lookAt(0,.22,0);
    actor.rotation.y=angle;targetMoon.rotation.y=angle;targetMoon.material.transparent=true;targetMoon.material.opacity=last<9?.25:1;
    // Show opposite sides on successive quarter-turns, never the mirrored back.
    if (figure) figure.rotation.y = .38 * Math.sin(2 * angle);
    for(const group of trim.values())group.children[1].rotation.z=angle;
    if(flight.length){
      const f=reduce.matches?flight.length-1:Math.min(flight.length-1,(now-start)/275);
      const n=Math.min(flight.length-2,Math.floor(f)),t=f-n;
      actor.position.lerpVectors(flight[n],flight[n+1],t);actor.position.y+=Math.sin(t*Math.PI)*.24;
      if(f>=flight.length-1)flight=[];
    }
    shadow.position.copy(actor.position);
    shadow.position.y=actor.position.y>.8?1.013:-.937;
    renderer.render(scene,camera);
    if(angle!==target||flight.length)frame=requestAnimationFrame(draw);
  }
  function queue(){if(!frame)frame=requestAnimationFrame(draw)}
  function resize(){
    const w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    const size=Math.max(2.81,2.79*w/h);
    camera.right=size;camera.left=-size;camera.top=size*h/w;camera.bottom=-camera.top;
    camera.updateProjectionMatrix();renderer.setSize(w,h,false);queue();
  }
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  function rotate(dir:number){target+=dir*Math.PI/2;queue()}
  let down=0;
  canvas.onpointerdown=e=>{down=e.clientX;canvas.setPointerCapture(e.pointerId)};
  canvas.onpointerup=e=>{
    const dx=e.clientX-down;
    if(Math.abs(dx)>32){rotate(Math.sign(dx));return}
    const r=canvas.getBoundingClientRect(),ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
    const obj=ray.intersectObjects([...platforms.values()].filter(o=>o.material.opacity===1),false)[0]?.object;
    if(obj&&legal.includes(obj.userData.id))act(obj.userData.id);
  };
  canvas.addEventListener('webglcontextlost',lost);
  return {rotate,update(at,choices,via){
    legal=choices;
    if(last<0)actor.position.copy(pos(at));
    else if(last!==at){start=performance.now();flight=[actor.position.clone(),...(via===undefined?[]:[pos(via)]),pos(at)]}
    last=at;
    for(const [id,p] of platforms){
      const fade=id>=9&&at<9&&!choices.includes(id);
      trim.get(id)!.visible=!fade;
      p.material.transparent=fade;p.material.opacity=fade?.21:1;p.material.depthWrite=!fade;
      p.material.color.setHex(choices.includes(id)?0xffbf13:id>=9?0x82dcc6:0xd9e6ff);
    }
    queue();
  },dispose(){
    cancelAnimationFrame(frame);observer.disconnect();canvas.removeEventListener('webglcontextlost',lost);
    canvas.onpointerdown=canvas.onpointerup=null;
    scene.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose();if(o instanceof T.Mesh){o.geometry.dispose();o.material.map?.dispose();o.material.dispose()}});
    renderer.dispose();renderer.forceContextLoss();canvas.remove();
  }};
}
