import React, { useState } from 'react';
import { Activity, ArrowRight, Bot, Download, Ellipsis, FlaskConical, KeyRound, LogOut, Plus, Search, Trash2 } from 'lucide-react';
import { download, number, statusLabel, telegramHandle, uid } from './data';
import { BotMark, Brand, Button, Confirm, DataTable, Empty, Field, IconButton, Modal, PageHeader, PanelHeader, SectionTabs, Status } from './ui';
import { BotTable } from './Dashboard';
import { makeDemoCredential, validDemoPassword } from './local-store';
import { copiedWorkspace } from './workspace-mode';

export function Bots({ data, newBot, openBot, onActions }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState('list');
  const visible = data.bots.filter(bot => (filter === 'all' || filter === bot.status) && (bot.name + ' ' + bot.handle).toLowerCase().includes(query.toLowerCase()));
  return <>
    <PageHeader title="Мої боти" description="Створюйте ботів, відкривайте їхні сценарії та керуйте статусами.">
      <Button icon={Plus} variant="primary" onClick={newBot}>Створити бота</Button>
    </PageHeader>
    <section className="panel">
      <PanelHeader title="Усі боти" detail={visible.length + ' у списку'}>
        <SectionTabs label="Вигляд списку" values={[[ 'list','Таблиця' ], [ 'cards','Картки' ]]} value={view} onChange={setView} />
      </PanelHeader>
      <div className="table-filters"><label className="search-field"><Search size={17} /><input type="search" aria-label="Пошук бота" placeholder="Ім’я або Telegram" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <select aria-label="Статус бота" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Усі статуси</option>{Object.entries(statusLabel).map(([id,label]) => <option value={id} key={id}>{label}</option>)}</select></div>
      {view === 'list' ? <BotTable list={copiedWorkspace ? visible : visible.map(bot => ({ ...bot, users: data.people.filter(person => person.botId === bot.id).length }))} open={openBot} onActions={onActions} /> :
        visible.length ? <div className="bot-cards">{visible.map(bot => <article className="bot-card" key={bot.id}>
          <div className="bot-card-top"><BotMark bot={bot} /><IconButton icon={Ellipsis} label={'Дії для ' + bot.name} onClick={() => onActions(bot)} /></div>
          <h3>{bot.name}</h3>{bot.handle && <span className="muted">{telegramHandle(bot.handle)}</span>}<p>{bot.description || 'Опис ще не додано.'}</p>
          <div className="bot-card-bottom"><Status value={bot.status} /><Button variant="ghost" icon={ArrowRight} onClick={() => openBot(bot.id)}>Відкрити</Button></div>
        </article>)}</div> : <Empty />}
    </section>
  </>;
}

export function BotForm({ bot, close, save, existing = [] }) {
  const [error, setError] = useState('');
  return <Modal title={bot ? 'Налаштування бота' : 'Створити бота'} detail="Вкажіть, як бот відображатиметься в робочому просторі." close={close}>
    <form onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const name = fields.get('name').trim(), handle = fields.get('handle').trim().replace(/^@/, '');
      if (!name) { setError('Вкажіть назву бота.'); return; }
      if ((!copiedWorkspace || handle) && !/^[a-zA-Z0-9_]{3,48}$/.test(handle)) { setError('Укажіть Telegram-ім’я латиницею, від 3 символів.'); return; }
      if (handle && existing.some(item => item.id !== bot?.id && item.handle?.toLowerCase() === handle.toLowerCase())) { setError('Це Telegram-ім’я вже використовується.'); return; }
      const demoToken = fields.get('demoToken').trim();
      if (demoToken && !/^(?:test-\d+|demo_[a-z\d_-]{4,60})$/i.test(demoToken)) { setError('Використовуйте тестовий ключ, наприклад test-1 або demo_pulse.'); return; }
      save({ name, handle, demoToken, description: fields.get('description').trim(), color: fields.get('color') });
    }}><div className="dialog-content stack tight">
      <Field label="Назва"><input name="name" autoFocus required maxLength={70} placeholder="Наприклад, Pulse Community" defaultValue={bot?.name} /></Field>
      <Field label="Ім’я в Telegram" help={copiedWorkspace ? 'Можна залишити порожнім, якщо ім’я не збереглося в копії.' : 'Використовуйте вигадане ім’я для цього демо.'}><input name="handle" required={!copiedWorkspace} maxLength={49} placeholder="@pulse_club_demo" defaultValue={bot?.handle} /></Field>
      <Field label="Тестовий ключ Telegram" help="Необов’язковий ключ, наприклад test-1 або demo_pulse."><input name="demoToken" maxLength={65} autoComplete="off" defaultValue={bot?.demoToken} /></Field>
      <Field label="Опис"><textarea rows={3} name="description" placeholder="Для чого потрібен бот" defaultValue={bot?.description} /></Field>
      <Field label="Колір іконки"><select name="color" defaultValue={bot?.color || 'violet'}>
        <option value="violet">Фіолетовий</option><option value="blue">Синій</option><option value="amber">Помаранчевий</option><option value="teal">Бірюзовий</option><option value="pink">Рожевий</option>
      </select></Field>
      {error && <p className="error" role="alert">{error}</p>}
    </div><div className="dialog-actions"><Button onClick={close}>Скасувати</Button><Button type="submit" variant="primary">{bot ? 'Зберегти зміни' : 'Створити бота'}</Button></div></form>
  </Modal>;
}

