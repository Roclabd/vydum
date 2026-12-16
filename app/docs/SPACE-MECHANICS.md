# Инвентаризация игровых механик

Список фиксирует механику, для которой есть исполняемая ветка/правило в engine, а не только слово в каталоге. Семейства `mix`, `act` и прежний графовый World3D — разные игры и интерфейсы; приведённые ниже 54 записи **не означают**, что каждая уже работает в процедурном свободном 3D-мире. `space.ts` задаёт данные нового генератора, но сам по себе не является доказательством реализованного взаимодействия. Контракт пространства содержит 5 типов передвижения и 8 типов заданий; это пока конфигурационные значения, их намеренно не прибавляю к фактическим gameplay-механикам.

| ID | Фактическая механика | Реализация | Проверка |
|---|---|---|---|
| mix-walk | Шаги по клеткам с выбором обычного шага или прыжка | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-slide | Скользить до препятствия либо остановиться через две клетки | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-duo | Движение напарников вместе или зеркально | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-rain | Распространять поток крестом или по диагонали | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-snake | Хвост следует за героем; рывок движет дальше обычного хода | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-echo | Запаздывающая копия/тень повторяет предыдущий ход | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-gravity | Падение после движения и толчок по вертикали | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-crate | Толкать либо тянуть ящик для сбора объектов | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-inertia | Набирать скорость тягой и гасить её торможением/стеной | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-rover | Рулить луноходом вперёд/назад с поворотом | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-blink | Чередовать шаг и прыжок в зависимости от фазы | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-boomerang | Бросить бумеранг, дождаться возврата и изменить направление | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-drill | Бурить стену прямо либо веером | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-wind | Периодический ветер смещает игрока | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-knight | Ходы шахматным конём либо по прямой | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-web | Прокладывать путь по нитям напрямую либо с углом | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-lights | Переключение света по соседним клеткам крестом или углом | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-beam | Отражать луч от зеркала для активации целей; обход по/против часовой | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-flood | Расти по области вширь либо ввысь, покрывая цели | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-stack | Сдвигать желе по ряду или столбцу до упора/стопки | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-portal | Переход между парными порталами | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-key-lock | Подбор ключа меняет проходимость замка | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-growth | Гриб толкает вперёд и позволяет пройти сквозь камень | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-ice | Льдина разрушается после ухода с неё | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-spring | Пружина добавляет движение после посадки | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-magnet | Магнит собирает звёзды по соседству | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-relay | Ведро заливает соседей и запускает другие вёдра | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-armor | Вулкан требует двух заливаний | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-safe | Проигрыш за намокание защищаемой пчелы | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| mix-moon | Луна становится целью после сбора остальных звёзд | `src/shared/mix/rules.ts` `src/shared/mix/engine.ts` | `test/mix.test.ts` |
| act-sleep | Тихо пройти рядом со спящим по коврику | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-carry | Нести предмет другу и передать при встрече | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-follow | Позвать малыша и сопровождать до дома | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-throw | Бросить предмет по прямой и попасть в цель | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-lever | Рычаг меняет состояние дверей | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-bridge | Поднять доску и положить мост над водой | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-shape | Менять размер: пролезать в щели или толкать камень | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-paint | Подобрать краску и раскрасить клетки соответствующего цвета | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-light | Выключатель меняет опасное освещение | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-swim | Течение переносит героя по направлению потока | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-hide | Патрульный замечает героя, если тот не спрятался в кустах | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-plant | Посадить семя, переждать рост и не затоптать росток | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-sort | Отнести предмет в коробку совпадающего цвета | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| act-fly | Ограниченный по ходам полёт на шарике над препятствием | `src/shared/act/rules.ts` `src/shared/act/engine.ts` | `test/act.test.ts` |
| graph-escort | Сопровождение персонажа между участками графа | `src/shared/v6/world3d-gen/contract.ts` `src/shared/journey.ts` | `test/v6-world3d-gen.test.ts` |
| graph-light-beacon | Перенос запаса тепла к маякам при его расходовании в пути | `src/shared/v6/world3d-gen/contract.ts` `src/shared/journey.ts` | `test/v6-world3d-gen.test.ts` |
| graph-build-house | Строительство на помеченном свободном участке и сохранение домов | `src/shared/v6/world3d-gen/generate.ts` `src/shared/v6/world3d-gen/contract.ts` | `test/v6-world3d-gen.test.ts` |
| graph-wake-giant | Менять состояние великана, открывая/закрывая связи графа | `src/shared/v6/world3d-gen/generate.ts` `src/shared/journey.ts` | `test/v6-world3d-gen.test.ts` |
| graph-find-cubs | Найти несколько малышей по id цели | `src/shared/v6/world3d-gen/contract.ts` `src/shared/journey.ts` | `test/v6-world3d-gen.test.ts` |
| variant-x-before-goal | Собрать x до цели | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-avoid-x | Не наступать на x | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-x-then-y | Посетить x перед y, затем достичь цели | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-y-then-x | Посетить y перед x, затем достичь цели | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-avoid-y | Не наступать на y | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-trigger-star | Первое событие звезды запускает одно закрытое правило | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-trigger-stars-2 | Вторая звезда запускает одно закрытое правило | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |
| variant-trigger-button | Нажатие кнопки запускает одно закрытое правило | `src/shared/variants/engine.ts` `src/shared/variants/ideas.ts` | `test/variants.test.ts` |

Проверки на ссылки и минимум 50 строк выполняет `test/space-bench.test.ts`. Перед расширением каталога следует сохранять семантическую разницу действия и добавлять переход состояния/проверку в движке, а не только новый визуальный тип или синоним.
