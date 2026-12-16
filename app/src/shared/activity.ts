import type { RobotLevel } from './robot.ts';
import type { RaceLevel } from './race.ts';
import type { CityLevel } from './city.ts';
import type { GravityLevel } from './gravity.ts';
import type { RailLevel } from './rail.ts';
import type { PetLevel } from './pets.ts';

export type Activity = {version:2; seed:number; hero:'builder'} & (
  | {theme:'robot'; stamps?:boolean; tracks?:boolean; levels:readonly RobotLevel[]}
  | {theme:'race'; levels:readonly RaceLevel[]}
  | {theme:'rail'; levels:readonly RailLevel[]}
  | {theme:'pets'; levels:readonly PetLevel[]}
  | {theme:'city'; levels:readonly CityLevel[]}
  | {theme:'gravity'; levels:readonly GravityLevel[]}
);

export function activityForIdea(idea:string):Activity['theme']|undefined {
  const text=idea.toLowerCase().replaceAll('ё','е');
  if (/робот/.test(text)&&/программ|почт|письм|команд|карточ|маршрут|отлад|алгоритм|цикл|следам|следы|штамп|печать|счетчик|счётчик/.test(text)) return 'robot';
  if (/облак|облач/.test(text)&&/гонк|гоня|наперегон|соревнов|обгон/.test(text)) return 'race';
  if (/железн\p{L}* дорог|железнодорож|управля\p{L}* поезд|машинист|поезд\p{L}* (?:на |по )?рельс/u.test(text)) return 'rail';
  if (/город|поселок|строи/.test(text)&&/великан|гигант/.test(text)) return 'city';
  if (/зоомагазин|зоолавк/.test(text)||/магазин|лавк|приют/.test(text)&&/питомц|звер|животн/.test(text)) return 'pets';
  if (/гравитаци|меня\p{L}* притяжение/u.test(text)) return 'gravity';
}

export const editExamples:Record<Activity['theme'],readonly string[]>={
  robot:['Отрази карту','Дай ещё две карточки','Добавь штампы','Убери штампы','Добавь следы','Убери следы'],
  city:['Добавь пять монет','Верни обычный бюджет'],
  rail:['Оставь один заказ','Сделай три заказа'],
  pets:['Дай гостям больше терпения','Сделай очередь короче'],
  gravity:['Убери замедление','Оставь одни ворота'],
  race:['Замедли соперника','Нужно пройти все ворота'],
};