export function Team({ data, actor, change, notify }) {
  const [editing, setEditing] = useState(undefined);
  const [password, setPassword] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const canEdit = actor?.role === 'owner';
  const roles = { owner: 'Суперадмін', admin: 'Адміністратор' };
  function update(id, patch, event) {
    change(state => ({ ...state, team: state.team.map(person => person.id === id ? { ...person, ...patch } : person) }), event);
  }
  function startEdit(account) { setEditing(account); setError(''); }
  return <>
    <PageHeader title="Команда й доступ" description="Адміністратори робочого простору та їхні ролі.">
      {canEdit && <Button icon={Plus} variant="primary" onClick={() => startEdit(null)}>Додати адміністратора</Button>}
    </PageHeader>
    <section className="panel">
      <PanelHeader title="Учасники команди" detail={data.team.filter(person => person.active).length + ' мають доступ'} />
      <DataTable label="Адміністратори" headings={['Учасник','Роль','Доступ','Дії']}>
        {data.team.map(person => <tr key={person.id}><th scope="row"><div className="table-bot"><span className="avatar">{initials(person.name)}</span><span>{person.name}{person.id === actor?.id ? ' · ви' : ''}<small>{person.email}</small></span></div></th>
          <td>{roles[person.role]}</td><td><Status value={person.active ? 'active' : 'paused'} label={person.active ? person.reset ? 'Зміна пароля' : 'Активний' : 'Призупинено'} /></td>
          <td>{canEdit && <div className="row-actions">
            <Button onClick={() => startEdit(person)}>Редагувати</Button>
            {person.id !== actor.id && <><IconButton icon={KeyRound} label={'Скинути пароль · ' + person.name} onClick={() => setPassword(person)} />
              <Button variant="ghost" onClick={() => { update(person.id, { active: !person.active }, 'Змінено доступ · ' + person.name); notify(person.active ? 'Доступ призупинено' : 'Доступ відновлено'); }}>{person.active ? 'Призупинити' : 'Відновити'}</Button></>}
          </div>}</td></tr>)}
      </DataTable>
    </section>
    {editing !== undefined && <Modal title={editing ? 'Налаштування доступу' : 'Новий адміністратор'} close={() => setEditing(undefined)}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        const form = new FormData(event.currentTarget);
        const person = { name: form.get('name').trim(), email: form.get('email').trim().toLowerCase(), role: form.get('role') || editing.role };
        if (!person.name) { setError('Вкажіть ім’я'); return; }
        if (data.team.some(account => account.id !== editing?.id && account.email === person.email)) { setError('Така пошта вже є в команді'); return; }
        if (editing) update(editing.id, person, 'Змінено доступ · ' + person.name);
        else {
          setSaving(true);
          try {
            const credential = await makeDemoCredential(form.get('temporary'));
            change(state => ({ ...state, team: [...state.team, { ...person, credential, id: uid(), active: true, reset: true }] }), 'Додано до команди · ' + person.name);
          } catch (error) { setError(error.message); return; }
          finally { setSaving(false); }
        }
        setEditing(undefined); notify('Доступ збережено');
      }}><div className="dialog-content stack tight">
        <Field label="Ім’я"><input name="name" required autoFocus defaultValue={editing?.name} /></Field>
        <Field label="Електронна пошта"><input name="email" type="email" required defaultValue={editing?.email} /></Field>
        <Field label="Роль"><select name="role" defaultValue={editing?.role || 'admin'} disabled={editing?.id === actor?.id}><option value="admin">Адміністратор</option><option value="owner">Суперадмін</option></select></Field>
        {!editing && <Field label="Тимчасовий пароль" help="Від 12 до 128 символів. Новий учасник замінить пароль під час входу.">
          <input name="temporary" type="password" autoComplete="new-password" required minLength={12} maxLength={128} />
        </Field>}
        {error && <p className="error" role="alert">{error}</p>}
      </div><div className="dialog-actions"><Button onClick={() => setEditing(undefined)}>Скасувати</Button><Button type="submit" variant="primary" disabled={saving}>Зберегти</Button></div></form>
    </Modal>}
    {password && <ResetPassword account={password} close={() => setPassword(null)} save={credential => {
      update(password.id, { credential, reset: true }, 'Скинуто пароль · ' + password.name);
      notify('Тимчасовий пароль встановлено');
    }} />}
  </>;
}

