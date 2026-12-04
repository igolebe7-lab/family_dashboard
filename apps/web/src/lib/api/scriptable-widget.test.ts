import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const script = readFileSync(new URL('../../../static/widgets/FamilyTime.js', import.meta.url), 'utf8');
const key = 'familytime.widget.v1.' + encodeURIComponent('основной');
const row = { title: 'Рисование', name: 'Ева', clock: '17:00', day: 'Сегодня', href: '/app/items/i?occurrence=o' };
const data = { rows: [row], label: 'Семья', updated: new Date().toISOString(), validUntil: new Date(Date.now()+3600000).toISOString(), clock: '16:40' };
async function widget(family: string, status = 200, cached = data) {
  const keys = new Map([[key,'opaque'],[key+'.cache',JSON.stringify(cached)]]);
  const labels:string[] = [], stacks:Stack[] = [];
  class Stack {
    url = '';
    addStack(){ const s=new Stack();stacks.push(s);return s; }
    addText(s:string){labels.push(s);return {};}
    centerAlignContent(){} setPadding(){} addSpacer(){}
  }
  let root = new Stack();
  await runInNewContext('(async()=>{'+script+'})()', {
    config:{runsInWidget:true,widgetFamily:family},args:{}, Keychain:{contains:keys.has.bind(keys),get:keys.get.bind(keys),set:keys.set.bind(keys),remove:keys.delete.bind(keys)},
    Request:class{response={statusCode:status};loadString(){return JSON.stringify(data);}},
    ListWidget:Stack, Color:class{static dynamic(){return {};}},
    Font:{systemFont:()=>0,semiboldSystemFont:()=>0,mediumSystemFont:()=>0,boldSystemFont:()=>0},
    Script:{setWidget:(w:Stack)=>{root=w;},complete(){}}
  });
  return {keys,labels,stacks,root};
}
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
