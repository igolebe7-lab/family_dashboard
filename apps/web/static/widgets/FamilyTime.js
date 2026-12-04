// FamilyTime for Scriptable. No account password or secret belongs in this file.
const origin = 'https://147.45.136.245'
const today = origin + '/app/today'
const prefix = 'familytime.widget.v1.'
const cname = x => prefix + encodeURIComponent((x || '').trim().toLowerCase() || 'основной')
const del = k => { if (Keychain.contains(k)) Keychain.remove(k) }
async function request(path, key, code) {
  const req = new Request(origin + '/api/familytime/widgets/' + path)
  req.timeoutInterval = 10
  req.onRedirect = () => null
  req.headers = code ? {'Content-Type':'application/json'} : {'X-Widget-Key':key}
  if (code) { req.method = 'POST'; req.body = JSON.stringify({code}) }
  let body
  try { body = await req.loadString() }
  catch(e) { e.status=req.response?.statusCode; throw e }
  const status = req.response.statusCode
  if (status !== 200) { const e = new Error(status === 401 || status === 403 ? 'Код устарел или доступ отключён.' : 'Сервер временно недоступен.'); e.status = status; throw e }
  return JSON.parse(body)
}
async function pair() {
  const a = new Alert(); a.title = 'Подключить FamilyTime'
  a.message = 'Введите код из профиля. Для первого виджета оставьте имя «Основной». Для второго задайте другое имя.'
  a.addTextField('Одноразовый код'); a.addTextField('Имя настройки', 'Основной')
  a.addAction('Подключить'); a.addCancelAction('Отмена')
  if (await a.presentAlert() < 0) return null
  const code = a.textFieldValue(0).trim(), k = cname(a.textFieldValue(1))
  if (!code) throw new Error('В профиле FamilyTime нажмите «Получить код».')
  const {key} = await request('exchange', null, code)
  if (!key) throw new Error('Не получен ключ подключения.')
  del(k+'.cache'); Keychain.set(k,key); return k
}
const ink = Color.dynamic(new Color('#162C28'),new Color('#ECF5F0'))
const muted = Color.dynamic(new Color('#4F6761'),new Color('#B0C7BF'))
const accent = Color.dynamic(new Color('#246750'),new Color('#9ADEBD'))
function text(parent,s,font,color=ink,lines=1) {
  const t = parent.addText(s); t.font=font; t.textColor=color; t.lineLimit=lines; t.minimumScaleFactor=0.85; return t
}
async function render(k,family) {
  const w = new ListWidget(); w.setPadding(12,14,12,14)
  w.backgroundColor = Color.dynamic(new Color('#F2F7F1'),new Color('#192E28'))
  w.url=today; w.refreshAfterDate=new Date(Date.now()+15*60000)
  let d,stale=false
  if (Keychain.contains(k)) {
    try { d=await request('today',Keychain.get(k)); Keychain.set(k+'.cache',JSON.stringify(d)) }
    catch(e) {
      if (e.status===401 || e.status===403) {del(k);del(k+'.cache')}
      else if (Keychain.contains(k+'.cache')) {
        const cached=JSON.parse(Keychain.get(k+'.cache'))
        if (Date.parse(cached.validUntil)>Date.now() && Date.now()-Date.parse(cached.updated)<2*3600000) {d=cached;stale=true}
      }
    }
  }
  const small=family==='small',lock=String(family).startsWith('accessory')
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
if(config.runsInWidget) {
  Script.setWidget(await render(cname(args.widgetParameter),config.widgetFamily))
} else {
  try {const k=await pair(); if(k) await (await render(k,'medium')).presentMedium()}
  catch(e){const a=new Alert();a.title='Не удалось подключить';a.message=e.message;a.addAction('Закрыть');await a.presentAlert()}
}
Script.complete()