export function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
}

export function Settings({ data, actor, change, notify, signOut, reset, resetDisabled }) {
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState(false);
  const running = data.bots.filter(bot => bot.status === 'active');
  const restore = data.bots.filter(bot => bot.status === 'paused' && bot.pausedByWorkspace);
  const checks = Object.values(data.checks).filter(job => job.state === 'running').length;
  const canEdit = actor.role === 'owner';
  const resetButton = copiedWorkspace ? 'Скинути робочі зміни' : 'Скинути демо';
  function bulkStatus(pause) {
    const ids = new Set((pause ? running : restore).map(bot => bot.id));
    change(state => ({ ...state, bots: state.bots.map(bot => ids.has(bot.id)
      ? { ...bot, status: pause ? 'paused' : 'active', pausedByWorkspace: pause } : bot),
      checks: pause ? Object.fromEntries(Object.entries(state.checks).map(([id, job]) =>
        [id, ids.has(id) && job.state === 'running' ? { ...job, state: 'cancelled', finishedAt: new Date().toISOString() } : job])) : state.checks,
    }), pause ? 'Призупинено активних ботів' : 'Відновлено запуск ботів');
    notify(pause ? 'Ботів призупинено' : 'Ботів запущено');
  }
  return <>
    <PageHeader title="Налаштування" description="Локальний робочий простір Brandbot." />
    <section className="panel settings-panel"><PanelHeader title={copiedWorkspace ? 'Робоча копія' : 'Демо-середовище'} />
      <div className="settings-line"><span className="metric-icon tone-violet"><FlaskConical size={18} /></span><div><strong>{copiedWorkspace ? 'Робочі дані' : 'Демонстраційні дані'}</strong><small>{copiedWorkspace ? 'Зміни зберігаються в локальній MongoDB.' : 'Поточні зміни зберігаються в цьому браузері.'}</small></div>
        <Button icon={Download} onClick={() => {
          const team = data.team.map(({ credential, ...account }) => account);
          download(JSON.stringify({ ...data, team }, null, 2), copiedWorkspace ? 'brandbot-workspace.json' : 'brandbot-demo.json', 'application/json');
        }}>Завантажити JSON</Button></div>
      <div className="settings-line"><span className="metric-icon tone-blue"><Activity size={18} /></span><div><strong>Стан середовища</strong><small>{number(running.length)} активних ботів · {number(data.people.length)} учасників · {number(checks)} перевірок у роботі</small></div><Status value="active" label="Локальне сховище" /></div>
      {canEdit && <>
        <div className="settings-line"><span className="metric-icon tone-violet"><Bot size={18} /></span><div><strong>{copiedWorkspace ? 'Симуляція запуску ботів' : 'Процеси ботів'}</strong><small>{running.length} активних · {restore.length} очікують відновлення</small></div>
          <div className="row-actions"><Button disabled={!running.length} onClick={() => setConfirm('pause')}>Призупинити активних</Button>
            <Button disabled={!restore.length} onClick={() => bulkStatus(false)}>Відновити запуск</Button></div></div>
        <div className="settings-line"><span className="metric-icon tone-amber"><Trash2 size={18} /></span><div><strong>Відновити початковий стан</strong><small>{copiedWorkspace ? 'Відновлює стан на момент імпорту.' : 'Замінює локальні зміни демонстраційним набором.'}</small></div><Button disabled={resetDisabled} onClick={() => setConfirm('reset')}>{resetButton}</Button></div>
      </>}
    </section>
    <section className="panel settings-panel"><PanelHeader title="Демо-профіль" detail={actor.email} />
      <div className="settings-line"><span className="metric-icon tone-blue"><KeyRound size={18} /></span><div><strong>Пароль</strong><small>{actor.credential ? 'Встановлено для цього браузера' : 'Вхід через вибір демо-профілю'}</small></div>
        <Button onClick={() => setPassword(true)}>{actor.credential ? 'Змінити пароль' : 'Встановити пароль'}</Button></div>
      <div className="settings-line"><span className="metric-icon tone-teal"><LogOut size={18} /></span><div><strong>Сеанс</strong><small>Перейдіть на екран вибору профілю.</small></div><Button onClick={signOut}>Вийти</Button></div>
    </section>
    {confirm === 'reset' && <Confirm title={resetButton + '?'} text={copiedWorkspace
      ? 'Усі редагування робочої копії буде скинуто до стану на момент імпорту.'
      : 'Усі зміни в цьому браузері буде замінено початковим набором.'} confirmLabel={resetButton} close={() => setConfirm('')} onConfirm={reset} />}
    {confirm === 'pause' && <Confirm title="Призупинити активних ботів?" text="Поточні перевірки цих ботів буде скасовано."
      confirmLabel="Призупинити" close={() => setConfirm('')} onConfirm={() => bulkStatus(true)} />}
    {password && <Modal title="Пароль демо-профілю" close={() => setPassword(false)}>
      <div className="dialog-content"><PasswordForm mustVerify={Boolean(actor.credential)} account={actor} save={credential => {
        updateCredential(change, actor.id, credential);
        setPassword(false); notify('Пароль збережено');
      }} /></div>
    </Modal>}
  </>;
}

