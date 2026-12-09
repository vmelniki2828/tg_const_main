import React, { useState } from 'react';
import { Download, FileUp, Plus, Search, Trash2 } from 'lucide-react';
import { t } from './i18n.js';
import { day, exportExcel, importCsv, number, periods, uid } from './data';
import { periodName } from './loyalty-periods.js';
import { Button, Confirm, DataTable, Field, IconButton, PanelHeader, Status } from './ui';
import { archiveHref } from './workspace-api';

export async function downloadReport(notify, name, headers, rows) {
  try { await exportExcel(name, headers, rows); notify("Звіт завантажено"); }
  catch { notify("Не вдалося створити звіт"); }
}

export default function CodeInventory({ data, bot, scope, change, notify, rewardPeriod, title }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [confirm, setConfirm] = useState(false);
  const codes = data.codes.filter(code => code.botId === bot.id && code.scope === scope);
  const filtered = codes.filter(code => code.code.toLowerCase().includes(query.toLowerCase()) && (filter === 'all' || Boolean(code.usedBy) === (filter === 'used')));
  const available = codes.filter(code => !code.usedBy).length;
  const scopeName = title || (rewardPeriod ? periodName(rewardPeriod) : bot.blocks.find(block => block.id === scope)?.title || "Ваучери");
  function add(raw) {
    const values = importCsv(raw).flatMap(row => row.length === 1 ? row[0].split(/\s+/) : [row[0]])
      .filter(code => code && !/^(?:code|promocode|promo_code|voucher|промокод|код|ваучер)$/i.test(code));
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
    if (!added) { notify("Нових кодів немає"); return; }
    setText('');
    notify(t("Додано кодів: ") + added);
  }
  return <section className="panel inventory">
    <PanelHeader title={title || t("Ваучери")} detail={number(available) + t(" доступно · ") + number(codes.length - available) + t(" видано")}>
      <Button icon={Download} onClick={() => downloadReport(notify, 'brandbot-vouchers', [t("Код"), t("Статус"), t("Учасник")], codes.map(code => [code.code, code.usedBy ? t("Видано") : t("Доступний"), code.usedBy]))}>Excel</Button>
      {data.archive && (!rewardPeriod || periods.includes(scope)) && <a className="button secondary" href={archiveHref(rewardPeriod ? 'loyalty' : 'codes', bot.id, '', scope)}>{t("Ваучери в архіві")}</a>}
    </PanelHeader>
    <div className="inventory-form">
      <form className="inline-input" onSubmit={e => { e.preventDefault(); add(text); }}>
        <Field label={t('Вставити коди')}>
          <input name="codes" placeholder={t('Вставте коди через пробіл')} value={text} onChange={event => setText(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" icon={Plus} disabled={!text.trim()}>{t('Додати коди')}</Button>
      </form>
      <label className="upload-button"><FileUp size={17} /> {t("Імпорт CSV")}<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={async event => {
        const field = event.currentTarget, file = field.files[0];
        if (file) { try { add(await file.text()); } catch { notify("Не вдалося прочитати CSV"); } }
        field.value = '';
      }} /></label>
      <IconButton icon={Trash2} label={t("Видалити доступні ваучери")} onClick={() => setConfirm(true)} disabled={!available} />
    </div>
    {!!codes.length && <div className="table-filters">
      <label className="search-field"><Search size={17} /><input type="search" aria-label={t("Пошук ваучера")} placeholder={t("Пошук за кодом")} value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select aria-label={t("Статус ваучера")} value={filter} onChange={e => setFilter(e.target.value)}><option value="all">{t("Усі статуси")}</option><option value="available">{t("Доступні")}</option><option value="used">{t("Видані")}</option></select>
    </div>}
    <DataTable label={t("Ваучери")} headings={[t("Код"), t("Статус"), t("Користувач")]} empty={!filtered.length}>
      {filtered.map(code => <tr key={code.id}><th scope="row"><code>{code.code}</code></th>
        <td><Status value={code.usedBy ? 'draft' : 'active'} label={code.usedBy ? t("Видано") : t("Доступний")} /></td>
        <td>{data.people.find(person => person.botId === bot.id && person.id === code.usedBy)?.name || (code.usedBy ? code.usedBy : '—')}</td></tr>)}
    </DataTable>
    {confirm && <Confirm close={() => setConfirm(false)} title={t("Видалити доступні ваучери?")} text={available + t(" кодів буде видалено.")}
      onConfirm={() => { change(state => ({ ...state, codes: state.codes.filter(code => code.botId !== bot.id || code.scope !== scope || code.usedBy) }), "Видалено доступні ваучери"); notify("Доступні ваучери видалено"); }} />}
  </section>;
}
