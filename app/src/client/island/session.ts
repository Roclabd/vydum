import {Flight,parseSave,unpack,type Mode,type Save} from './world.ts';

export const saveKey='vydum.archipelago.1';
export function islandSlot(base:string,volcanic:boolean){
  return volcanic?base+'.volcanic':base;
}

type Snapshot={version:2;world:Save;mode:Mode;raceEnabled:boolean;volcanic:boolean};

function isMode(value:unknown):value is Mode{
  return value==='search'||value==='race'||value==='build';
}

export function restoreIsland(raw:string|null,initial:Mode,volcanic?:boolean){
  let world=unpack(raw),mode=initial,raceEnabled=true,savedVolcanic=false;
  try{
    const snapshot=JSON.parse(raw??'null') as Partial<Snapshot>|null;
    if(snapshot?.version===2){
      world=unpack(JSON.stringify(snapshot.world)??null);
      if(isMode(snapshot.mode))mode=snapshot.mode;
      if(snapshot.raceEnabled===false)raceEnabled=false;
      savedVolcanic=snapshot.volcanic===true;
    }
  }catch{/* World restoration already handles invalid JSON. */}
  const flight=new Flight(world,volcanic??savedVolcanic);
  flight.raceEnabled=raceEnabled;
  flight.select(mode==='race'&&!raceEnabled?'build':mode);
  return flight;
}

export function islandSnapshot(flight:Flight):string{
  const snapshot:Snapshot={version:2,world:flight.save,mode:flight.mode,raceEnabled:flight.raceEnabled,volcanic:flight.volcanic};
  return JSON.stringify(snapshot);
}

export function migrateIsland(raw:string,initial:Mode,volcanic:boolean):string|null{
  try{
    const value=JSON.parse(raw);
    if(value?.version===2){
      if (!parseSave(JSON.stringify(value.world)??null)||!isMode(value.mode)||typeof value.raceEnabled!=='boolean'||value.volcanic!==volcanic)return null;
    }else if(!parseSave(raw))return null;
    return islandSnapshot(restoreIsland(raw,initial,volcanic));
  }catch{return null}
}

export function reviseIsland(flight:Flight,request:string):{applied:boolean;message:string}{
  const text=request.toLowerCase().replaceAll('ё','е').trim().replace(/[.!?]+$/u,'').trim();
  if(/^(?:верни|включи) гонку$/u.test(text)){
    flight.setRace(true);
    return {applied:true,message:'Гонка снова доступна.'};
  }
  const keep='(?:оставь|сохрани) (?:мои )?мосты';
  const volcanoes='(?:оставь|сохрани) вулканы(?: и (?:мои )?мосты)?';
  const remove='(?:убери|отключи) гонку';
  const edit=new RegExp('^(?:(?:'+keep+'|'+volcanoes+')(?:\\s*[,;]\\s*|\\s+и\\s+))?'+remove+'$','u');
  if(!edit.test(text))return {applied:false,message:'Здесь можно попросить: «Оставь мои мосты, убери гонку».'};

  flight.setRace(false);
  const message='Гонка убрана. Берега и твои постройки остались на месте.';
  if(text.includes('вулканы')){
    return {applied:true,message:flight.volcanic
      ?'Гонка убрана. Вулканы и твои постройки остались на месте.'
      :'В этом архипелаге нет вулканов. '+message};
  }
  return {applied:true,message};
}
