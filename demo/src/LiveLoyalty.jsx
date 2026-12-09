import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronRight, Download, Play, Plus, Settings2, Square } from 'lucide-react';
import { download, number } from './data';
import { errorText, t } from './i18n.js';
import { useLiveResource } from './live-resource';
import { loyaltyPeriods, formatPeriodDuration, periodName } from './loyalty-periods.js';
import LoyaltyPeriodForm from './LoyaltyPeriodForm';
import { studioApi } from './studio-api';
import { BotSelect, Button, Confirm, Empty, Field, PageHeader, PanelHeader } from './ui';
import { vouchersHref } from './voucher-pools.js';

const configPath = id => '/studio/loyalty/' + encodeURIComponent(id);
const jobPath = id => '/loyalty-check/' + encodeURIComponent(id);
const states = {
  running: 'Перевірка учасників',
  completed: 'Перевірку завершено',
  cancelled: 'Перевірку скасовано',
  interrupted: 'Перевірку перервано',
  failed: 'Перевірка завершилася з помилкою',
  error: 'Перевірка завершилася з помилкою',
  disabled: 'Вимкнено',
  idle: 'Очікує перевірки'
};
const skippedReasons = {
  not_started: 'Участь ще не розпочато',
  not_due: 'Ще не настав час винагороди',
  not_subscribed: 'Немає підписки на канал',
  member_unavailable: 'Учасник недоступний у Telegram',
  disabled: 'Програму лояльності вимкнено.'
};

