import { vary } from '../shared/variation.ts';
import { choices, starting, complete, type Journey } from '../shared/journey.ts';
import { toggleHouse } from '../shared/v6/world3d-gen/generate.ts';
import type { World3, Node3 } from '../shared/v6/world3d-gen/contract.ts';
import type { World3Report } from '../shared/v6/world3d-gen/verify.ts';
import { node, button, link } from './ui.ts';
import { ApiError, api } from './api.ts';
import { gameSharing, journeyDraftPath, journeyPublicationPath, removePublication } from './island/publication.ts';
import './journey.css';
const labels: Record<Node3['part'], string> = {
  lagoon: 'Лагуна',
  grotto: 'Грот',
  'air-pocket': 'Воздух',
  'calf-nest': 'Китёнок',
  'ash-valley': 'Долина',
  ledge: 'Уступ',
  crater: 'Кратер',
  vent: 'Тепло',
  beacon: 'Маяк',
  meadow: 'Поляна',
  shore: 'Берег',
  forest: 'Лес',
  falls: 'Водопад',
  crown: 'Вершина',
  tickle: 'Щекотка',
  cub: 'Малыш',
};
type Draft = { id: string; parentId?: string | null; changed?: string[]; world: World3; report: World3Report;
  publicationId?: string | null; sourceId?: string | null; author?: string };
