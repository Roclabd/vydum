import {baby,beacon,docks,lots,origin,patches,shadowAt,volcanoes,type Flight,type Point} from './world.ts';

export function mapView(host:HTMLElement,w:Flight){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
  host.prepend(canvas);
  function resize(){
    canvas.width=host.clientWidth*2;canvas.height=host.clientHeight*2;
  }
  const obs=new ResizeObserver(resize);obs.observe(host);resize();
  function draw(clock:number,_yaw:number,slow:boolean){
    const c=ctx,s=Math.min(canvas.width,canvas.height)/45;
    c.setTransform(s,0,0,s,canvas.width/2,canvas.height/2);
    c.fillStyle='#73d3de';c.fillRect(-120,-120,240,240);
    const dot=({x,z}:Point,r:number,color:string)=>{
      c.fillStyle=color;c.beginPath();c.arc(x,z,r,0,Math.PI*2);c.fill();
    };
    const label=({x,z}:Point,text:string,color='#182943')=>{
      c.font='bold 1.4px sans-serif';c.textAlign='center';c.fillStyle=color;c.fillText(text,x,z+.46);
    };
    for(let i=0;i<80;i++)dot({x:Math.sin(i*42)*24,z:Math.cos(i*32)*31},.13,'#b3f7ef');
    patches.forEach((zone,i)=>{
      dot(zone,zone.r+.4,'#966743');dot(zone,zone.r,['#b7dd76','#58bc92','#f4dd86'][i]);
    });
    if(w.volcanic)for(const vent of volcanoes){
      c.beginPath();c.arc(vent.x,vent.z,vent.r+1.4,0,Math.PI*2);
      c.strokeStyle='#ffe6a3';c.lineWidth=.23;c.setLineDash([.35,.28]);c.stroke();c.setLineDash([]);
      dot(vent,vent.r,'#554052');dot(vent,vent.r*.54,'#302731');dot(vent,vent.r*.36,'#fb6940');
      label({x:vent.x,z:vent.z-vent.r-.6},'↑ Поток','#51232c');
    }
    for(const id of w.save.bridges){
      const [a,b]=docks[id];c.strokeStyle='#956341';c.lineWidth=1.6;
      c.beginPath();c.moveTo(a.x,a.z);c.lineTo(b.x,b.z);c.stroke();
    }
    for(const id of w.save.houses){dot(lots[id],1.3,'#ec523d');label(lots[id],'⌂','white')}
    label({x:0,z:16},'Лес');label(beacon,'Маяк');label({x:-10,z:3},'Водопад');
    dot({x:0,z:0},3.35,w.phase<.95?'#52627b':'#acf1ee');label({x:0,z:0},w.phase<.95?'Zzz':'Проход',w.phase<.95?'white':'#152754');
    if(w.mode==='search'&&!w.following){dot(baby,1.1,'#ff9348');label(baby,'?')}
    if(w.mode==='race')dot(shadowAt(w.elapsed),1.2,'#64548d');
    if(w.mode==='build')for(const [id,pair] of docks.entries())if(!w.save.bridges.includes(id))for(const p of pair)label(p,'+');
    const t=w.target();
    if(w.mode!=='build'||w.site().id>=0){
      c.beginPath();c.arc(t.x,t.z,2.1+(slow?0:.25*Math.sin(clock*4)),0,Math.PI*2);c.lineWidth=.42;c.strokeStyle='#f93b27';c.stroke();
    }
    c.save();c.translate(w.pos.x,w.pos.z);c.rotate(w.heading);
    if(w.following)dot({x:0,z:2},.8,'#ff8641');
    c.beginPath();c.moveTo(0,-2);c.lineTo(1.7,1.35);c.lineTo(0,.8);c.lineTo(-1.7,1.35);c.closePath();
    c.fillStyle='#104053';c.fill();c.strokeStyle='white';c.lineWidth=.2;c.stroke();c.restore();
    if(w.following)label({x:origin.x,z:origin.z-2},'Домой');
  }
  return {draw,detail(_low:boolean){},dispose(){obs.disconnect();canvas.remove()}};
}