function useCheckProgress(botId, automatic) {
  const [job, setJob] = useState(null);
  const [auto, setAuto] = useState(null);
  const [error, setError] = useState(null);
  const [command, setCommand] = useState(false);
  const [pollKey, setPollKey] = useState(0);
  const mutation = useRef({ version: 0, active: false });

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer;
    async function poll() {
      const version = mutation.current.version;
      let interval = automatic ? 4000 : 12000;
      try {
        const [current, background] = await Promise.all([
          studioApi.request(jobPath(botId), { signal }),
          automatic ? studioApi.request('/loyalty-auto-progress/' + encodeURIComponent(botId), { signal }) : null
        ]);
        if (current.job?.status === 'running') interval = 2500;
        if (!signal.aborted && version === mutation.current.version && !mutation.current.active) {
          setJob(current.job);
          setAuto(background?.progress ?? null);
          setError(null);
        }
      } catch (failure) {
        if (!signal.aborted && version === mutation.current.version && !mutation.current.active) setError(failure);
      } finally {
        if (!signal.aborted) timer = setTimeout(poll, interval);
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [botId, automatic, pollKey]);

  async function act(path) {
    if (mutation.current.active) return;
    mutation.current = { version: mutation.current.version + 1, active: true };
    setCommand(true);
    setError(null);
    try {
      const response = await studioApi.request(path, { method: 'POST' });
      setJob(response.job);
      setPollKey(current => current + 1);
    } catch (failure) { setError(failure); }
    finally {
      mutation.current.active = false;
      setCommand(false);
    }
  }

  function start(period) {
    const id = encodeURIComponent(botId);
    return act(period ? '/force-give-loyalty-rewards-period/' + id + '/' + encodeURIComponent(period)
      : '/force-give-loyalty-rewards-all/' + id);
  }
  return { job, auto: automatic ? auto : null, command, error, start, cancel: () => act(jobPath(botId) + '/cancel') };
}

function CheckStatus({ progress, label }) {
  const max = Math.max(1, progress.total);
  const value = progress.total ? Math.min(progress.checked, max)
    : progress.status === 'running' ? undefined : Number(progress.status === 'completed');
  return <>
    <strong>{t(label)} · <span role="status">{t(states[progress.status] ?? progress.status)}</span></strong>
    <span>{number(progress.checked)} {t('з')} {number(progress.total)} {t('учасників')}</span>
    <progress aria-label={t(label)} value={value} max={max} />
  </>;
}

function LoyaltyChecks({ check, periods }) {
  const { job, auto, command, error, cancel } = check;
  if (!job && !auto && !error) return null;
  const target = job && periods.find(period => period.id === job.period);
  return <section className="panel">
    <PanelHeader title={t('Перевірка учасників')} />
    <div className="panel-inset stack tight">
      {error && <p className="error" role="alert">{errorText(error)}</p>}
      {job && <div className="job">
        <CheckStatus progress={job} label="Вручну" />
        {target && <small>{periodName(target)}</small>}
        <div className="job-counts">
          <span>{t('Видано')} <b>{number(job.issued)}</b></span>
          <span>{t('Видано раніше')} <b>{number(job.alreadyIssued)}</b></span>
          <span>{t('Бракує кодів')} <b>{number(job.noStock)}</b></span>
          <span>{t('Помилки')} <b>{number(job.errorCount)}</b></span>
        </div>
        {Object.entries(job.skipped ?? {}).map(([reason, count]) =>
          <small key={reason}>{t(skippedReasons[reason] ?? reason)} · {number(count)}</small>)}
        {job.error && <p className="error">{t(job.error)}</p>}
        {job.status === 'running' && <Button icon={Square} onClick={cancel} disabled={command || job.cancelRequested}>
          {t(job.cancelRequested ? 'Скасовуємо перевірку…' : 'Скасувати перевірку')}
        </Button>}
      </div>}
      {auto && <div className="job">
        <CheckStatus progress={auto} label="Автоматично" />
        <small>{t('Помилки')} · {number(auto.errors ?? 0)}</small>
        {auto.error && <p className="error">{t(auto.error)}</p>}
      </div>}
    </div>
  </section>;
}

function LoyaltySettings({ fields, setFields, save, saving }) {
  const set = (key, value) => setFields(current => ({ ...current, [key]: value }));
  return <section className="panel">
    <PanelHeader title={t('Програма')} detail={t('Налаштування участі')} />
    <form className="panel-inset stack tight" aria-label={t('Налаштування участі')} onSubmit={save}>
      <label className="toggle"><input type="checkbox" checked={fields.enabled} onChange={e => set('enabled', e.target.checked)} /><span>{t('Програму увімкнено')}</span></label>
      <label className="toggle"><input type="checkbox" checked={fields.auto} onChange={e => set('auto', e.target.checked)} /><span>{t('Автоматична перевірка для активного бота')}</span></label>
      <label className="toggle"><input type="checkbox" checked={fields.requires} onChange={e => set('requires', e.target.checked)} /><span>{t('Потрібна підписка на канал')}</span></label>
      {fields.requires && <>
        <Field label={t('Telegram-канал')} help="@channel / -100…">
          <input value={fields.channel} required={fields.enabled} maxLength={128} spellCheck={false} autoCapitalize="none" autoCorrect="off"
            onChange={e => set('channel', e.target.value)} />
        </Field>
        <Field label={t('Ім’я користувача каналу')}>
          <input value={fields.channelUsername} maxLength={128} spellCheck={false} autoCapitalize="none" autoCorrect="off"
            onChange={e => set('channelUsername', e.target.value)} />
        </Field>
        <Field label={t('Назва каналу')}><input value={fields.channelTitle} maxLength={256} onChange={e => set('channelTitle', e.target.value)} /></Field>
        <Field label={t('Повідомлення для непідписаних')}><textarea rows={3} maxLength={2000} value={fields.missing} onChange={e => set('missing', e.target.value)} /></Field>
      </>}
      <div className="row-actions"><Button variant="primary" type="submit" disabled={saving}>{t('Зберегти')}</Button></div>
    </form>
  </section>;
}

function LoyaltyPanel({ initial, bot, bots, setBot, notify }) {
  const [config, setConfig] = useState(initial);
  const [fields, setFields] = useState(() => {
    const { rewards, ...settings } = initial;
    return settings;
  });
  const [selection, setSelection] = useState('30d');
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(false);
  const periods = loyaltyPeriods(config);
  const selected = periods.find(period => period.id === selection) ?? periods[0];
  const check = useCheckProgress(bot.id, config.enabled && config.auto && bot.status === 'active');
  const locked = check.command || check.job?.status === 'running' || !config.enabled;
  const path = configPath(bot.id);

  async function saveSettings(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { config: saved } = await studioApi.request(path, { method: 'PUT', json: fields });
      setConfig(current => ({ ...saved, rewards: current.rewards }));
      notify('Налаштування збережено');
    } catch (failure) { setError(failure); }
    finally { setSaving(false); }
  }

  async function savePeriod(json) {
    const creating = editing === 'new';
    const response = await studioApi.request(path + '/periods' + (creating ? '' : '/' + encodeURIComponent(editing)),
      { method: creating ? 'POST' : 'PUT', json });
    setConfig(current => ({ ...current, rewards: response.config.rewards }));
    setSelection(response.periodId);
    setEditing(current => current === editing ? null : current);
    notify('Період збережено');
  }

  async function exportStats() {
    setExporting(true);
    setError(null);
    try {
      const csv = await studioApi.request('/export-loyalty-stats/' + encodeURIComponent(bot.id), { responseType: 'blob', timeout: 120000 });
      download(csv, 'brandbot-loyalty-' + bot.id + '.csv', 'text/csv;charset=utf-8');
    } catch (failure) { setError(failure); }
    finally { setExporting(false); }
  }

  return <>
    <PageHeader title={t('Лояльність')} description={t('Умови участі, періоди винагород і перевірка видачі ваучерів.')}>
      <BotSelect bots={bots} value={bot.id} onChange={setBot} />
      <Button variant="primary" icon={Play} onClick={() => setConfirm({})} disabled={locked || !periods.some(period => period.enabled)}>
        {t('Перевірити всі періоди')}
      </Button>
      <Button icon={Download} disabled={exporting} onClick={exportStats}>{t('Експорт CSV')}</Button>
    </PageHeader>
    {error && <p className="error" role="alert">{errorText(error)}</p>}
    <div className="feature-grid">
      <div className="stack">
        <LoyaltySettings fields={fields} setFields={setFields} save={saveSettings} saving={saving} />
        <section className="panel">
          <PanelHeader title={t('Періоди')}>
            <Button icon={Plus} onClick={() => setEditing('new')}>{t('Додати період')}</Button>
          </PanelHeader>
          <div className="vertical-list">{periods.map(period => <button key={period.id} type="button"
            aria-pressed={selected?.id === period.id} onClick={() => setSelection(period.id)}>
            <CalendarDays size={17} aria-hidden="true" /><span>{periodName(period)}<small>
              {period.name && formatPeriodDuration(period.duration) + ' · '}{t(period.enabled ? 'Увімкнено' : 'Вимкнено')}
            </small></span><ChevronRight size={16} aria-hidden="true" />
          </button>)}</div>
        </section>
      </div>
      <div className="stack">
        {selected && <section className="panel">
          <PanelHeader title={t('Винагорода · ') + periodName(selected)} detail={formatPeriodDuration(selected.duration)} />
          <div className="panel-inset stack tight">
            {selected.message && <p>{selected.message}</p>}
            <div className="row-actions">
              <a className="button secondary" href={vouchersHref(bot.id, 'loyalty', selected.id)}>{t('Керувати ваучерами')}</a>
              <Button icon={Settings2} onClick={() => setEditing(selected.id)}>{t('Налаштувати період')}</Button>
              <Button icon={Play} onClick={() => setConfirm({ period: selected.id })} disabled={locked || !selected.enabled}>{t('Перевірити цей період')}</Button>
            </div>
          </div>
        </section>}
        <LoyaltyChecks check={check} periods={periods} />
      </div>
    </div>
    {editing && <LoyaltyPeriodForm key={editing} period={periods.find(period => period.id === editing)}
      save={savePeriod} close={() => setEditing(null)} />}
    {confirm && <Confirm title={t('Запустити перевірку лояльності?')}
      text={t('Учасники, які виконали умови, отримають доступні ваучери.')}
      confirmLabel={t('Запустити')} close={() => setConfirm(null)} onConfirm={() => check.start(confirm.period)} />}
  </>;
}

export default function LiveLoyalty({ bot, bots, setBot, notify }) {
  const id = bot?.id;
  const load = useCallback(signal => id ? studioApi.request(configPath(id), { signal }) : Promise.resolve(null), [id]);
  const { data, error, reload } = useLiveResource(load);
  if (bot && data) return <LoyaltyPanel key={id} initial={data.config} bot={bot} bots={bots} setBot={setBot} notify={notify} />;
  return <>
    <PageHeader title={t('Лояльність')}>{bot && <BotSelect bots={bots} value={id} onChange={setBot} />}</PageHeader>
    {!bot ? <Empty title={t('Спочатку створіть бота')} /> : error
      ? <div role="alert"><p>{errorText(error)}</p><Button onClick={reload}>{t('Спробувати знову')}</Button></div>
      : <p role="status">{t('Завантажуємо налаштування лояльності…')}</p>}
  </>;
}
