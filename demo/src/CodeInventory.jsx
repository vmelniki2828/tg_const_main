import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileUp, Plus, Search, Trash2 } from 'lucide-react';
import { t } from './i18n.js';
import { day, exportExcel, number, periods, uid } from './data';
import { periodName } from './loyalty-periods.js';
import { Button, Confirm, DataTable, Field, IconButton, PanelHeader, Status } from './ui';
import { archiveHref } from './workspace-api';
import { useLiveResource } from './live-resource.js';
import { voucherApi } from './voucher-api.js';
import { decodeVoucherFile, parseVoucherCodes } from './voucher-import.js';

export async function downloadReport(notify, name, headers, rows) {
  try { await exportExcel(name, headers, rows); notify("Звіт завантажено"); }
  catch { notify("Не вдалося створити звіт"); }
}

export default function CodeInventory(props) {
  if (props.live) return <LiveCodeInventory {...props} />;
  return <LocalCodeInventory {...props} />;
}

function LocalCodeInventory({ data, bot, scope, change, notify, rewardPeriod, title }) {
  const names = new Map(data.people.filter(person => person.botId === bot.id).map(person => [person.id, person.name]));
  const codes = data.codes.filter(code => code.botId === bot.id && code.scope === scope)
    .map(code => ({ ...code, used: Boolean(code.usedBy), user: names.get(code.usedBy) || code.usedBy }));
  const available = codes.filter(code => !code.used).length;
  const scopeName = title || (rewardPeriod ? periodName(rewardPeriod) : bot.blocks.find(block => block.id === scope)?.title || "Ваучери");
  function add(values) {
    let added = 0;
    change(state => {
      const unseen = new Set(state.codes.map(code => code.code.toUpperCase()));
      const additions = [];
      for (const code of values) {
        if (unseen.has(code.toUpperCase())) continue;
        unseen.add(code.toUpperCase());
        additions.push({ id: uid(), code, botId: bot.id, scope, usedBy: '', when: day(0) });
      }
      added = additions.length;
      return added ? { ...state, codes: [...state.codes, ...additions] } : state;
    }, "Імпортовано ваучери · " + scopeName);
    return { added, skipped: values.length - added };
  }
  function remove() {
    change(state => ({ ...state, codes: state.codes.filter(code => code.botId !== bot.id || code.scope !== scope || code.usedBy) }),
      "Видалено доступні ваучери");
  }
  const archive = data.archive && (!rewardPeriod || periods.includes(scope))
    ? archiveHref(rewardPeriod ? 'loyalty' : 'codes', bot.id, '', scope) : '';
  return <Inventory title={title} notify={notify} available={available} used={codes.length - available}
    codes={codes} add={add} remove={remove} archive={archive} />;
}

function LiveCodeInventory({ bot, scope, kind, rewardPeriod, title, notify }) {
  const [filters, setFilters] = useState({ page: 1, search: '', status: 'all' });
  const [keyword, setKeyword] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(filters.search.trim()), 250);
    return () => clearTimeout(timer);
  }, [filters.search]);
  const { page, status } = filters;
  const type = kind || (rewardPeriod ? 'loyalty' : 'quiz');
  const load = useCallback(signal => voucherApi.list(bot.id, type, scope, { page, status, search: keyword }, signal),
    [bot.id, type, scope, page, status, keyword]);
  const { data, error, reload } = useLiveResource(load);
  function changeFilter(values) {
    setFilters(previous => ({ ...previous, page: 1, ...values }));
  }
  async function add(codes, moveUnused) {
    const result = await voucherApi.add(bot.id, type, scope, codes, moveUnused);
    reload();
    return result;
  }
  async function remove() {
    await voucherApi.remove(bot.id, type, scope);
    if (filters.page === 1) reload();
    else changeFilter({ page: 1 });
  }
  return <Inventory title={title} notify={notify} codes={data?.rows ?? []} available={data?.available} used={data?.used}
    add={add} remove={remove} remote={{ data, error, filters, changeFilter, reload }}
    exportHref={voucherApi.exportHref(bot.id, type, scope)} showProtected={type !== 'loyalty'} />;
}

