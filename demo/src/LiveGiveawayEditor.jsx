import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { Download, FileUp, Gift, Plus, Rocket, Save, Shuffle, Trash2, UsersRound } from 'lucide-react';
import { date, exportExcel, number, uid } from './data';
import { prizeSlots } from './domain';
import { giveawayAsset, giveawayColors, giveawayPrizes, giveawayVideo, participantName } from './giveaway-api';
import { GiveawayVideo } from './GiveawayVideo';
import { errorText, messageError, t } from './i18n';
import { matchesSearch } from './list-search';
import { useLiveResource } from './live-resource';
import { Attachment } from './Media';
import { Button, Confirm, DataTable, Empty, Field, IconButton, Modal, PanelHeader, SearchField, SectionTabs, Status } from './ui';

const tabs = [['details', 'Деталі'], ['participants', 'Учасники'], ['prizes', 'Призи'],
  ['winners', 'Переможці'], ['publication', 'Публікація']];
const colors = [['backgroundColor', 'Фон'], ['participantColor', 'Основний текст'], ['winnerColor', 'Ім’я переможця'],
  ['winnerTextColor', 'Текст картки переможця'], ['cardColor', 'Колір картки переможця']];
const rowLimit = 50;
const imageAccept = 'image/jpeg,image/png,image/gif,image/webp';

function channelsFrom(input) {
  return [...new Set(input.trim().split(/[\s,]+/).filter(Boolean))];
}

function slotsFor(prizes) {
  return prizeSlots(prizes.map(prize => ({ from: prize.placeStart, to: prize.placeEnd, name: prize.name })));
}

function prizeWinners(prize) {
  return Number(prize.placeStart) === Number(prize.placeEnd) ? (prize.winner ? [prize.winner] : []) : prize.winners;
}

function withWinners(prize, winners) {
  return Number(prize.placeStart) === Number(prize.placeEnd)
    ? { ...prize, winner: winners[0] ?? null, winners: [] }
    : { ...prize, winner: null, winners };
}

function validateDetails(details, prizes) {
  if (!details.name.trim()) throw messageError('Вкажіть назву розіграшу.');
  slotsFor(prizes);
  const selectedChannels = channelsFrom(details.channels);
  if (selectedChannels.some(channel => !/^(?:@[a-z\d_]+|-\d+)$/i.test(channel))) {
    throw messageError('Вкажіть @ім’я або ID каналу через кому.');
  }
  return selectedChannels;
}

function FileControl({ label, accept, limitMiB, upload, disabled }) {
  return <label className="upload-button"><FileUp size={17} aria-hidden="true" />{label}
    <input type="file" accept={accept} disabled={disabled} onChange={event => {
      const input = event.currentTarget;
      const file = input.files[0];
      input.value = '';
      if (file) upload(file, limitMiB);
    }} />
  </label>;
}

function GiveawayImage({ label, path, upload, remove, busy, readOnly }) {
  const asset = giveawayAsset(path);
  if (readOnly && !asset) return null;
  return <div className="attachment-list">
    {asset && <div className="attachment-row"><Attachment asset={asset} compact /><span>{label}</span>
      {!readOnly && remove && <IconButton icon={Trash2} label={t('Видалити') + ' · ' + label} onClick={remove} disabled={busy} />}
    </div>}
    {!readOnly && <FileControl label={label} accept={imageAccept} limitMiB={10} upload={upload} disabled={busy} />}
  </div>;
}

