import React, { useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import CodeInventory from './CodeInventory';
import { number } from './data';
import { t } from './i18n.js';
import { matchesSearch } from './list-search.js';
import { BotSelect, DataTable, Empty, Field, PageHeader, SearchField } from './ui';
import { voucherPools, vouchersHref } from './voucher-pools.js';

const labels = { quiz: 'Квіз', trivia: 'Вікторина', loyalty: 'Лояльність' };

export default function Vouchers({ data, bot, query, change, notify }) {
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const params = new URLSearchParams(query);
  const kind = params.get('kind');
  const scope = params.get('scope');
  const pools = bot ? voucherPools(bot, data.loyalty[bot.id], data.codes) : [];
  const pool = scope && pools.find(item => item.kind === kind && item.id === scope);
  const visible = pools.filter(item => (!filter || item.kind === filter) && matchesSearch(search, item.name));

  function selectBot(id) {
    window.location.hash = vouchersHref(id);
  }

  return <>
    <PageHeader title={t('Ваучери')} description={t('Запаси кодів для квізів, вікторин і програми лояльності.')}>
      {bot && <BotSelect bots={data.bots} value={bot.id} onChange={selectBot} />}
    </PageHeader>
    {!bot ? <Empty title={t('Спочатку створіть бота')} /> : pool ? <div className="stack">
      <div className="row-actions">
        <a className="button secondary" href={vouchersHref(bot.id)}><ArrowLeft size={16} aria-hidden="true" />{t('Усі запаси')}</a>
      </div>
      <CodeInventory key={pool.kind + '/' + pool.id} data={data} bot={bot} scope={pool.id}
        title={pool.name} rewardPeriod={pool.rewardPeriod} change={change} notify={notify} />
    </div> : <section className="panel">
      <div className="table-filters archive-filters voucher-pool-filters">
        <Field label={t('Тип запасу')}>
          <select value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="">{t('Усі типи')}</option>
            {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </Field>
        <SearchField label={t('Пошук запасу')} placeholder={t('Назва квізу, вікторини або періоду')} value={search} onChange={setSearch} />
      </div>
      <DataTable label={t('Запаси ваучерів')} headings={[t('Назва'), t('Тип запасу'), t('Доступні'), t('Видані'), '']} empty={!visible.length}>
        {visible.map(item => <tr key={item.kind + '/' + item.id}>
          <th scope="row">{item.name}</th><td>{t(labels[item.kind])}</td>
          <td className="numeric">{number(item.available)}</td><td className="numeric">{number(item.used)}</td>
          <td><a className="button secondary" href={vouchersHref(bot.id, item.kind, item.id)}
            aria-label={t('Відкрити') + ' · ' + item.name}>{t('Відкрити')}<ArrowRight size={15} aria-hidden="true" /></a></td>
        </tr>)}
      </DataTable>
    </section>}
  </>;
}
