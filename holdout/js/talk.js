import { FOLK, JOBS, TRADE, STORY } from './npc.js';
import { ITEMS, QITEMS } from './items.js';

// Разговор с выжившим: карточка с репликой и двумя-шестью ответами-кнопками. Чистый модуль — проверяется в node.
//
// view(folk, who, node, ctx) → { say, ans: [{ text, act }] }. act — что делает кнопка:
//   { go: узел } — следующая реплика; { take: задание } — взять дело; { turnIn: задание } — сдать;
//   { trade: true } — страница обмена; { bye: true } — закончить.
// Узлы: 'hello' — первая встреча; 'hub' — обычное начало; 'offer' — выживший просит; 'remind' — про взятое дело;
// 'who' — о себе; 't:<тема>' — тема сюжета (открывает запись журнала STORY); 'done:<задание>' — благодарность.
// ctx — { ready(id) — дело выполнено }.

// Темы: ask — вопрос игрока, say — ответ; if(folk) — когда тема есть в списке; learn — запись журнала.
export const TOPICS = {
  vera: [
    { id: 'winter', ask: 'What happened to this place?', say: 'Three winters ago the delivery machines left their depots at night. They took the streets one by one, quietly — the first week people thought it was a strike. The radio said stay inside. Then the radio said nothing.', learn: 'winter' },
    { id: 'centre', ask: 'And the centre of the city?', if: (f) => f.s.log.includes('winter'), say: 'Everyone who walked there went for good. My husband too, the first winter, with a rucksack and a map. Whatever they built in the middle, it does not let people back out.', learn: 'centre' },
    { id: 'others', ask: 'Is anyone else alive?', say: (f) => (f.state('v2') === 'done' ? 'Tomas, by the avenue — the white ring by his door. And I hear there is someone on the market, but I have not been across in two years.' : 'One or two. Help me get through this week and I will tell you where.') },
  ],
  tomas: [
    { id: 'tone', ask: 'What do you hear on that radio?', say: 'Every night at three, a carrier tone. A minute, maybe less. And after it the patrols change their routes. They do not think, these machines — something tells them.', learn: 'tone' },
    { id: 'north', ask: 'Where does the tone come from?', if: (f) => f.s.log.includes('tone'), say: 'North. Past the Old market. I turned the aerial until it was loudest — it points right over the rooftops of the market, to the towers you can see on a clear day.', learn: 'north' },
    { id: 'avenue', ask: 'How do I get across the avenue?', say: (f) => (f.has('routes') ? 'Your map has the routes now. Cross where the barriers have a gap and no patrol is due.' : 'Through the gaps in the barriers, every twenty-odd metres. Mind the sentries — they shoot.') },
  ],
  ines: [
    { id: 'towers', ask: 'Tomas\'s brother wrote about a relay.', if: (f) => f.s.log.includes('relay'), say: 'He was right. I maintained it. Every machine in these districts takes its orders over the relay on top of the tallest tower on the Glass mile. We built it to route delivery traffic. It routes them now.', learn: 'towers' },
    { id: 'hub', ask: 'Who gives the orders?', if: (f) => f.s.log.includes('towers'), say: 'The hub — the old logistics centre in the middle of the city. The machines rebuilt it. The relay is its voice; the hub is the mouth. Nobody I know has seen inside.', learn: 'hub' },
    { id: 'market', ask: 'What is worth finding here?', say: 'The police station has rifles behind a steel door. Gun shops have parts. Pharmacies — medicine and chemicals. Every good door has its key in the other room of the same building: people are tidy, even when they run.' },
    { id: 'glass', ask: 'How do I get to the Glass mile?', if: (f) => f.has('glass'), say: 'North of the market the machines walled the road off. I will show you the way through when you are ready — and you will need a place to sleep over there. It is a long walk, and the towers are worse than this.' },
  ],
  marek: [
    { id: 'plaza', ask: 'How do I cross these plazas?', say: 'You do not, in the open. Marksmen on the tower roofs see the whole plaza: a red line on you, and two seconds later the shot. Go along the walls, under the arcades, from door to door.', learn: 'plaza' },
    { id: 'shelter', ask: 'Where can I sleep out here?', say: 'Anywhere you can bar — but the enforcers breach wood like paper. Steel on every shield and on the door, or you wake up with company. Bring the sheet metal from home: there is little left here.' },
    { id: 'bank', ask: 'What is worth finding on the Glass mile?', say: 'Banks: cored rounds in the vault, the guards kept them. Server halls: electronics and wire by the cabinet. Offices — paper, mostly. And there is a director in a yard to the north. Leave it alone till you have rounds for it.' },
  ],
  hollis: [
    { id: 'smog', ask: 'What is this smog?', say: 'The furnaces. They never let them go out. Without a mask you have a minute or two before your lungs give. A filter lasts a couple of hours — carry spares, the depots have them.', learn: 'smog' },
    { id: 'foundry', ask: 'What do the machines do with what they take?', if: (f) => f.s.log.includes('orders'), say: 'Melt it. Every truck from the Glass mile comes here, and the furnaces never go out. They are casting parts — bigger than anything walking now. They are building something.', learn: 'foundry' },
    { id: 'hulks', ask: 'How do you fight a hulk?', say: 'You do not, with anything less than tungsten. Its launcher is the weak spot — softer plate. Knock it off and it can only walk at you, slowly.' },
    { id: 'shelter', ask: 'Can a place hold out here?', say: 'Steel is not enough. Reinforced plate on every window and the door — sheet, screws, iron, and lots of it. Most who tried slept one night.' },
  ],
};