type Edit = { baseId: string } & ({ text: string; editOnly: true } | { house: string; history: Journey[] });
type Reply = Draft | { activityOffer: 'garden' | 'race' | 'build' | 'search'; volcanic: boolean } | { nothing: string } | { intent: { question?: string; said?: string } };
type JourneyOptions = { publicationId?: string | null; signedIn?: boolean; navigate?: (path: string) => void; signIn?: string };
const publications = '/journey-publications/';
export function journey(page: HTMLElement, idea = '', options: JourneyOptions = {}) {
  const wrap = node('section', undefined, 'journey'),
    form = node('form'),
    input = node('input'),
    start = button('Создать', 'primary');
  const shortcuts = node('div'),
    error = node('p'),
    play = node('div');
  error.setAttribute('role', 'status');
  input.maxLength = 300;
  input.value = idea;
  input.required = true;
  input.placeholder = 'Какой мир ты хочешь?';
  input.setAttribute('aria-label', 'Моя идея');
  form.append(input, start);
  wrap.append(node('h1', 'Придумай мир'), form, shortcuts, error, play);
  page.append(wrap);
  let view: ReturnType<typeof import('./journey-view.ts').drawWorld> | undefined,
    rev = 0;
  const query = new URLSearchParams(location.search);
  const current = query.get('map');
  const publication = options.publicationId ?? query.get('publication');
  const theme = publication ? null : query.get('preview');
  const sample = theme === 'giant' || theme === 'volcano' || theme === 'dive' ? theme : null;
  if (sample || publication !== null) {
    form.remove();
    shortcuts.remove();
    wrap.querySelector('h1')!.textContent = sample ? 'Проба карты №' + Number(query.get('seed')) : 'Карта из ленты';
  }
  for (const [title, text] of [
    ['Китёнок', 'Нырять в пещеры и спасти китёнка'],
    ['Вулканы', 'Хочу зажечь маяки на вулканах'],
    ['Великан', 'Хочу сложный маршрут по спине великана'],
  ]) {
    shortcuts.append(
      button(title, 'quiet', () => {
        input.value = text;
        void create();
      })
    );
  }
  let free = true;
  async function create(id?: string, edit?: Edit) {
    if (start.disabled) return;
    if (!id && publication === null && !edit && !input.value.trim()) return;
    const turn = ++rev;
    start.disabled = true;
    play.inert = true;
    error.textContent = 'Проверяю пути…';
    try {
      const seed = Number(query.get('seed') ?? Math.floor(Math.random() * 100001));
      if (publication === null && (!Number.isInteger(seed) || seed < 0 || seed > 2147483648))
        throw new Error('Неизвестный номер карты');
      const example = () => {
        const resource = query.get('resource');
        return {
          targets: query.has('targets') ? Number(query.get('targets')) : undefined,
          resource:
            resource === 'more' ? ('more' as const) : resource === 'less' ? ('less' as const) : undefined,
        };
      };
      const sampleGame = sample
        ? vary((await import('../shared/v6/world3d-gen/generate.ts')).generateWorld3(sample, seed), example())
        : undefined;
      if (sample && !sampleGame) throw new Error('Этот пример не прошёл проверку');
      const result = sampleGame
        ? { id: 'preview', ...sampleGame }
        : publication !== null
          ? await api<Draft>(publications + encodeURIComponent(publication))
          : id
          ? await api<Draft>('/v6/world3d/' + encodeURIComponent(id))
          : await api<Reply>('/v6/world3d', {
              body: edit
                ? 'house' in edit ? { baseId: edit.baseId, house: edit.house } : edit
                : { text: input.value.trim(), ...(query.has('seed') ? { seed } : {}) },
            });
      if (rev !== turn) return;
      if ('activityOffer' in result) {
        const mode = result.activityOffer;
        const title = { garden: 'Поливать цветы', race: 'Обогнать тень', build: 'Строить мосты', search: 'Найти малыша по голосу' };
        const terrain = result.volcanic ? '&terrain=volcano' : '';
        const target = mode === 'garden' ? '/lab?world=garden' : '/lab?world=island&mode=' + mode + terrain;
        error.replaceChildren(node('span', mode === 'garden' ? 'Попробуй готовый сад облачка. ' :
          'Попробуй готовый архипелаг' + (result.volcanic ? ' с вулканами. ' : '. ')),
          link(title[mode], target, 'button primary'));
        return;
      }
      if ('nothing' in result) {
        error.textContent = result.nothing;
        return;
      }
      if (!('world' in result)) {
        error.textContent = result.intent.said ?? result.intent.question ?? 'Выбери мир.';
        return;
      }
      const module = await import('./journey-view.ts');
      if (rev !== turn) return;
      if (!sample && publication === null) history.replaceState(history.state, '', journeyDraftPath(result.id));
      error.textContent = edit ? result.changed?.join(' · ') ?? 'Изменение сохранено' : '';
      view?.dispose();
      view = undefined;
      play.replaceChildren();
      const field = node('div', undefined, 'route-map'),
        msg = node('p'),
        moves = node('div'),
        tools = node('div'),
        note = node('p');
      let w = result.world;
      const q = w.quest,
        route = result.report.plan;
      const stack: Journey[] = edit && 'house' in edit ? edit.history : [starting(w)];
      const sandbox = q.type === 'build' || q.type === 'explore';
      const canBuild = w.mechanics.interactions.includes('build-house');
      let houses = new Set(w.houses);
      const site = (id: string) => canBuild && w.nodes.find(n => n.id === id)?.lot;
      const draftId = result.id;
      const index = (id: string) => w.nodes.findIndex((n) => n.id === id);
      const name = (id: string) => labels[w.nodes[index(id)].part] + ' ' + (index(id) + 1) + (houses.has(id) ? ' · Дом' : site(id) ? ' · Участок' : '');
      const objective =
        q.type === 'light'
          ? 'Собирай тепло в кратере и у отдушин. Зажги все маяки.'
          : q.type === 'find'
            ? 'Найди всех малышей. Щекотка меняет тропы великана.'
            : q.type === 'build' ? 'Найди участок и построй дом. Можно строить сколько захочешь.'
            : q.type === 'explore' ? 'Гуляй куда хочется. Здесь нет финиша.'
            : 'Забери китёнка и вернись в лагуну. По пути пополняй воздух.';
      const heading = node('h2', w.title);
      play.append(heading, node('p', objective), field, msg, moves, tools, note);
      if (result.author) heading.after(node('p', 'Автор: ' + result.author));
      if (result.sourceId) heading.after(link('Оригинальная карта', journeyPublicationPath(result.sourceId), 'button quiet'));
      if (publication !== null) {
        const sharing = gameSharing({
          path: journeyPublicationPath,
          publicView: true,
          copy: options.signedIn ? async () => {
            const copy = await api<Draft>(publications + encodeURIComponent(publication) + '/copy', {});
            if (rev !== turn) return;
            (options.navigate ?? (path => location.assign(path)))(journeyDraftPath(copy.id));
          } : undefined,
          signIn: options.signedIn ? undefined : options.signIn ?? '/',
        });
        sharing.update(publication);
        play.append(sharing.panel);
      } else if (!sample) {
        const sharing = gameSharing({
          path: journeyPublicationPath,
          publish: () => api<{ id: string }>('/v6/world3d/' + encodeURIComponent(draftId) + '/publish', {}),
          remove: id => removePublication(publications, id),
        });
        sharing.update(result.publicationId ?? null);
        play.append(sharing.panel);
      }
      const controls = node('p', undefined, 'route-controls');
      field.after(controls);
      if (!sample && publication === null) {
        const changes = node('section', undefined, 'route-edit');
        const editForm = node('form'), command = node('input');
        command.placeholder = 'Что изменить в мире?';
        command.setAttribute('aria-label', 'Правка мира');
        command.required = true;
        command.maxLength = 300;
        const revise = (text: string) => {
          if (text.trim()) void create(undefined, { baseId: draftId, text: text.trim(), editOnly: true });
        };
        editForm.onsubmit = event => { event.preventDefault(); revise(command.value); };
        editForm.append(command, button('Изменить', 'primary'));
        changes.append(node('h2', 'Измени эту карту'), editForm);
        const picks = node('div');
        if (q.type !== 'build') picks.append(button('Строить дома', 'quiet', () => revise('Хочу строить дома')));
        if (q.type !== 'explore') picks.append(button('Без задания', 'quiet', () => revise('Убери задание')));
        if (sandbox) picks.append(button('Вернуть задание', 'quiet', () => revise('Верни задание, оставь дома')));
        if (result.parentId) picks.append(link('Предыдущая версия', '/lab?world=journey&map=' + result.parentId, 'button quiet'));
        changes.append(picks);
        play.append(changes);
      }
      function choose(i: number) {
        if (play.inert) return;
        const opt = choices(w, stack.at(-1)!)[i];
        if (opt) {
          stack.push(opt.next);
          draw();
        }
      }
      function flatView() {
        view?.dispose();
        view = undefined;
        controls.textContent = '';
        field.replaceChildren(node('p', 'Карта недоступна. Выбирай путь кнопками ниже.'));
        field.classList.add('flat');
      }
      function drawMap() {
        view?.dispose();
        try {
          view = module.drawWorld(field, w, (id) =>
            choose(choices(w, stack.at(-1)!).findIndex((c) => !c.step.act && c.step.to === id)),
            () => { flatView(); draw(); }
          );
          view.setMode(free ? 'free' : 'step');
        } catch {
          flatView();
        }
      }
      drawMap();
      function draw() {
        const s = stack.at(-1)!,
          options = choices(w, s),
          won = complete(w, s);
        const info =
          q.type === 'light'
            ? 'Тепло ' +
              s.heat +
              ' · нужно ' +
              w.mechanics.heat!.need +
              ' · маяки ' +
              s.collected.length +
              '/' +
              q.beacons.length
            : q.type === 'find'
              ? (s.awake ? 'Великан проснулся' : 'Великан спит') +
                ' · ' +
                s.collected.length +
                '/' +
                q.targets.length
              : sandbox ? (canBuild ? 'Домов · ' + houses.size : 'Свободная прогулка')
              : s.escort
                ? 'Воздуха на ' + s.air + ' м'
                : 'Ищи китёнка';
        msg.textContent = won ? 'Получилось! Пройдено ' + s.distance + ' м' : name(s.at) + ' · ' + info;
        note.textContent = !won && !options.length ? 'Тупик. Отмени последний ход.' : '';
        view?.update(
          s,
          options.filter((c) => !c.step.act).map((c) => c.step.to)
        );
        moves.replaceChildren();
        tools.replaceChildren();
        if (site(s.at)) {
          moves.append(button(houses.has(s.at) ? 'Убрать дом' : 'Построить дом', 'primary', () => {
            if (publication === null) {
              void create(undefined, { baseId: draftId, house: s.at, history: stack });
              return;
            }
            const changed = toggleHouse(w, s.at);
            if (!changed) return;
            w = changed;
            houses = new Set(w.houses);
            if (view) drawMap();
            draw();
          }));
        }
        options.forEach(({ step, next }, i) => {
          const text =
            step.act === 'light'
              ? 'Зажечь маяк'
              : step.act === 'take'
                ? q.type === 'find'
                  ? 'Позвать малыша'
                  : 'Позвать китёнка'
                : step.act === 'toggle'
                  ? s.awake
                    ? 'Усыпить'
                    : 'Разбудить'
                  : name(step.to) + ' · ' + (next.distance - s.distance) + ' м';
          moves.append(button(text, step.act ? 'primary' : 'quiet', () => choose(i)));
        });
        if (stack.length > 1)
          tools.append(
            button('Назад', 'quiet', () => {
              stack.pop();
              draw();
            })
          );
        if (!won && !sandbox)
          tools.append(
            button('Подсказка', 'quiet', () => {
              const onTrack = stack
                .slice(1)
                .every((s, i) => route[i]?.to === s.at && (!route[i].act || s.at === stack[i].at));
              const next = route[stack.length - 1];
              const i =
                onTrack && next
                  ? options.findIndex((c) => c.step.to === next.to && c.step.act === next.act)
                  : -1;
              if (i < 0) {
                note.textContent = 'Ты нашёл другой путь. Вернись на шаг или начни сначала для подсказки.';
                return;
              }
              moves.children[i].classList.add('route-hint');
            })
          );
        tools.append(
          button('Сначала', 'quiet', () => {
            stack.length = 1;
            draw();
          })
        );
        if (view) {
          controls.textContent = free ? 'Веди джойстик к соседней точке или нажми на неё.' : 'Выбери следующую точку на карте или внизу.';
          tools.append(button('Повернуть', 'quiet', () => view?.rotate()),
            button(free ? 'По шагам' : 'Джойстик', 'quiet', () => {
              free = !free;
              view?.setMode(free ? 'free' : 'step');
              draw();
            }));
        }
        if (won && !sample && publication === null) tools.append(link('Новый мир', '/lab?world=journey', 'button primary'));
      }
      draw();
    } catch (e) {
      if (turn === rev) {
        if (publication !== null && e instanceof ApiError && e.status === 404) {
          error.textContent = 'Эта карта больше недоступна.';
        } else {
          error.textContent = e instanceof Error ? e.message : 'Не удалось собрать мир.';
          if (publication !== null) error.append(' ', button('Повторить', 'quiet', () => void create()));
        }
      }
    } finally {
      if (turn === rev) { start.disabled = false; play.inert = false; }
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    void create();
  };
  if (publication !== null) void create();
  else if (sample) void create('preview');
  else if (current) void create(current);
  else if (idea) void create();
  return () => {
    rev++;
    view?.dispose();
  };
}
