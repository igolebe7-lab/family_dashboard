<script lang="ts">
  import { onMount } from 'svelte';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import WorkspacePage from '$lib/components/app/WorkspacePage.svelte';
  import { familyStore } from '$lib/stores/family.store';
  import { sessionStore } from '$lib/stores/session.store';
  import { getSelectableProfiles } from '$lib/utils/profile-access';
  import { createWidget, revokeWidget, widgetDevices } from '$lib/api/widgets.api';

  let mounted = false, busy = false, message = '', error = '', selection = '', code = '', pending = '', source = '';
  let devices: Awaited<ReturnType<typeof widgetDevices>>['devices'] = [];
  let revision = 0;
  $: family = $familyStore.activeFamily?.id || '';
  $: user = $sessionStore.user?.id;
  $: profiles = getSelectableProfiles($familyStore.members, user);
  $: own = profiles.find(m => m.user === user);
  $: if (mounted) reset(family, user);
  onMount(() => { mounted = true; fetch('/widgets/FamilyTime.js').then(async r => {if(r.ok) source = await r.text()}).catch(()=>{}); });
  function reset(f: string, u?: string) {
    revision++; code = ''; pending = ''; selection = ''; message = ''; error = ''; devices = []; busy = false;
    if (u && f) void load(f, revision);
  }
  async function load(f: string, rev: number) {
    try { const result = await widgetDevices(f); if (rev === revision) devices = result.devices; }
    catch { if(rev === revision) error = 'Не удалось загрузить подключения.'; }
  }
  async function change(id?: string) {
    if (busy || !own) return;
    const rev = revision; busy = true; error = ''; message = '';
    try {
      if(id) {await revokeWidget(id); if(rev===revision && pending===id) {code=''; pending='';}}
      else {const result = await createWidget(family, selection || own.id, !!selection); if(rev===revision){code=result.code;pending=result.id;}}
      if(rev===revision) await load(family, rev);
    } catch { if(rev===revision) error='Не удалось изменить подключение. Проверьте сеть и права профиля.'; }
    finally {if(rev===revision) busy=false;}
  }
  async function copy(value: string) {
    try {await navigator.clipboard.writeText(value); message='Скопировано';error='';}
    catch {error='Копирование недоступно. Выделите код вручную или откройте файл скрипта.';}
  }
</script>
<WorkspacePage activeRoute="/app/profile" title="Виджеты iPhone">
  <section class="family-panel family-form widget-settings">
    <a class="back-link" href="/app/profile"><ArrowLeft size={18} /> Профиль</a>
    <h1>Виджеты iPhone</h1>
    <h2>1. Добавьте скрипт</h2>
    <p>В Scriptable нажмите «+», вставьте скрипт и назовите его FamilyTime.</p>
    <div><button class="button button--ghost" disabled={!source} on:click={()=>copy(source)}>Скопировать скрипт</button> <a href="/widgets/FamilyTime.js" target="_blank" rel="noreferrer">Открыть файл</a></div>
    <details><summary>Обновить работающий виджет без нового кода</summary><p>Замените текст в существующем скрипте FamilyTime. Нажмите ▶ и выберите «Посмотреть „День семьи“». Для большого виджета на экране «Домой» выберите тот же скрипт и то же значение Parameter, что у работающего. Новый код не нужен.</p></details>
    <h2>2. Подключите расписание</h2>
    <label>Расписание<select bind:value={selection}><option value="">Вся семья</option>{#each profiles as m}<option value={m.id}>{m.displayName}</option>{/each}</select></label>
    <button class="button button--primary" disabled={!own || busy} on:click={()=>change()}>Получить код</button>
    {#if code}<p>Код на 10 минут: <strong>{code}</strong></p><button class="button button--ghost" on:click={()=>copy(code)}>Скопировать код</button>{/if}
    <p>При первом подключении запустите FamilyTime в Scriptable, нажмите «Подключить расписание» и вставьте код. Оставьте имя «Основной». На экране «Домой» добавьте виджет Scriptable нужного размера и выберите скрипт FamilyTime.</p>
    <details><summary>Второе расписание на том же iPhone</summary><p>Получите новый код для нужного профиля. При запуске скрипта укажите другое имя, например «Ева». У второго виджета откройте «Изменить виджет» и введите это имя в поле Parameter.</p></details>
    <h2>Подключения</h2>
    {#each devices as d (d.id)}
      <div class="device"><span><strong>{d.personal ? $familyStore.members.find(m=>m.id===d.member)?.displayName || 'Профиль' : 'Вся семья'}</strong><br/>{d.paired ? 'Подключён' : 'Ожидает кода'} · {new Date(d.created.replace(' ','T')).toLocaleString('ru-RU')}</span><button class="button button--ghost" disabled={busy} on:click={()=>change(d.id)}>Отключить</button></div>
    {:else}<p>Нет подключённых виджетов.</p>{/each}
    <button class="button button--ghost" disabled={busy || !family} on:click={()=>load(family,revision)}>Обновить список</button>
    {#if message}<p role="status">{message}</p>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
  </section>
</WorkspacePage>
<style>
  .widget-settings {max-width:42rem; min-width:0; overflow-wrap:anywhere}
  .widget-settings h2 {margin-top:.75rem}
  .device {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem}
</style>
