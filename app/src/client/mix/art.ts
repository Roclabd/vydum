import type { Hero, Cell } from '../../shared/mix/rules.ts';

const ink='#192038', gold='#ffcf32';
const path=(d:string,fill='none',stroke=ink,w=2)=>'<path d="'+d+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+w+'"/>';
const dot=(x:number,y:number,r:number,c=ink)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
function art(markup:string){
  const element=document.createElementNS('http://www.w3.org/2000/svg','svg');
  element.setAttribute('viewBox','0 0 64 64');
  element.setAttribute('aria-hidden','true');
  element.setAttribute('stroke-linejoin','round');
  element.setAttribute('stroke-linecap','round');
  // Only geometry and constant palette values enter the drawing.
  element.innerHTML=markup;
  return element;
}
const fur:Record<Hero,string>={cat:ink,fox:'#ed6029',rabbit:'#eed4ff',dragon:'#23b885',robot:'#72b4ff',penguin:'#324876',hamster:'#df9350',ghost:'#b9adff',frog:'#92ce47',unicorn:'#ffbacc'};
export function portrait(hero:Hero,detail='',mood=''){
  const c=fur[hero], dark=hero==='cat'||hero==='penguin';
  let ears=path('M14 30L12 6 27 17 33 9 39 17 52 4 51 30',c);
  if(hero==='rabbit') ears=path('M22 28Q0 -5 19 2L30 19Q40 -8 48 4L41 28',c);
  if(hero==='frog'||hero==='hamster') ears=dot(20,19,11,c)+dot(46,19,11,c);
  if(hero==='ghost'||hero==='penguin') ears='';
  if(hero==='robot')ears=path('M32 22V6')+dot(32,6,5,'#ff5533')+path('M9 24H56V40H9Z',gold);
  if(hero==='unicorn'||hero==='dragon') ears+=path('M26 20L35 1 39 21',gold);
  const eyes=mood==='won'?path('M19 30Q24 20 29 30M36 29Q41 19 46 29','none',dark?'white':ink,3):
    dot(24,28,7,'white')+dot(42,27,7,'white')+dot(26,28,3)+dot(44,27,3);
  const scarf=/красн|алый/.test(detail)?'#fa402d':/син|голуб/.test(detail)?'#2656ff':/зел/.test(detail)?'#20bf8b':gold;
  const svg=art(path('M24 50Q6 60 8 40Q8 33 4 38','none',c,7)+
    path('M17 56L21 37H44L49 55H39L34 49 29 56Z',c)+ears+
    path('M14 21Q33 9 51 20C66 53 1 54 14 21',c)+eyes+
    path('M30 34L36 33 33 37Z','#ff9e86','none')+
    (dark?path('M4 28L17 32M5 36L17 35M49 32L60 27M48 35L60 36'):'')+
    (mood==='lost'?path('M27 41Q33 36 38 41','none',dark?'white':ink):'')+
    (detail?path('M18 42Q30 46 47 40L58 49 53 54 43 47Q28 52 18 47Z',scarf)+dot(24,46,2,'white')+dot(33,46,2,'white')+dot(42,44,2,'white'):''));
  svg.classList.add('actor');return svg;
}
export const names:Record<Cell,string>={'':'Пусто',star:'Звезда',moon:'Луна',wall:'Стена',safe:'Береги пчелу',magnet:'Магнит',relay:'Ведро',armor:'Вулкан',portal:'Воронка',growth:'Гриб',key:'Ключ',spring:'Пружина',rock:'Камень',mirror:'Зеркало',lock:'Замок',ice:'Лёд'};
const marks:Record<string,string>={
 cloud:path('M14 41C-2 40 1 19 15 21C17 3 44 1 47 20C64 17 67 41 50 41Z','#fff')+path('M18 46L15 53M33 46L29 57M48 46L45 53','none','#66dbff',4),
 flower:path('M32 31V59M32 55Q17 56 13 43Q29 42 32 55M33 50Q47 51 51 39Q38 38 33 50','#6ed58d')+path('M22 18C17 1 42 0 41 17C62 9 62 35 44 32C54 50 28 50 31 35C17 51 3 32 19 29C0 24 11 7 22 18','#ff9678')+dot(32,24,8,gold),
 star:path('M31 5L40 22 59 23 45 37 49 56 31 47 14 56 17 37 4 24 24 21Z',gold,'#ab550e',2.4)+path('M27 29V33M37 28V32M29 37Q32 40 35 37'),
 moon:path('M42 4C-9 5 5 75 55 48Q19 45 42 4',gold)+dot(22,28,2),
 safe:path('M20 30Q3 5 27 12L33 25Q44 2 50 19L40 33','white')+path('M6 39L15 34C22 14 61 24 55 42Q46 60 16 46Z',gold)+path('M25 29L22 46M34 28L32 48','none',ink,5)+dot(46,36,3),
 wall:path('M6 16L45 9 58 20 54 52 14 54 5 44Z','#344377')+path('M6 16L44 20 58 20 45 9Z','#96b6ed')+path('M17 32H27M36 42H47','none','#7889ba',4),
 magnet:path('M17 14V35C17 58 48 58 48 35V14','none',ink,16)+path('M17 14V35C17 58 48 58 48 35V14','none','#fb5348',11)+path('M17 12V20M48 12V20','none','white',10),
 fire:path('M29 5Q33 20 18 23L13 16C-7 69 70 70 52 23L46 31Q45 13 29 5','#fa502e')+path('M32 30Q53 55 29 54Q19 51 32 30',gold,'none'),
 relay:path('M12 24Q30 -8 51 24L45 54H18Z','#5ccaff')+path('M12 24H51M22 34L24 45','none','white',4),
 armor:path('M6 53L20 21H40L58 53Z','#ee6646')+path('M18 11L24 17M33 5V13M46 9L40 16','none','#d13a10',5),
 portal:dot(32,32,25,'#8351d9')+path('M32 32Q28 22 23 33C23 47 51 44 45 24Q34 7 15 26','none','white',4),
 ice:path('M8 15L44 7 56 18 51 49 19 56 8 43Z','#9ae7ff')+path('M8 15L21 25 56 18M21 25L19 56'),
 spring:path('M12 51H52L16 41 48 33 16 24 48 14H12','none','#197438',6),
 key:dot(21,22,14,gold)+dot(21,22,6)+path('M30 32L51 53M44 46L50 40','none','#ba7100',8),
 growth:path('M23 51L26 27H39L43 51Z','#fff')+path('M6 31C8 -2 54 0 58 31Z','#fe5746')+dot(27,18,5,'white'),
 lock:path('M20 27V18C20 0 44 0 44 18V27','none',ink,6)+path('M11 25H53V54H11Z',gold)+dot(32,38,5),
 rock:path('M6 50L17 19 41 10 57 42 51 52Z','#8191a6'),
 mirror:path('M8 54L55 7','none','#4e72ba',8),
 crate:path('M10 10H54V54H10ZM13 13L51 51M13 51L51 13','#e19646')
};
export const mark=(key:string)=>art(marks[key]??'');