const BYE = { text: 'I have to go.', act: { bye: true } };
const BACK = { text: '…', act: { go: 'hub' } };
const say = (t, f) => (typeof t === 'function' ? t(f) : t);
export const needLine = (need) => Object.entries(need).map(([k, n]) => `${n} ${ITEMS[k].name.toLowerCase()}`).join(', ');

export function view(folk, who, node, ctx) {
  const F = FOLK[who];
  if (node === 'hello') {
    return { say: `${{ vera: '"Stop there. Hands where I can see them." A long look. "You are not one of them. Come in, shut the door — quietly."', tomas: '"Easy. Easy — I heard you on the stairs a minute ago, so did they, probably." He lowers a pipe. "Tomas. You came because of the ring on the wall?"', ines: '"Close the door." A woman by a boarded window, a lamp turned low. "So somebody can still walk the market. I am Ines."',
      marek: '"You walked the plaza? Then you are lucky or they let you." A grey man in a shirt and tie, three screens of green text behind him. "Marek. Ines sent you — she always said someone would come."',
      hollis: 'A rag over the mouth, goggles pushed up, a furnace roaring in what was a kitchen. "Out of the smog, quick. Hollis." A cough. "Marek\'s friend, are you?"' }[who]}`, ans: [{ text: 'Who are you?', act: { go: 'who' } }, { text: 'I am looking for a way to survive here.', act: { go: 'hub' } }] };
  }
  if (node === 'who') return { say: F.about, ans: [BACK] };
  if (node.startsWith('t:')) {
    const t = TOPICS[who].find((x) => x.id === node.slice(2));
    return { say: say(t.say, folk), ans: [BACK], learn: t.learn || null };
  }
  if (node.startsWith('done:')) {
    const J = JOBS[node.slice(5)];
    return { say: J.thanks, ans: [BACK] };
  }
  const act = folk.active(who), off = folk.offer(who);
  if (node === 'offer' && off) {
    const J = JOBS[off];
    return { say: J.ask, ans: [{ text: 'I will do it.', act: { take: off } }, { text: 'Not now.', act: { go: 'hub' } }] };
  }
  if (node === 'remind' && act) {
    const J = JOBS[act];
    return { say: `${J.remind}${J.kind === 'fetch' ? ` (${needLine(J.need)})` : ''}`, ans: [BACK] };
  }
  // начало: что сказать и что можно спросить
  const ans = [];
  if (act && ctx.ready(act)) ans.push({ text: `Here — ${JOBS[act].kind === 'fetch' ? 'what you asked for' : JOBS[act].kind === 'find' ? `the ${(QITEMS[JOBS[act].item.slice(2)]?.name || 'parcel').toLowerCase()}` : 'it is done'}.`, act: { turnIn: act } });
  else if (act) ans.push({ text: `About ${JOBS[act].title.toLowerCase()}…`, act: { go: 'remind' } });
  else if (off) ans.push({ text: 'Is there anything I can do?', act: { go: 'offer' } });
  // темы, ещё не открывшие свою запись журнала (и те, что без записи); всего кнопок — не больше шести
  const topics = TOPICS[who].filter((t) => !(t.if && !t.if(folk)) && !(t.learn && folk.s.log.includes(t.learn)));
  for (const t of topics.slice(0, 6 - ans.length - 2)) ans.push({ text: t.ask, act: { go: `t:${t.id}` } });
  if (TRADE[who]) ans.push({ text: 'Can we trade?', act: { trade: true } });
  ans.push(BYE);
  const done = Object.keys(JOBS).filter((id) => JOBS[id].who === who && folk.state(id) === 'done').length;
  const greet = act && ctx.ready(act) ? 'You have it?' : act ? 'Back already?' : done && !off ? 'There is nothing left I can ask of you. Stay alive.' : done ? 'Good to see you in one piece.' : 'Yes?';
  return { say: greet, ans };
}

// Проверка ссылок: каждый узел, на который ведёт кнопка, существует.
export function nodes(who) {
  const out = ['hello', 'hub', 'offer', 'remind', 'who', ...TOPICS[who].map((t) => `t:${t.id}`)];
  for (const id of Object.keys(JOBS)) if (JOBS[id].who === who) out.push(`done:${id}`);
  return out;
}

for (const who of Object.keys(TOPICS)) for (const t of TOPICS[who]) if (t.learn && !STORY[t.learn]) throw new Error(`topic ${who}.${t.id}: no story ${t.learn}`);
