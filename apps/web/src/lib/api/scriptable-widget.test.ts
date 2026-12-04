import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const script = readFileSync(new URL('../../../static/widgets/FamilyTime.js', import.meta.url), 'utf8');
const key = 'familytime.widget.v1.' + encodeURIComponent('основной');
const row = { title: 'Рисование', name: 'Ева', clock: '17:00', day: 'Сегодня', href: '/app/items/i?occurrence=o' };
const data = { rows: [row], label: 'Семья', updated: new Date().toISOString(), validUntil: new Date(Date.now()+3600000).toISOString(), clock: '16:40' };
const full = {...data, agenda:{current:[{...row,clock:'15:00',endClock:'18:00'}],next:[{...row,day:'Завтра'}],
  date:'2026-12-04', attention:[{...row,note:'На проверке',title:'Рюкзак'}], child:false,more:4,moreDate:'2026-12-05'}};
it('shows actionable work details on the home screen and links the card to its occurrence',async()=>{
  const task={...row,title:'Подготовить рыбу',work:{status:'assigned',priority:'high',description:'К ужину',place:'Кухня',total:3,done:1,steps:['Разморозить','Приправить'],assignees:['Ева'],approval:true,points:5}};
  const w=await widget('large',200,data,{...full,agenda:{...full.agenda,next:[task],attention:[],more:0}});
  const content=w.labels.join(' ');
  for(const s of ['Подготовить рыбу','Важно','К ужину','Кухня','Чек-лист: 1 из 3','Разморозить','Приправить','5 балл'])expect(content).toContain(s);
  expect(w.stacks.some(s=>s.url.endsWith(task.href))).toBe(true);
});
it('preserves every title and trims detail on a full day',async()=>{
  const rows=Array.from({length:7},(_,i)=>({...row,title:'Дело '+i,href:'/app/items/'+i,note:'Важно',
    work:{status:'assigned',description:'Длинное описание '.repeat(8),steps:['Первый шаг','Второй шаг']}}));
  const w=await widget('large',200,data,{...full,agenda:{...full.agenda,current:rows.slice(0,2),next:rows.slice(2,5),attention:rows.slice(5)}});
  for(const r of rows)expect(w.labels.filter(label=>label===r.title)).toHaveLength(1);
  expect(w.labels).not.toContain('Второй шаг');expect(w.labels).toContain('Ещё 4 записи ›');
});
async function widget(family: string, status = 200, cached = data, expanded:unknown=full, prior?:typeof full, name='FamilyTime',accessory=false,runsInWidget=true) {
  const keys = new Map([[key,'opaque'],[key+'.cache',JSON.stringify(cached)]]);
  if(prior)keys.set(key+'.large',JSON.stringify(prior));
  const labels:string[] = [], stacks:Stack[] = [],requests:string[]=[];
  class Stack {
    url = '';
    addStack(){ const s=new Stack();stacks.push(s);return s; }
    addText(s:string){labels.push(s);return {};}
    centerAlignContent(){} layoutVertically(){} setPadding(){} addSpacer(){} presentLarge(){root=this;}
  }
  let root = new Stack();
  await runInNewContext('(async()=>{'+script+'})()', {
    config:{runsInWidget,widgetFamily:family,runsInAccessoryWidget:accessory},args:{}, Keychain:{contains:keys.has.bind(keys),get:keys.get.bind(keys),set:keys.set.bind(keys),remove:keys.delete.bind(keys)},
    Request:class{constructor(readonly url:string){requests.push(url)}response={statusCode:status};loadString(){return JSON.stringify(this.url.endsWith('size=large')?expanded:data);}},
    LinearGradient:class{},
    ListWidget:Stack, Color:class{static dynamic(){return {};}},
    Font:{systemFont:()=>0,semiboldSystemFont:()=>0,mediumSystemFont:()=>0,boldSystemFont:()=>0},
    Script:{name:()=>name,setWidget:(w:Stack)=>{root=w;},complete(){}}
  });
  return {keys,labels,stacks,root,requests};
}
it.each(['FamilyTime День','FamilyTime день'])('opens %s preview without a pairing prompt or exchange',async name=>{
  const w=await widget('large',200,data,full,undefined,name,false,false);
  expect(w.labels).toContain('День семьи');expect(w.requests).toEqual(['https://147.45.136.245/api/familytime/widgets/today?size=large']);
});
it('persists proof before exchange and reuses it if the reply was lost',async()=>{
  const keys=new Map([[key,'existing']]);const bodies:string[]=[];
  const saved={code:'TEST',proof:'8f63042c-ebda-4a2d-b1ab-4839853d4c40',until:Date.now()+60000};
  keys.set(key+'.pending',JSON.stringify(saved));
  const ctx={k:key,saved,Keychain:{contains:keys.has.bind(keys),get:keys.get.bind(keys),set:keys.set.bind(keys),remove:keys.delete.bind(keys)},
    Request:class{body='';response={statusCode:200};loadString(){bodies.push(this.body);if(bodies.length<=2)throw new Error('timeout');return '{"key":"paired"}';}}};
  const run=()=>runInNewContext('(async()=>{'+script.split('const ink =')[0]+';return finishPair(k,pending(k))})()',ctx);
  await expect(run()).rejects.toThrow('Попытка сохранена');
  expect(keys.get(key)).toBe('existing');expect(keys.has(key+'.pending')).toBe(true);
  await run();expect(keys.get(key)).toBe('paired');expect(keys.has(key+'.pending')).toBe(false);
  expect(bodies).toHaveLength(3);expect(new Set(bodies).size).toBe(1);
});
it.each(['FamilyTime День','FamilyTime день'])('renders %s without exposing titles on the Lock Screen',async name=>{
  expect((await widget('medium',200,data,full,undefined,name)).labels).toContain('День семьи');
  for(const [f,accessory] of [['accessoryRectangular',false],['',true]] as const){
    const w=await widget(f,200,data,full,undefined,name,accessory);
    expect(w.labels).toEqual(['Следующее · 17:00']);expect(w.requests[0]).toMatch(/widgets\/today$/);
  }
});
it.each(['large','extraLarge','extraLargePortrait'])('never renders a compact timeline for %s on the Home Screen',async family=>{
  const live=await widget(family);expect(live.labels).toContain('День семьи');
  const missing=await widget(family,200,data,data);
  expect(missing.labels).toContain('День семьи');expect(missing.labels).not.toContain(row.title);
  const offline=await widget(family,503);
  expect(offline.labels).toContain('День семьи');
  const preserved=await widget(family,200,data,data,full);
  expect(preserved.labels).toContain('Нужно внимание');expect(preserved.labels).toContain('Обновлено в 16:40');
  expect(JSON.parse(preserved.keys.get(key+'.large')!)).toEqual(full);
});
it('uses the existing device, requests one expanded snapshot and keeps the compact cache intact',async()=>{
  const w=await widget('large');
  expect(w.requests).toEqual(['https://147.45.136.245/api/familytime/widgets/today?size=large']);
  expect(w.keys.get(key)).toBe('opaque');
  expect(JSON.parse(w.keys.get(key+'.cache')!)).toEqual(data);
  expect(w.labels).toEqual(expect.arrayContaining(['День семьи','Сейчас','15:00–18:00','Завтра','Нужно внимание','На проверке','Рюкзак','Ещё 4 записи ›']));
  expect(w.stacks.some(s=>s.url.endsWith('?occurrence=o'))).toBe(true);
  expect((await widget('medium')).requests[0]).toMatch(/widgets\/today$/);
  expect((await widget('large',503)).labels).not.toContain(row.title);
});
it('opens the actual occurrence in small and medium sizes', async()=>{
  expect((await widget('small')).root.url).toMatch(/occurrence=o$/);
  expect((await widget('medium')).stacks.some(s=>s.url.endsWith('occurrence=o'))).toBe(true);
});
it('keeps names and titles off the lock screen', async()=>{
  expect((await widget('accessoryRectangular')).labels.join()).toBe('Следующее · 17:00');
});
it('distinguishes a fresh offline snapshot, a stale snapshot and revoked access',async()=>{
  expect((await widget('medium',503)).labels).toContain('Обновлено в 16:40');
  expect((await widget('medium',503,{...data,validUntil:new Date(0).toISOString()})).labels).not.toContain(row.title);
  const rejected=await widget('medium',403);
  expect(rejected.keys.size).toBe(0);
  expect(rejected.labels).not.toContain(row.title);
});
