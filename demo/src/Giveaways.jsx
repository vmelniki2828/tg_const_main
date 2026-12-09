import { errorText, locale, t } from './i18n.js';
import React, { useState } from 'react';
import { ChevronRight, Download, FileUp, Gift, Plus, Rocket, Shuffle, Trash2, UsersRound } from 'lucide-react';
import { date, day, exportExcel, importCsv, uid } from './data';
import { fillWinners, prizeSlots, setWinner } from './domain';
import { MediaField } from './Media';
import { matchesSearch } from './list-search.js';
import { GiveawayVideo } from './GiveawayVideo';
import { Button, Confirm, DataTable, Empty, Field, IconButton, Modal, PageHeader, PanelHeader, SearchField, SectionTabs, Status } from './ui';

const colors = [['color','Фон'], ['textColor','Основний текст'], ['winnerColor','Ім’я переможця']];
const tabs = [['details','Деталі'], ['participants','Учасники'], ['prizes','Призи'], ['winners','Переможці'], ['publication','Публікація']];
const newPrize = (from, name = "Новий приз") => ({ id: uid(), name, from, to: from });
const byId = people => [...new Map(people.map(person => [person.id, person])).values()];

export default function Giveaways({ data, bots, selectedBot, change, notify }) {
  const [selected, setSelected] = useState(data.giveaways[0]?.id || '');
  const [create, setCreate] = useState(false);
  const [tab, setTab] = useState('details');
  const [confirm, setConfirm] = useState('');
  const [video, setVideo] = useState(null);
  const [query, setQuery] = useState('');
  const [listQuery, setListQuery] = useState('');
  const botNames = new Map(bots.map(bot => [bot.id, bot.name]));
  const visible = data.giveaways.filter(item => matchesSearch(listQuery, item.name || t('Розіграш без назви'),
    item.description, botNames.get(item.botId)));
  const giveaway = data.giveaways.find(item => item.id === selected) || data.giveaways[0];
  const channels = [...new Set(giveaway?.channels.split(/[\s,]+/).filter(Boolean))];
  const receipts = data.outbox.filter(item => item.giveawayId === giveaway?.id);
  let slots = [], prizeError = '';
  try { slots = prizeSlots(giveaway?.prizes || []); }
  catch (error) { prizeError = errorText(error); }
  const ready = slots.length > 0 && slots.length === giveaway?.winners.length && Boolean(giveaway.name.trim());

  function edit(patch, event) {
    change(state => ({ ...state, giveaways: state.giveaways.map(item => item.id === giveaway.id ? { ...item, ...patch, status: 'draft' } : item) }), event);
  }
  function open(id) { setSelected(id); setTab('details'); setQuery(''); }
  function addParticipants(raw) {
    const participants = importCsv(raw).filter(row => row[0] && !/^(?:id|user_id|userid|name|ім’я|ім'я)$/i.test(row[0])).map(row => ({
      id: row[0], name: row[1] || row[0], handle: row[2]?.replace(/^@/, '') || '', weight: Math.min(10000, Math.max(1, Number(row[3]) || 1)),
    }));
    if (!participants.length) { notify("У CSV немає учасників"); return; }
    edit({ participants: byId([...giveaway.participants, ...participants]) }, "Імпортовано учасників розіграшу");
    notify("Дані учасників імпортовано");
  }
  function draw(keep) {
    try { edit({ winners: fillWinners(giveaway, keep) }, "Обрано переможців · " + giveaway.name); }
    catch (error) { notify(errorText(error)); }
  }
  function publish() {
    const when = day(0);
    const batch = channels.map(channel => ({ id: uid(), giveawayId: giveaway.id, botId: giveaway.botId, channel, when,
      name: giveaway.name, winners: giveaway.winners.map(({ id, name, place, prize }) => ({ id, name, place, prize })) }));
    change(state => ({ ...state, outbox: [...batch, ...state.outbox], giveaways: state.giveaways.map(item =>
      item.id === giveaway.id ? { ...item, status: 'published' } : item) }), "Опубліковано розіграш · " + giveaway.name);
    notify("Публікацію записано в журнал демо");
  }
  async function exportWinners() {
    try {
      await exportExcel('brandbot-winners', [t("Місце"),t("Учасник"),'Telegram',t("Приз")], giveaway.winners.map(w => [w.place,w.name,w.handle,w.prize]));
      notify("Звіт завантажено");
    } catch { notify("Не вдалося створити звіт"); }
  }
  function updatePrize(id, patch, clearWinners = false) {
    const prizes = giveaway.prizes.map(prize => prize.id === id ? { ...prize, ...patch } : prize);
    const changed = prizes.find(prize => prize.id === id);
    const winners = clearWinners ? [] : giveaway.winners.map(w =>
      w.place >= changed.from && w.place <= changed.to ? { ...w, prize: changed.name, media: changed.media } : w);
    edit({ prizes, winners });
  }
  return <>
    <PageHeader title={t("Розіграші")} description={t("Учасники, призи, жеребкування та публікація результатів.")}>
      <Button variant="primary" icon={Plus} disabled={!bots.length} onClick={() => setCreate(true)}>{t("Новий розіграш")}</Button>
    </PageHeader>
    <div className="feature-grid">
      <section className="panel"><PanelHeader title={t("Розіграші")} detail={data.giveaways.length + t(" у просторі")} />
        {!!data.giveaways.length && <div className="panel-inset"><SearchField label={t('Пошук розіграшів')}
          value={listQuery} onChange={setListQuery} placeholder={t('Назва, опис або бот')} /></div>}
        {!visible.length && !!data.giveaways.length && <Empty title={t('Нічого не знайдено')} />}
        <div className="vertical-list">{visible.map(item => <button type="button" key={item.id} aria-pressed={giveaway?.id === item.id} onClick={() => open(item.id)}>
          <Gift size={18} /><span>{item.name || t("Розіграш без назви")}<small>{date(item.when)}</small></span><ChevronRight size={16} /></button>)}</div>
      </section>
      {giveaway ? <section className="panel">
        <PanelHeader title={giveaway.name || t("Розіграш без назви")} detail={bots.find(bot => bot.id === giveaway.botId)?.name}>
          <div className="row-actions"><Status value={giveaway.status === 'published' ? 'active' : 'draft'} label={giveaway.status === 'published' ? t("Опубліковано") : t("Чернетка")} />
            <IconButton icon={Trash2} label={t("Видалити розіграш")} onClick={() => setConfirm('delete')} /></div></PanelHeader>
        <div className="panel-inset"><SectionTabs label={t("Розіграш")} values={tabs} value={tab} onChange={setTab} /></div>
        {tab === 'details' && <div className="panel-inset stack tight">
          <Field label={t("Назва")}><input value={giveaway.name} onChange={e => edit({ name: e.target.value })} /></Field>
          <Field label={t("Опис")}><textarea rows={3} value={giveaway.description} onChange={e => edit({ description: e.target.value })} /></Field>
          <div className="row-actions">{colors.map(([key, label]) => <label className="color-control" key={key}>{t(label)}<input type="color" value={giveaway[key]} onChange={e => edit({ [key]: e.target.value })} /></label>)}</div>
          <MediaField label={t("Фонове зображення")} imageOnly single value={giveaway.background ? [giveaway.background] : []} onChange={items => edit({ background: items[0] || null })} notify={notify} />
          <div className="giveaway-art" style={{ backgroundColor: giveaway.color, color: giveaway.textColor }}>
            <Gift size={29} /><strong>{giveaway.name}</strong><span>{giveaway.participants.length} {t("учасників ·")} {slots.length} {t("призових місць")}</span>
          </div>
        </div>}
        {tab === 'participants' && <>
          <div className="table-filters">
            <label className="upload-button"><FileUp size={17} /> {t("Імпорт CSV")}<input type="file" accept=".csv,text/csv" onChange={async e => {
              const field = e.currentTarget;
              try { if (field.files[0]) addParticipants(await field.files[0].text()); }
              catch { notify("Не вдалося прочитати CSV"); }
              finally { field.value = ''; }
            }} /></label>
            <Button icon={UsersRound} onClick={() => {
              const members = data.people.filter(person => person.botId === giveaway.botId).map(person => ({ ...person, weight: 1 }));
              edit({ participants: byId([...members, ...giveaway.participants]) }, "Додано аудиторію до розіграшу");
            }}>{data.archive ? t("Додати аудиторію з вибірки") : t("Додати аудиторію бота")}</Button>
            <input type="search" aria-label={t("Пошук учасника")} placeholder={t("Ім’я, Telegram або ID")} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <p className="panel-inset muted">{t("Стовпці CSV у порядку імпорту — ID, ім’я, Telegram, вага. Більша вага підвищує шанс у жеребкуванні.")}</p>
          <DataTable label={t("Учасники розіграшу")} headings={[t("Учасник"),'Telegram',t("Вага"),'']} empty={!giveaway.participants.some(person => matches(person, query))}>
            {giveaway.participants.filter(person => matches(person, query)).map(person => <tr key={person.id}><th scope="row">{person.name}</th><td>{person.handle ? '@' + person.handle : '—'}</td>
              <td><input aria-label={t("Вага · ") + person.name} className="small-number" type="number" min="1" max="10000" value={person.weight} onChange={e => edit({
                participants: giveaway.participants.map(p => p.id === person.id ? { ...p, weight: Math.min(10000, Math.max(1, Number(e.target.value) || 1)) } : p),
              })} /></td>
              <td><IconButton icon={Trash2} label={t("Прибрати ") + person.name} onClick={() => edit({ participants: giveaway.participants.filter(p => p.id !== person.id), winners: giveaway.winners.filter(w => w.id !== person.id) })} /></td></tr>)}
          </DataTable>
        </>}
        {tab === 'prizes' && <div className="panel-inset stack tight">
          {giveaway.winners.length > 0 && <p className="muted">{t("Зміна діапазону місць скидає призначених переможців.")}</p>}
          {giveaway.prizes.map((prize, i) => <fieldset className="question" key={prize.id}><legend>{t("Приз")} {i + 1}</legend>
            <Field label={t("Назва призу")}><input value={prize.name} onChange={e => updatePrize(prize.id, { name: e.target.value })} /></Field>
            <div className="form-grid">{[['from',t("Перше місце")],['to',t("Останнє місце")]].map(([key,label]) =>
              <Field key={key} label={label}><input type="number" min="1" max="100" value={prize[key]} onChange={e => updatePrize(prize.id, { [key]: e.target.value }, true)} /></Field>)}</div>
            <div className="row-actions"><MediaField label={t("Зображення призу")} imageOnly single value={prize.media ? [prize.media] : []}
              onChange={items => updatePrize(prize.id, { media: items[0] || null })} notify={notify} />
              <IconButton icon={Trash2} label={t("Видалити приз · ") + prize.name} onClick={() => edit({ prizes: giveaway.prizes.filter(p => p.id !== prize.id),
                winners: giveaway.winners.filter(w => w.place < prize.from || w.place > prize.to) })} /></div>
          </fieldset>)}
          {prizeError && <p className="error">{prizeError}</p>}
          <Button icon={Plus} disabled={slots.length >= 100 || Boolean(prizeError)} onClick={() => {
            const free = Array.from({ length: 100 }, (_, i) => i + 1).find(n => slots.every(slot => slot.place !== n));
            edit({ prizes: [...giveaway.prizes, newPrize(free)] });
          }}>{t("Додати приз")}</Button>
        </div>}
        {tab === 'winners' && <>
          <div className="panel-inset row-actions">
            <Button icon={Shuffle} disabled={!slots.length || giveaway.participants.length < slots.length || ready} onClick={() => draw(true)}>{t("Заповнити вільні місця")}</Button>
            <Button icon={Shuffle} disabled={!giveaway.winners.length || giveaway.participants.length < slots.length} onClick={() => setConfirm('redraw')}>{t("Провести жеребкування заново")}</Button>
            <Button icon={Download} disabled={!giveaway.winners.length} onClick={exportWinners}>Excel</Button>
          </div>
          {prizeError && <p className="panel-inset error">{prizeError}</p>}
          <DataTable label={t("Переможці")} headings={[t("Місце"),t("Приз"),t("Учасник")]} empty={!slots.length}>
            {slots.map(slot => <tr key={slot.place}><th scope="row">{slot.place}</th><td>{slot.prize}</td><td>
              <select aria-label={t("Переможець · місце ") + slot.place} value={giveaway.winners.find(w => w.place === slot.place)?.id || ''} onChange={e => {
                try { edit({ winners: setWinner(giveaway, slot.place, e.target.value) }); }
                catch (error) { notify(errorText(error)); }
              }}><option value="">{t("Оберіть учасника")}</option>{giveaway.participants.map(person =>
                <option key={person.id} value={person.id} disabled={giveaway.winners.some(w => w.place !== slot.place && w.id === person.id)}>{person.name} · {person.handle || person.id}</option>)}</select>
            </td></tr>)}
          </DataTable>
        </>}
        {tab === 'publication' && <div className="panel-inset stack tight">
          <Field label={t("Канали публікації")} help={t("Вкажіть @ім’я або ID каналу через кому.")}><input value={giveaway.channels} onChange={e => edit({ channels: e.target.value })} placeholder="@community" /></Field>
          {!ready && <p className="muted">{t("Для відео й публікації вкажіть назву та заповніть усі призові місця.")}</p>}
          <div className="row-actions"><Button icon={Download} disabled={!ready} onClick={() => setVideo(giveaway)}>{t("Створити відео")}</Button>
            <Button variant="primary" icon={Rocket} disabled={!ready || !channels.length || channels.some(channel => !/^@[a-z\d_]+$|^-\d+$/i.test(channel)) || giveaway.status === 'published'} onClick={publish}>{t("Опублікувати в демо")}</Button></div>
          <DataTable label={t("Журнал публікацій")} headings={[t("Канал"),t("Дата"),t("Статус")]} empty={!receipts.length}>
            {receipts.map(row => <tr key={row.id}><th scope="row">{row.channel}</th><td>{new Date(row.when).toLocaleString(locale())}</td><td><Status value="active" label={t("Доставлено в демо")} /></td></tr>)}
          </DataTable>
        </div>}
      </section> : <section className="panel"><Empty title={t("Створіть перший розіграш")} /></section>}
    </div>
    {video && <GiveawayVideo giveaway={video} close={() => setVideo(null)} />}
    {create && <Modal title={t("Новий розіграш")} close={() => setCreate(false)}>
      <form onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget), id = uid();
        const name = form.get('name').trim();
        if (!name) return;
        const next = { id, name, botId: form.get('bot'), description: '', channels: '', status: 'draft', when: day(0), participants: [],
          prizes: [newPrize(1, "Головний приз")], winners: [], color: '#3159e8', textColor: '#ffffff', winnerColor: '#a4f5d6', background: null };
        change(state => ({ ...state, giveaways: [next, ...state.giveaways] }), "Створено розіграш · " + name);
        open(id); setListQuery(''); setCreate(false); notify("Чернетку створено");
      }}><div className="dialog-content stack tight"><Field label={t("Назва")}><input name="name" required autoFocus /></Field>
        <Field label={t("Бот")}><select name="bot" defaultValue={selectedBot}>{bots.map(bot => <option value={bot.id} key={bot.id}>{bot.name}</option>)}</select></Field></div>
        <div className="dialog-actions"><Button onClick={() => setCreate(false)}>{t("Скасувати")}</Button><Button type="submit" variant="primary">{t("Створити")}</Button></div></form>
    </Modal>}
    {confirm === 'redraw' && <Confirm close={() => setConfirm('')} title={t("Провести жеребкування заново?")}
      text={t("Поточні призначення переможців буде замінено.")} confirmLabel={t("Жеребкувати")} onConfirm={() => draw(false)} />}
    {confirm === 'delete' && <Confirm close={() => setConfirm('')} title={t("Видалити розіграш?")} text={giveaway.name} onConfirm={() => {
      change(state => ({ ...state, giveaways: state.giveaways.filter(item => item.id !== giveaway.id), outbox: state.outbox.filter(item => item.giveawayId !== giveaway.id) }), "Видалено розіграш");
      setSelected(''); notify("Розіграш видалено");
    }} />}
  </>;
}

function matches(person, query) {
  return [person.name, person.handle, person.id].join(' ').toLowerCase().includes(query.trim().toLowerCase());
}