function Inventory({ title, notify, codes, available, used, add, remove, archive, remote, exportHref, showProtected }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [receipt, setReceipt] = useState(null);
  const filtered = remote ? codes : codes.filter(code => code.code.toLowerCase().includes(query.toLowerCase()) &&
    (filter === 'all' || code.used === (filter === 'used')));
  const protectedCount = remote?.data?.protected;
  const stockDetail = available === undefined ? undefined : [
    number(available) + t(' доступно · ') + number(used) + t(' видано'),
    protectedCount > 0 && t('З історією видачі: {count}', { count: number(protectedCount) }),
  ].filter(Boolean).join(' · ');
  async function mutate(operation) {
    if (pending) return;
    setPending(true);
    setFailure('');
    try { await operation(); }
    catch (error) { setFailure(error.message); }
    finally { setPending(false); }
  }
  async function submit(values, moveUnused = false) {
    if (!values.length) throw new Error('Не знайдено жодного коду для імпорту.');
    const result = await add(values, moveUnused);
    setReceipt({ ...result, moved: result.moved ?? 0, codes: result.transferable ? values : [] });
    if (result.added || result.moved) setText('');
  }
  return <section className="panel inventory">
    <PanelHeader title={title || t("Ваучери")} detail={stockDetail}>
      {exportHref ? <a className="button secondary" href={exportHref} download><Download size={17} aria-hidden="true" />Excel</a>
        : <Button icon={Download} disabled={!codes.length} onClick={() => downloadReport(notify, 'brandbot-vouchers', [t("Код"), t("Статус"), t("Учасник")],
          codes.map(code => [code.code, t(code.used ? "Видано" : "Доступний"), code.usedBy]))}>Excel</Button>}
      {archive && <a className="button secondary" href={archive}>{t("Ваучери в архіві")}</a>}
    </PanelHeader>
    {failure && <p className="panel-inset" role="alert">{t(failure)}</p>}
    <div className="inventory-form">
      <form className="inline-input" onSubmit={e => {
        e.preventDefault();
        void mutate(() => { setReceipt(null); return submit(parseVoucherCodes(text)); });
      }}>
        <Field label={t('Вставити коди')}>
          <input name="codes" placeholder={t('Вставте коди через пробіл')} value={text} onChange={event => setText(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" icon={Plus} disabled={!text.trim() || pending || (remote && !remote.data)}>{t('Додати коди')}</Button>
      </form>
      <label className="upload-button"><FileUp size={17} /> {t("Імпорт CSV")}<input type="file" disabled={pending || (remote && !remote.data)}
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onChange={event => {
        const field = event.currentTarget, file = field.files[0];
        field.value = '';
        if (file) void mutate(async () => {
          setReceipt(null);
          const buffer = await file.arrayBuffer().catch(() => { throw new Error('Не вдалося прочитати CSV'); });
          await submit(parseVoucherCodes(decodeVoucherFile(buffer), { file: true }));
        });
      }} /></label>
      <IconButton icon={Trash2} label={t("Видалити доступні ваучери")} onClick={() => setConfirm(true)} disabled={!available || pending} />
    </div>
    <div className={receipt ? 'panel-inset stack tight' : undefined}>
      <div role="status">{receipt && <>
        {receipt.availableHere === undefined
          ? t('Додано {added} · Перенесено {moved} · Пропущено {skipped}', {
            added: number(receipt.added), moved: number(receipt.moved), skipped: number(receipt.skipped),
          })
          : t('Додано {added} · Перенесено {moved} · Доступно тут з файлу: {count}', {
            added: number(receipt.added), moved: number(receipt.moved), count: number(receipt.availableHere),
          })}
        {receipt.issued > 0 && <> · {t('Уже видано: {count}', { count: number(receipt.issued) })}</>}
        {receipt.protected > 0 && <> · {t('З історією видачі: {count}', { count: number(receipt.protected) })}</>}
        {receipt.transferable > 0 && <> · {t('Невиданих кодів в інших запасах: {count}', { count: number(receipt.transferable) })}</>}
      </>}</div>
      {receipt?.transferable > 0 && <div className="row-actions">
        <Button disabled={pending} onClick={() => mutate(() => submit(receipt.codes, true))}>{t('Перенести сюди')}</Button>
      </div>}
    </div>
    {(remote || codes.length > 0) && <div className="table-filters">
      <label className="search-field"><Search size={17} /><input type="search" maxLength={128} aria-label={t("Пошук ваучера")}
        placeholder={t("Пошук за кодом")} value={remote ? remote.filters.search : query} onChange={e =>
          remote ? remote.changeFilter({ search: e.target.value }) : setQuery(e.target.value)} /></label>
      <select aria-label={t("Статус ваучера")} value={remote ? remote.filters.status : filter}
        onChange={e => remote ? remote.changeFilter({ status: e.target.value }) : setFilter(e.target.value)}>
        <option value="all">{t("Усі статуси")}</option>
        <option value="available">{t("Доступні")}</option>
        <option value="used">{t("Видані")}</option>
        {showProtected && <option value="protected">{t('З історією видачі')}</option>}
      </select>
    </div>}
    {remote?.error ? <div className="panel-inset" role="alert">{t(remote.error.message)} <Button onClick={remote.reload}>{t('Спробувати знову')}</Button></div>
      : remote && !remote.data ? <p className="panel-inset" role="status">{t('Завантажуємо…')}</p> :
    <DataTable label={t("Ваучери")} headings={[t("Код"), t("Статус"), t("Користувач")]} empty={!filtered.length}>
      {filtered.map(code => <tr key={code.id}><th scope="row"><code>{code.code}</code></th>
        <td><Status value={code.used || code.protected ? 'draft' : 'active'}
          label={t(code.protected ? 'З історією видачі' : code.used ? 'Видано' : 'Доступний')} /></td>
        <td>{code.user || code.usedBy || '—'}</td></tr>)}
    </DataTable>}
    {remote?.data && (remote.filters.page > 1 || remote.data.total > remote.data.pageSize) && <div className="panel-inset row-actions">
      <Button disabled={remote.filters.page <= 1} onClick={() => remote.changeFilter({ page: remote.filters.page - 1 })}>{t('Попередня')}</Button>
      <Button disabled={remote.filters.page * remote.data.pageSize >= remote.data.total}
        onClick={() => remote.changeFilter({ page: remote.filters.page + 1 })}>{t('Наступна')}</Button>
    </div>}
    {confirm && <Confirm close={() => setConfirm(false)} title={t("Видалити доступні ваучери?")} text={available + t(" кодів буде видалено.")}
      onConfirm={() => mutate(async () => { await remove(); notify("Доступні ваучери видалено"); })} />}
  </section>;
}
