import React, { useCallback, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import CodeInventory from './CodeInventory';
import { number } from './data';
import { t } from './i18n.js';
import { matchesSearch } from './list-search.js';
import { BotSelect, Button, DataTable, Empty, Field, PageHeader, PanelHeader, SearchField } from './ui';
import { voucherPools, vouchersHref } from './voucher-pools.js';
import { useLiveResource } from './live-resource.js';
import { voucherApi } from './voucher-api.js';

const labels = { quiz: 'Квіз', trivia: 'Вікторина', loyalty: 'Лояльність' };

function PoolTable({ label, pools, botId }) {
  return <DataTable label={label} headings={[t('Назва'), t('Тип запасу'), t('Доступні'), t('Видані'), '']}>
    {pools.map(item => <tr key={item.kind + '/' + item.id}>
      <th scope="row">{item.name}</th><td>{t(labels[item.kind])}</td>
      <td className="numeric">{number(item.available)}</td><td className="numeric">{number(item.used)}</td>
      <td><a className="button secondary" href={vouchersHref(botId, item.kind, item.id)}
        aria-label={t('Поповнити') + ' · ' + item.name}><Plus size={15} aria-hidden="true" />{t('Поповнити')}</a></td>
    </tr>)}
  </DataTable>;
}

export default function Vouchers(props) {
  if (props.live && props.bot) return <LiveVouchers {...props} />;
  return <VoucherPage {...props} />;
}

function LiveVouchers({ bot, ...props }) {
  const load = useCallback(signal => voucherApi.overview(bot.id, signal), [bot.id, props.query]);
  const { data, error, reload } = useLiveResource(load);
  return <VoucherPage {...props} bot={bot} overview={{ data, error, reload }} />;
}

function VoucherPage({ data, bot, query, change, notify, overview }) {
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const params = new URLSearchParams(query);
  const kind = params.get('kind');
  const scope = params.get('scope');
  const stock = overview?.data;
  const pools = bot && (!overview || stock) ? voucherPools(bot,
    stock?.config ?? data.loyalty?.[bot.id], data.codes ?? [], stock) : [];
  const pool = scope && pools.find(item => item.kind === kind && item.id === scope);
  const visible = pools.filter(item => (!filter || item.kind === filter) && matchesSearch(search, item.name));
  const active = visible.filter(item => item.active);
  const other = visible.filter(item => !item.active);

  function selectBot(id) {
    window.location.hash = vouchersHref(id);
  }

  return <>
    <PageHeader title={t('Ваучери')} description={t('Кожен квіз, вікторина й період лояльності мають свій запас кодів.')}>
      {bot && <BotSelect bots={data.bots} value={bot.id} onChange={selectBot} />}
    </PageHeader>
    {!bot ? <Empty title={t('Спочатку створіть бота')} />
      : overview?.error ? <section className="panel panel-inset" role="alert">
        <p>{t(overview.error.message)}</p><Button onClick={overview.reload}>{t('Спробувати знову')}</Button>
      </section>
      : overview && !stock ? <p role="status">{t('Завантажуємо…')}</p>
      : pool ? <div className="stack">
      <div className="row-actions">
        <a className="button secondary" href={vouchersHref(bot.id)}><ArrowLeft size={16} aria-hidden="true" />{t('Усі запаси')}</a>
      </div>
      <CodeInventory key={pool.kind + '/' + pool.id} data={data} bot={bot} scope={pool.id}
        title={pool.name} rewardPeriod={pool.rewardPeriod} kind={pool.kind} live={Boolean(overview)} change={change} notify={notify} />
    </div> : <div className="stack">
      <section className="panel">
        <PanelHeader title={t('Активні запаси')} />
        <div className="table-filters archive-filters">
          <Field label={t('Тип запасу')}>
            <select value={filter} onChange={event => setFilter(event.target.value)}>
              <option value="">{t('Усі типи')}</option>
              {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </Field>
          <SearchField label={t('Пошук запасу')} placeholder={t('Назва квізу, вікторини або періоду')} value={search} onChange={setSearch} />
        </div>
        {active.length ? <PoolTable label={t('Активні запаси')} pools={active} botId={bot.id} /> :
          <Empty title={t(visible.length ? 'Немає активних запасів' : 'Нічого не знайдено')} />}
      </section>
      {other.length > 0 && <details className="panel voucher-other-pools" open={Boolean(search.trim())}>
        <summary>{t('Інші запаси')} <small>({number(other.length)})</small></summary>
        <PoolTable label={t('Інші запаси')} pools={other} botId={bot.id} />
      </details>}
    </div>}
  </>;
}
