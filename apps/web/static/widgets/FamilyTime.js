// FamilyTime for Scriptable. No account password or secret belongs in this file.
const origin = 'https://147.45.136.245'
const today = origin + '/app/today'
const prefix = 'familytime.widget.v1.'
const cname = x => prefix + encodeURIComponent((x || '').trim().toLowerCase() || 'основной')
const del = k => { if (Keychain.contains(k)) Keychain.remove(k) }
async function request(path, key, pairing) {
  const req = new Request(origin + '/api/familytime/widgets/' + path)
  req.timeoutInterval = pairing ? 25 : 10
  req.onRedirect = () => null
  req.headers = pairing ? {'Content-Type':'application/json'} : {'X-Widget-Key':key}
  if (pairing) { req.method = 'POST'; req.body = JSON.stringify(pairing) }
  let body
  try { body = await req.loadString() }
  catch(e) { e.status=req.response?.statusCode; throw e }
  const status = req.response.statusCode
  if (status !== 200) { const e = new Error(status === 401 || status === 403 ? 'Код устарел или доступ отключён.' : 'Сервер временно недоступен.'); e.status = status; throw e }
  return JSON.parse(body)
}
function pending(k){
  if(!Keychain.contains(k+'.pending'))return null
  const saved=JSON.parse(Keychain.get(k+'.pending'))
  if(saved.until>Date.now())return saved
  del(k+'.pending');return null
}
async function finishPair(k,saved){
  for(let n=0;n<2;n++){
    let response
    try {response=await request('exchange',null,{code:saved.code,proof:saved.proof})}
    catch(e){
      if(e.status>=400 && e.status<500){
        if(e.status===401||e.status===403)del(k+'.pending')
        throw e
      }
      if(n===0)continue
      throw new Error('Сервер не ответил. Попытка сохранена: повторите запуск с тем же именем настройки, пока действует код.')
    }
    if(!response?.key)throw new Error('Не получен ключ подключения.')
    del(k+'.cache');del(k+'.large');Keychain.set(k,response.key);del(k+'.pending')
    return k
  }
}
async function pair() {
  const a = new Alert(); a.title = 'Подключить FamilyTime'
  a.message = 'Введите код из профиля. Для первого виджета оставьте имя «Основной». Для второго задайте другое имя.'
  a.addTextField('Одноразовый код'); a.addTextField('Имя настройки', 'Основной')
  a.addAction('Подключить'); a.addCancelAction('Отмена')
  if (await a.presentAlert() < 0) return null
  const code = a.textFieldValue(0).trim(), k = cname(a.textFieldValue(1))
  if (!code) throw new Error('В профиле FamilyTime нажмите «Получить код».')
  let saved=pending(k)
  if(!saved||saved.code!==code){
    saved={code,proof:UUID.string().toLowerCase(),until:Date.now()+10*60000}
    Keychain.set(k+'.pending',JSON.stringify(saved))
  }
  return await finishPair(k,saved)
}
const ink = Color.dynamic(new Color('#162C28'),new Color('#ECF5F0'))
const muted = Color.dynamic(new Color('#4F6761'),new Color('#B0C7BF'))
const accent = Color.dynamic(new Color('#246750'),new Color('#9ADEBD'))
function text(parent,s,font,color=ink,lines=1) {
  const t = parent.addText(s); t.font=font; t.textColor=color; t.lineLimit=lines; t.minimumScaleFactor=0.85; return t
}
function drawDay(w,d,stale) {
  const tone=(light,dark)=>Color.dynamic(new Color(light),new Color(dark))
  const gradient=new LinearGradient()
  gradient.colors=[tone('#FCFDFA','#243E4A'),tone('#F1F4ED','#081D27'),tone('#EAE7EF','#27273C')]
  gradient.locations=[0,.58,1];w.backgroundGradient=gradient
  const a=d.agenda
  const dayLink=date=>today+'?date='+date+'&view=day'
  const title=w.addStack();title.centerAlignContent();title.url=dayLink(a.date)
  text(title,'День семьи',Font.boldSystemFont(21));title.addSpacer()
  const badge=title.addStack();badge.cornerRadius=9;badge.setPadding(3,7,3,7)
  badge.backgroundColor=tone('#DFEDE3','#25483F')
  text(badge,d.label==='Семья'?'FamilyTime':d.label,Font.semiboldSystemFont(11),accent)
  const stamp=new Date(a.date+'T12:00:00Z').toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})
  text(w,stamp,Font.mediumSystemFont(12),muted).url=dayLink(a.date)
  const colors={green:'#44956F',blue:'#498ABB',lavender:'#9273BD',peach:'#CA7959',yellow:'#AD8939'}
  const statuses={todo:'Нужно сделать',assigned:'Назначено',accepted:'Принято',in_progress:'В работе',done:'На проверке',rejected:'Нужно поправить',overdue:'Просрочено'}
  function workLines(r) {
    const v=r.work, progress=v.total?'Чек-лист: '+(v.done||0)+' из '+v.total:''
    const priority={urgent:'Срочно',high:'Важно',low:'Низкий приоритет'}[v.priority]
    const state=[priority,statuses[v.status]!==r.note&&statuses[v.status],progress].filter(Boolean).join(' · ')
    const due=v.due?'Срок: '+v.due:''
    const reminder=Number.isInteger(v.reminder)?(v.reminder===0?'Напомнить в срок':'Напомнить за '+v.reminder+' мин'):''
    const reward=v.points?'После проверки: '+v.points+' '+(v.points%100>=11&&v.points%100<=14?'баллов':v.points%10===1?'балл':v.points%10>=2&&v.points%10<=4?'балла':'баллов'):''
    return [
      [state||'Дело',accent], [v.reason&&'Поправить: '+v.reason,ink], [due,muted],
      [v.description,ink], ...((v.steps||[]).map(s=>['□  '+s,ink])),
      [v.place&&'Место: '+v.place,muted], [reward||(v.approval&&'Нужна проверка родителя'),muted],
      [reminder,muted], [v.assignees?.length>1&&v.assignees.join(', '),muted]
    ].filter(x=>x[0])
  }
  const rows=[...a.attention,...a.current,...a.next], work=rows.filter(r=>r.work)
  const lines=new Map(work.map(r=>[r,workLines(r)])), limits=new Map()
  // Share the remaining height; a busy day still keeps every scheduled title.
  let budget=Math.max(0,12-rows.length-(rows.length>4?rows.length-3:0)-(d.birthday||a.more||stale?1:0))
  for(let n=0;budget>0&&work.some(r=>lines.get(r).length>n);n++){
    for(const r of work)if(budget&&lines.get(r).length>n){limits.set(r,n+1);budget--}
  }
  function section(label,rows,kind) {
    if(!rows.length)return
    w.addSpacer(7)
    const glass=kind==='current'
    const panel=glass?w.addStack():w
    if(glass){
      panel.layoutVertically();panel.backgroundColor=tone('#FAFCF9','#233F4D');panel.cornerRadius=12
      panel.borderWidth=.8;panel.borderColor=tone('#DBE5DB','#56717D');panel.setPadding(5,9,5,9)
    }
    text(panel,label,Font.boldSystemFont(12),kind==='attention'?tone('#7D4F32','#EDBD97'):accent)
    for (const r of rows) {
      panel.addSpacer(3)
      const count=limits.get(r)||0
      const card=count?panel.addStack():panel
      if(count){
        card.layoutVertically();card.url=origin+r.href;card.cornerRadius=9
        card.backgroundColor=tone('#EAF3EC','#213F3D')
        card.setPadding(rows.length>4?2:6,8,rows.length>4?2:6,8)
      }
      const line=card.addStack();line.centerAlignContent();line.url=origin+r.href
      const clock=r.endClock?r.clock+'–'+r.endClock:r.clock
      text(line,kind==='attention'?r.note:clock,Font.semiboldSystemFont(12),muted);line.addSpacer(6)
      text(line,r.title,Font.semiboldSystemFont(14),ink,rows.length<=3?2:1)
      line.addSpacer()
      if(r.name){
        line.addSpacer(4)
        const tint=/^#[0-9a-f]{6}$/i.test(r.tint||'')?r.tint:colors[r.color]||'#719382'
        text(line,'●',Font.systemFont(9),new Color(tint));line.addSpacer(3)
        const names=r.work?.assignees
        text(line,names?.length>1?names[0]+' +'+(names.length-1):r.name,Font.mediumSystemFont(11),muted)
      }
      for(const [label,color] of (lines.get(r)||[]).slice(0,count)){
        card.addSpacer(2)
        text(card,label,Font.mediumSystemFont(12),color,rows.length<=3&&label===r.work.description?2:1)
      }
    }
  }
  section('Сейчас',a.current,'current')
  section(a.next[0]?.day==='Завтра'?'Завтра':'Дальше сегодня',a.next,'next')
  section(a.child?'Мои дела':'Нужно внимание',a.attention,'attention')
  if(!a.current.length&&!a.next.length&&!a.attention.length){
    w.addSpacer();text(w,'Свободный день',Font.boldSystemFont(20))
    text(w,'Ближайших записей нет',Font.mediumSystemFont(13),muted)
  }
  w.addSpacer()
  if(d.birthday)text(w,d.birthday,Font.semiboldSystemFont(12),accent).url=dayLink(a.birthdayDate)
  else if(a.more){
    const n=a.more,word=n%100>=11&&n%100<=14?'записей':n%10===1?'запись':n%10>=2&&n%10<=4?'записи':'записей'
    text(w,'Ещё '+n+' '+word+' ›',Font.semiboldSystemFont(12),accent).url=dayLink(a.moreDate)
  }
  if(stale)text(w,'Обновлено в '+d.clock,Font.mediumSystemFont(11),muted)
}
async function render(k,family) {
  const w = new ListWidget(); w.setPadding(12,14,12,14)
  w.backgroundColor = Color.dynamic(new Color('#F2F7F1'),new Color('#192E28'))
  w.url=today; w.refreshAfterDate=new Date(Date.now()+15*60000)
  const large=['large','extraLarge','extraLargePortrait'].includes(family),cache=k+(large?'.large':'.cache')
  const usable=value=>large
    ? !!value?.agenda?.date && ['current','next','attention'].every(field=>Array.isArray(value.agenda[field]))
    : Array.isArray(value?.rows)
  let d,stale=false
  if (Keychain.contains(k)) {
    try {
      const live=await request(large?'today?size=large':'today',Keychain.get(k))
      if(!usable(live))throw new Error('Неполная сводка')
      d=live; Keychain.set(cache,JSON.stringify(d))
    }
    catch(e) {
      if (e.status===401 || e.status===403) {del(k);del(k+'.cache');del(k+'.large')}
      else if (Keychain.contains(cache)) {
        let cached
        try {cached=JSON.parse(Keychain.get(cache))} catch {del(cache)}
        if (usable(cached) && Date.parse(cached.validUntil)>Date.now() && Date.now()-Date.parse(cached.updated)<2*3600000) {d=cached;stale=true}
      }
    }
  }
  const small=family==='small',lock=String(family).startsWith('accessory')
  if(large){
    if(d){drawDay(w,d,stale);return w}
    text(w,'День семьи',Font.boldSystemFont(21));w.addSpacer(8)
    const connected=Keychain.contains(k)
    text(w,connected?'Нет свежей сводки':'Подключение не найдено',Font.semiboldSystemFont(16),ink,2)
    text(w,connected?'Проверьте сеть и откройте предпросмотр в Scriptable.':'Проверьте поле Parameter: оно должно совпадать с работающим виджетом.',Font.mediumSystemFont(13),muted,3)
    if(!connected)w.url=origin+'/app/settings/widgets'
    return w
  }
  if(lock){text(w,d?.rows?.length?'Следующее · '+d.rows[0].clock:'FamilyTime',Font.mediumSystemFont(13));return w}
  const header=w.addStack()
  header.url=today
  text(header,d?.label || 'FamilyTime',Font.boldSystemFont(14),accent)
  w.addSpacer(6)
  if (!d) {
    text(w,Keychain.contains(k)?'Нет свежих данных':'Подключите виджет',Font.semiboldSystemFont(16),ink,2)
    if(!Keychain.contains(k)) w.url=origin+'/app/settings/widgets'
    return w
  }
  const first=d.rows[0]
  if(small && first) {
    text(w,(first.started?'Сейчас':first.day)+' · '+first.clock,Font.semiboldSystemFont(14),muted)
    w.addSpacer(4);text(w,first.title,Font.boldSystemFont(19),ink,2)
    const sub=[first.name,first.endClock?'до '+first.endClock:''].filter(Boolean).join(' · ')
    if(sub)text(w,sub,Font.mediumSystemFont(12),muted)
    w.url=origin+first.href
  } else if (first) {
    const palette={green:'#44956F',blue:'#498ABB',lavender:'#9273BD',peach:'#CA7959',yellow:'#AD8939'}
    for (const r of d.rows) {
      const row=w.addStack();row.centerAlignContent();row.url=origin+r.href
      text(row,r.clock,Font.semiboldSystemFont(14),accent); row.addSpacer(7)
      text(row,'●',Font.systemFont(10),new Color(palette[r.color]||'#719382'));row.addSpacer(5)
      text(row,r.title,Font.semiboldSystemFont(14));row.addSpacer(5)
      if(r.name)text(row,r.name,Font.systemFont(12),muted)
      w.addSpacer(3)
    }
    if(first.day==='Завтра')text(header,' · Завтра',Font.mediumSystemFont(13),muted)
  } else text(w,'Ближайших записей нет',Font.semiboldSystemFont(16),ink,2)
  w.addSpacer()
  const detail=[d.untimed?'Без времени: '+d.untimed:'',d.allDay?'Весь день: '+d.allDay:'',d.review?'На проверке: '+d.review:''].filter(Boolean).join(' · ')
  if(!small && detail)text(w,detail,Font.mediumSystemFont(11),muted)
  if(!small && d.birthday)text(w,d.birthday,Font.mediumSystemFont(11),muted)
  if(stale)text(w,'Обновлено в '+d.clock,Font.mediumSystemFont(11),muted)
  return w
}
const dayScript = /^familytime\s+день$/i.test(Script.name().trim())
if(config.runsInWidget) {
  const detected=config.widgetFamily
  const accessory=config.runsInAccessoryWidget || String(detected).startsWith('accessory')
  const family=accessory?'accessory':dayScript?'large':detected
  Script.setWidget(await render(cname(args.widgetParameter),family))
} else if(dayScript&&Keychain.contains(cname(''))){
  await (await render(cname(''),'large')).presentLarge()
} else {
  try {
    const menu=new Alert();menu.title='FamilyTime';menu.message='Для предпросмотра используйте имя настройки уже работающего виджета.'
    menu.addTextField('Имя настройки','Основной');menu.addAction('Посмотреть «День семьи»');menu.addAction('Подключить расписание');menu.addCancelAction('Отмена')
    const choice=await menu.presentAlert()
    if(choice===0){
      const k=cname(menu.textFieldValue(0))
      if(!Keychain.contains(k)){
        const saved=pending(k)
        if(saved)await finishPair(k,saved)
        else throw new Error('Для этого имени нет ключа. Введите имя из поля Parameter работающего виджета.')
      }
      await (await render(k,'large')).presentLarge()
    }else if(choice===1){const k=await pair();if(k)await (await render(k,'medium')).presentMedium()}
  }
  catch(e){const a=new Alert();a.title='Не удалось подключить';a.message=e.message;a.addAction('Закрыть');await a.presentAlert()}
}
Script.complete()