export function Login({ team, enter, requiredProfile, change, children }) {
  const [person, setPerson] = useState(requiredProfile || team.find(account => account.active)?.id || '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const account = team.find(account => account.id === person);
  async function submit(e) {
    e.preventDefault();
    if (!account?.active || busy) return;
    const password = new FormData(e.currentTarget).get('password') || '';
    setBusy(true); setError('');
    try {
      if (!await validDemoPassword(password, account.credential)) { setError('Пароль не збігається.'); return; }
      if (account.reset) setPending(true);
      else enter(person);
    } catch { setError('Не вдалося перевірити пароль.'); }
    finally { setBusy(false); }
  }
  return <div className="login-page"><section className="panel login-panel">
    <Brand compact /><h1>{pending ? 'Новий пароль' : 'Вхід у Brandbot'}</h1>
    <p>{pending ? 'Задайте пароль, щоб завершити вхід.' : copiedWorkspace ? 'Оберіть профіль локальної копії.' : 'Оберіть демонстраційний профіль.'}</p>
    {children}
    {pending ? <><PasswordForm account={account} save={credential => {
      updateCredential(change, person, credential); enter(person);
    }} /><Button variant="ghost" onClick={() => setPending(false)}>Назад до профілів</Button></> :
      <form onSubmit={submit} className="stack tight">
        <Field label="Профіль"><select value={person} onChange={e => { setPerson(e.target.value); setError(''); }} disabled={busy}>{team.filter(a => a.active).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        {account?.credential && <Field key={person} label={account.reset ? 'Тимчасовий пароль' : 'Пароль для демо'}><input type="password" name="password" required maxLength={128} autoComplete="current-password" /></Field>}
        {error && <p className="error" role="alert">{error}</p>}
        <Button variant="primary" type="submit" icon={ArrowRight} disabled={!person || busy}>{busy ? 'Перевіряємо…' : copiedWorkspace ? 'Увійти в робочу копію' : 'Увійти в демо'}</Button>
      </form>}
  </section></div>;
}

function updateCredential(change, id, credential) {
  change(state => ({ ...state, team: state.team.map(account => account.id === id ? { ...account, credential, reset: false } : account) }));
}

function PasswordForm({ account, mustVerify, save }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const password = form.get('password');
    if (password !== form.get('repeat')) { setError('Паролі не збігаються.'); return; }
    setBusy(true); setError('');
    try {
      if (mustVerify && !await validDemoPassword(form.get('current'), account.credential)) { setError('Поточний пароль не збігається.'); return; }
      save(await makeDemoCredential(password));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <form className="stack tight" onSubmit={submit}>
    {mustVerify && <Field label="Поточний пароль"><input name="current" type="password" autoComplete="current-password" required maxLength={128} /></Field>}
    <Field label="Новий пароль" help="Від 12 до 128 символів."><input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></Field>
    <Field label="Повторіть пароль"><input name="repeat" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></Field>
    {error && <p className="error" role="alert">{error}</p>}
    <Button type="submit" variant="primary" disabled={busy}>Зберегти пароль</Button>
  </form>;
}

function ResetPassword({ account, close, save }) {
  const [temporary] = useState(() => 'demo-' + uid().slice(0, 13));
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function activate() {
    setBusy(true);
    try { save(await makeDemoCredential(temporary)); setReady(true); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <Modal title="Скинути пароль" detail={account.name + ' змінить тимчасовий пароль під час наступного входу.'} close={close}>
    {ready && <div className="dialog-content"><Field label="Тимчасовий пароль"><input readOnly value={temporary} onFocus={e => e.target.select()} /></Field></div>}
    {error && <p className="dialog-content error" role="alert">{error}</p>}
    <div className="dialog-actions"><Button onClick={close}>{ready ? 'Готово' : 'Скасувати'}</Button>
      {!ready && <Button variant="primary" disabled={busy} onClick={activate}>Встановити тимчасовий пароль</Button>}</div>
  </Modal>;
}