function Participants({ people, readOnly, busy, importFile, addAudience, update }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [remove, setRemove] = useState(null);
  const hits = people.filter(person => matchesSearch(query, participantName(person), String(person.userId), person.username, person.project));
  const pageCount = Math.max(1, Math.ceil(hits.length / rowLimit));
  const current = Math.min(page, pageCount);
  const rows = hits.slice((current - 1) * rowLimit, current * rowLimit);
  return <>
    <div className="table-filters">
      {!readOnly && <FileControl label={t('Імпорт CSV')} accept=".csv,text/csv" limitMiB={4} upload={importFile} disabled={busy} />}
      {!readOnly && <Button icon={UsersRound} disabled={busy} onClick={addAudience}>{t('Додати аудиторію бота')}</Button>}
      <SearchField label={t('Пошук учасника')} value={query} placeholder={t('Ім’я, Telegram або ID')}
        onChange={value => { setQuery(value); setPage(1); }} />
    </div>
    {!readOnly && <p className="panel-inset muted">{t('Імпорт замінить список учасників. Стовпці CSV — ID Telegram, проєкт, вага.')}</p>}
    <DataTable label={t('Учасники розіграшу')} headings={['Учасник', 'Telegram', 'Проєкт', 'Вага', '']} empty={!rows.length}>
      {rows.map((person, i) => <tr key={person._id ?? person.userId + ':' + i}>
        <th scope="row">{participantName(person)}<small className="table-sub">{person.userId}</small></th>
        <td>{person.username ? '@' + person.username : '—'}</td><td>{person.project || '—'}</td>
        <td>{readOnly ? number(person.weight ?? 1) : <input key={person.weight} type="number" min="0" step="any" className="small-number"
          aria-label={t('Вага · ') + participantName(person)} defaultValue={person.weight ?? 1} disabled={busy}
          onBlur={event => {
            const weight = event.currentTarget.valueAsNumber;
            if (!Number.isFinite(weight) || weight < 0) event.currentTarget.value = person.weight ?? 1;
            else if (weight !== (person.weight ?? 1)) update(person, { weight });
          }} />}</td>
        <td>{!readOnly && <IconButton icon={Trash2} label={t('Прибрати') + ' · ' + participantName(person)} disabled={busy}
          onClick={() => setRemove(person)} />}</td>
      </tr>)}
    </DataTable>
    {pageCount > 1 && <div className="panel-inset row-actions">
      <Button disabled={current === 1} onClick={() => setPage(current - 1)}>{t('Попередня')}</Button>
      <span>{number(current)} / {number(pageCount)}</span>
      <Button disabled={current === pageCount} onClick={() => setPage(current + 1)}>{t('Наступна')}</Button>
    </div>}
    {remove && <Confirm title={t('Прибрати учасника?')} text={participantName(remove)} close={() => setRemove(null)}
      confirmLabel={t('Прибрати')} onConfirm={() => update(remove, { remove: true })} />}
  </>;
}

function SelectWinner({ people, assigned, close, select, place }) {
  const [query, setQuery] = useState('');
  const matches = people.filter(person => !assigned.has(person.userId) &&
    matchesSearch(query, participantName(person), String(person.userId), person.username, person.project));
  return <Modal title={t('Оберіть учасника') + ' · ' + place} close={close}>
    <div className="dialog-content stack tight">
      <SearchField label={t('Пошук учасника')} value={query} onChange={setQuery} placeholder={t('Ім’я, Telegram або ID')} />
      {!matches.length ? <Empty /> : <div className="vertical-list">{matches.slice(0, rowLimit).map(person =>
        <button key={person.userId} type="button" onClick={() => select(person)}>
          <span>{participantName(person)}<small>{person.username ? '@' + person.username : person.userId}</small></span>
        </button>)}</div>}
    </div>
  </Modal>;
}

function WinnerTable({ prizes, readOnly, busy, update, people }) {
  const [choice, setChoice] = useState(null);
  const rows = prizes.flatMap((prize, index) => {
    const from = Number(prize.placeStart);
    const count = Number(prize.placeEnd) - from + 1;
    const assigned = prizeWinners(prize);
    if (!Number.isInteger(count) || count < 1 || count > 100) return [];
    return Array.from({ length: count }, (_, offset) => ({
      key: index + '/' + offset, index, offset, place: from + offset, prize, winner: assigned[offset],
      available: offset <= assigned.length,
    }));
  }).sort((a, b) => a.place - b.place);
  const others = new Set(rows.filter(row => row.key !== choice?.key).map(row => row.winner?.userId).filter(Boolean));
  return <>
    <DataTable label={t('Переможці')} headings={['Місце', 'Приз', 'Учасник', '']} empty={!rows.length}>
      {rows.map(row => <tr key={row.key}>
        <th scope="row">{row.place}</th><td>{row.prize.name}</td>
        <td>{row.winner ? participantName(row.winner) : '—'}</td>
        <td>{!readOnly && <div className="row-actions">
          <Button disabled={!row.available || busy} onClick={() => setChoice(row)}>{t('Оберіть учасника')}</Button>
          {row.winner && <IconButton icon={Trash2} label={t('Прибрати') + ' · ' + row.place} disabled={busy} onClick={() =>
            update(row.index, withWinners(row.prize, prizeWinners(row.prize).filter((_, index) => index !== row.offset)))} />}
        </div>}</td>
      </tr>)}
    </DataTable>
    {choice && <SelectWinner people={people} assigned={others} close={() => setChoice(null)} place={choice.place} select={person => {
      const winners = prizeWinners(choice.prize).slice();
      winners[choice.offset] = person;
      update(choice.index, withWinners(choice.prize, winners));
      setChoice(null);
    }} />}
  </>;
}

export default forwardRef(function LiveGiveawayEditor({ api, bot, id, notify, changed, removed }, ref) {
  const load = useCallback(signal => api.load(bot.id, id, signal), [api, bot.id, id]);
  const resource = useLiveResource(load);
  const [saved, setSaved] = useState(null);
  const [edits, setEdits] = useState({});
  const [tab, setTab] = useState('details');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState('');
  const [video, setVideo] = useState(null);
  const dirty = Object.keys(edits).length > 0;
  useImperativeHandle(ref, () => ({ hasChanges: () => dirty, isBusy: () => Boolean(busy) }), [dirty, busy]);

  useEffect(() => {
    if (!dirty && busy !== 'publish') return;
    const prevent = event => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty, busy]);

  const giveaway = saved ?? resource.data;
  if (resource.error && !giveaway) return <section className="panel panel-inset" role="alert">
    {t(errorText(resource.error))} <Button onClick={resource.reload}>{t('Спробувати знову')}</Button>
  </section>;
  if (!giveaway) return <section className="panel panel-inset" role="status">{t('Завантаження…')}</section>;
  const readOnly = giveaway.status === 'completed';
  const lockedDetails = readOnly || giveaway.publicationResults?.some(row => row.success);
  const name = edits.name ?? giveaway.name ?? '';
  const description = edits.description ?? giveaway.description ?? '';
  const channels = edits.channels ?? (giveaway.selectedChannels ?? []).join(', ');
  const palette = giveawayColors(edits.colorPalette ?? giveaway.colorPalette);
  const prizes = edits.prizes ?? giveawayPrizes(giveaway.prizes);
  const people = [...new Map((giveaway.participants ?? []).map(person => [person.userId, person])).values()];
  const deliveries = giveaway.publicationResults ?? [];
  const preview = () => giveawayVideo({ ...giveaway, name, colorPalette: palette, prizes });
  const winners = preview().winners;
  let slots = [];
  try { slots = slotsFor(prizes); } catch { /* The save action reports invalid entries. */ }
  const ready = slots.length > 0 && slots.length === winners.length;

  function adopt(next) {
    setSaved(next);
    setEdits({});
    changed(next);
    return next;
  }

  function edit(patch) {
    setEdits(previous => ({ ...previous, ...patch }));
    setError('');
  }

  function editPrize(index, next) {
    edit({ prizes: prizes.map((prize, i) => i === index ? next : prize) });
  }

  async function persist() {
    const selectedChannels = validateDetails({ name, channels }, prizes);
    if (!dirty) return giveaway;
    const { channels: channelEdits, ...patch } = edits;
    if (channelEdits !== undefined) patch.selectedChannels = selectedChannels;
    if (patch.name !== undefined) patch.name = patch.name.trim();
    if (patch.prizes) patch.prizes = patch.prizes.map(({ localId, ...prize }) => ({
      ...prize, placeStart: Number(prize.placeStart), placeEnd: Number(prize.placeEnd),
    }));
    return adopt(await api.save(bot.id, id, patch));
  }

  async function run(action, task) {
    if (busy) return;
    setBusy(action);
    setError('');
    try { await task(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(''); }
  }

  function upload(handler) {
    return (file, limitMiB) => run('upload', async () => {
      if (file.size > limitMiB * 1024 * 1024) throw messageError('Максимальний розмір файлу — {size} МБ.', { size: limitMiB });
      await persist();
      adopt(await handler(file));
    });
  }

  function draw(keep) {
    return run('draw', async () => {
      const next = await persist();
      const plan = giveawayPrizes(next.prizes).map(prize => keep ? prize : withWinners(prize, []));
      const result = await api.draw(bot.id, id, plan);
      adopt({ ...next, prizes: result });
      notify('Обрано переможців');
    });
  }

  function publish() {
    return run('publish', async () => {
      const next = await persist();
      const result = await api.publish(bot.id, id, next);
      adopt(await load());
      if (result.sent > 0) notify('Результати надіслано в Telegram');
      if (result.failed > 0) setError('Окремі канали не отримали результат. Перевірте звіт публікації.');
    });
  }

  return <section className="panel" aria-busy={Boolean(busy)}>
    <PanelHeader title={giveaway.name || t('Розіграш без назви')} detail={bot.name}>
      <div className="row-actions">
        <Status value={readOnly ? 'active' : 'draft'} label={t(readOnly ? 'Опубліковано' : 'Чернетка')} />
        {!readOnly && <>
          <Button icon={Save} variant="primary" disabled={!dirty || Boolean(busy)} onClick={() => run('save', async () => {
            await persist();
            notify('Зміни збережено');
          })}>{t('Зберегти')}</Button>
          <IconButton icon={Trash2} label={t('Видалити розіграш')}
            disabled={Boolean(busy) || deliveries.some(row => row.success)} onClick={() => setConfirm('delete')} />
        </>}
      </div>
    </PanelHeader>
    <div className="panel-inset">
      <SectionTabs label={t('Розіграш')} values={tabs} value={tab} onChange={setTab} />
      {busy && <p role="status">{t(busy === 'publish' ? 'Публікуємо результати в Telegram…' : 'Зачекайте…')}</p>}
      {error && <p role="alert" className="error">{t(error)}</p>}
    </div>
    {tab === 'details' && <div className="panel-inset stack tight">
      <Field label={t('Назва')}><input name="name" value={name} disabled={lockedDetails || Boolean(busy)}
        onChange={event => edit({ name: event.target.value })} maxLength={160} required /></Field>
      <Field label={t('Опис')}><textarea name="description" value={description} disabled={lockedDetails || Boolean(busy)}
        onChange={event => edit({ description: event.target.value })} rows={3} /></Field>
      <div className="row-actions">{colors.map(([key, label]) => <label className="color-control" key={key}>
        {t(label)}<input type="color" name={key} value={palette[key]} disabled={lockedDetails || Boolean(busy)}
          onChange={event => edit({ colorPalette: { ...palette, [key]: event.target.value } })} />
      </label>)}</div>
      <GiveawayImage label={t('Фонове зображення')} path={edits.clearBackground ? null : giveaway.backgroundImage}
        upload={upload(file => api.uploadBackground(bot.id, id, file))} remove={() => edit({ clearBackground: true })}
        busy={Boolean(busy)} readOnly={lockedDetails} />
      <div className="giveaway-art" style={{ backgroundColor: palette.backgroundColor, color: palette.participantColor }}>
        <Gift aria-hidden="true" size={29} /><strong>{name}</strong>
        <span>{number(people.length)} {t('учасників ·')} {number(slots.length)} {t('призових місць')}</span>
      </div>
    </div>}
    {tab === 'participants' && <Participants people={people} readOnly={lockedDetails} busy={Boolean(busy)}
      importFile={upload(file => api.importParticipants(bot.id, id, file))}
      addAudience={() => run('audience', async () => {
        await persist();
        adopt(await api.addAudience(bot.id, id));
      })}
      update={(person, patch) => run('participant', async () => {
        await persist();
        adopt(await api.updateParticipant(bot.id, id, person.userId, patch));
      })} />}
    {tab === 'prizes' && <div className="panel-inset stack tight">
      {prizes.map((prize, index) => <fieldset key={prize._id ?? prize.localId ?? index} className="question" disabled={lockedDetails || Boolean(busy)}>
        <legend>{t('Приз')} {index + 1}</legend>
        <Field label={t('Назва призу')}><input value={prize.name} onChange={event => editPrize(index, { ...prize, name: event.target.value })} /></Field>
        <div className="form-grid">{[['placeStart', 'Перше місце'], ['placeEnd', 'Останнє місце']].map(([key, label]) =>
          <Field key={key} label={t(label)}><input type="number" min="1" max="100" value={prize[key]}
            onChange={event => editPrize(index, withWinners({ ...prize, [key]: event.target.value }, []))} /></Field>)}</div>
        <div className="row-actions">
          <GiveawayImage label={t('Зображення призу')} path={prize.prizeImage} readOnly={lockedDetails} busy={Boolean(busy)}
            upload={upload(file => api.uploadPrize(bot.id, id, index, file))}
            remove={() => editPrize(index, { ...prize, prizeImage: null })} />
          {!lockedDetails && <IconButton icon={Trash2} label={t('Видалити приз · ') + prize.name}
            onClick={() => edit({ prizes: prizes.filter((_, i) => i !== index) })} />}
        </div>
      </fieldset>)}
      {!lockedDetails && <Button icon={Plus} disabled={Boolean(busy) || slots.length >= 100} onClick={() => {
        const occupied = new Set(slots.map(slot => slot.place));
        const place = Array.from({ length: 100 }, (_, index) => index + 1).find(value => !occupied.has(value));
        if (place) edit({ prizes: [...prizes, { localId: uid(), placeStart: place, placeEnd: place, name: t('Новий приз'), winners: [] }] });
      }}>{t('Додати приз')}</Button>}
    </div>}
    {tab === 'winners' && <>
      <div className="panel-inset row-actions">
        {!lockedDetails && <>
          <Button icon={Shuffle} disabled={Boolean(busy) || !slots.length || ready || people.length < slots.length}
            onClick={() => draw(true)}>{t('Заповнити вільні місця')}</Button>
          <Button icon={Shuffle} disabled={Boolean(busy) || !winners.length || people.length < slots.length}
            onClick={() => setConfirm('redraw')}>{t('Провести жеребкування заново')}</Button>
        </>}
        <Button icon={Download} disabled={Boolean(busy) || !winners.length} onClick={() => run('export', async () => {
          await exportExcel('brandbot-winners', [t('Місце'), t('Учасник'), 'Telegram', t('Приз')],
            winners.map(winner => [winner.place, winner.name, winner.handle, winner.prize]));
        })}>Excel</Button>
      </div>
      <WinnerTable prizes={prizes} readOnly={lockedDetails} busy={Boolean(busy)} update={editPrize} people={people} />
    </>}
    {tab === 'publication' && <div className="panel-inset stack tight">
      <Field label={t('Канали публікації')} help={t('Вкажіть @ім’я або ID каналу через кому.')}>
        <input name="channels" value={channels} onChange={event => edit({ channels: event.target.value })}
          disabled={readOnly || Boolean(busy)} placeholder="@community" />
      </Field>
      {!ready && <p className="muted">{t('Для відео й публікації вкажіть назву та заповніть усі призові місця.')}</p>}
      <div className="row-actions">
        <Button icon={Download} disabled={!ready || Boolean(busy)} onClick={() => setVideo(preview())}>{t('Створити відео')}</Button>
        {!readOnly && <Button variant="primary" icon={Rocket} disabled={!ready || !channelsFrom(channels).length || Boolean(busy)}
          onClick={() => setConfirm('publish')}>{t('Опублікувати в Telegram')}</Button>}
      </div>
      {deliveries.length > 0 && <DataTable label={t('Журнал публікацій')} headings={['Канал', 'Дата', 'Статус']}>
        {deliveries.map(row => <tr key={row.channelId}>
          <th scope="row">{row.channelId}</th><td>{date(row.when)}</td>
          <td><Status value={row.success ? 'active' : 'paused'} label={t(row.success ? 'Доставлено' : 'Не доставлено')} /></td>
        </tr>)}
      </DataTable>}
    </div>}
    {video && <GiveawayVideo giveaway={video} close={() => setVideo(null)} />}
    {confirm === 'redraw' && <Confirm close={() => setConfirm('')} title={t('Провести жеребкування заново?')}
      text={t('Поточні призначення переможців буде замінено.')} confirmLabel={t('Жеребкувати')} onConfirm={() => draw(false)} />}
    {confirm === 'delete' && <Confirm close={() => setConfirm('')} title={t('Видалити розіграш?')}
      text={giveaway.name} onConfirm={() => run('delete', async () => {
        await api.remove(bot.id, id);
        removed();
        notify('Розіграш видалено');
      })} />}
    {confirm === 'publish' && <Confirm close={() => setConfirm('')} title={t('Опублікувати в Telegram?')}
      text={channelsFrom(channels).join(', ')} confirmLabel={t('Опублікувати')} onConfirm={publish} />}
  </section>;
});
