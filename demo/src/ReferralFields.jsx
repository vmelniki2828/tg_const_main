import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Link2, Plus, Search, Trash2 } from 'lucide-react';
import { errorText, t } from './i18n';
import { studioApi } from './studio-api';
import { buildReferralUrl, maxReferralParameters, referralBase } from './referral-url';
import { Button, Field, IconButton, Modal } from './ui';

function ReferralPicker({ initialChannel, select, close }) {
  const [channels, setChannels] = useState(null);
  const [chatId, setChatId] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(null);

  async function search(channel, q, cursor) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setProblem('');
    if (!cursor) setResult(null);
    try {
      const value = await studioApi.searchReferrals({ chatId: channel, q, cursor }, controller.signal);
      if (!controller.signal.aborted) setResult(previous => ({
        q, next: value.nextCursor, items: [...(cursor ? previous.items : []), ...value.items],
      }));
    } catch (error) {
      if (!controller.signal.aborted) setProblem(errorText(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    studioApi.referralChannels(controller.signal).then(({ configured, channels }) => {
      if (controller.signal.aborted) return;
      setChannels(channels);
      if (!configured) {
        setProblem(t('Підключення до ApproverBot ще не налаштовано.'));
        return;
      }
      const channel = channels.find(item => item.id === initialChannel) ?? channels[0];
      if (channel) {
        setChatId(channel.id);
        void search(channel.id, '');
      }
    }).catch(error => { if (!controller.signal.aborted) { setChannels([]); setProblem(errorText(error)); } });
    return () => { controller.abort(); request.current?.abort(); };
  }, [initialChannel]);

  function changeChannel(value) {
    request.current?.abort();
    setChatId(value);
    setResult(null);
    setProblem('');
    setLoading(false);
  }

  const items = result?.items.filter(item => referralBase(item.url)) ?? [];
  return <Modal title={t('Вибрати посилання з ApproverBot')} close={close} wide>
    <div className="dialog-content referral-picker">
      {Boolean(channels?.length) && <search>
        <form method="post" action="/api/studio/referrals/search" aria-label={t('Пошук реферальних посилань')}
          onSubmit={event => { event.preventDefault(); void search(chatId, query.trim()); }}>
          {channels.length > 1 && <Field label={t('Канал бренду')}>
            <select name="chatId" value={chatId} onChange={event => changeChannel(event.target.value)}>
              {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
            </select>
          </Field>}
          <Field label={t('Назва або URL')}>
            <input type="search" name="q" autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off"
              spellCheck={false} maxLength={200} value={query} onChange={event => setQuery(event.target.value)} />
          </Field>
          <Button type="submit" icon={Search} disabled={loading}>{t('Пошук')}</Button>
        </form>
      </search>}
      {(loading || !channels) && <small role="status">{t('Завантажуємо посилання…')}</small>}
      {problem && <small className="warning-text" role="alert">{problem}</small>}
      {result && !loading && !items.length && <small role="status">{t('Придатних посилань на цій сторінці немає.')}</small>}
      {items.length > 0 && <ul className="referral-options">
        {items.map(item => <li key={item.linkId}>
          <button type="button" onClick={() => select(item)}>
            <strong>{item.name}</strong>
            {item.description && item.description !== item.name && <small>{item.description}</small>}
            <small>{item.url}</small>
          </button>
        </li>)}
      </ul>}
      {result?.next && <Button disabled={loading} onClick={() => search(chatId, result.q, result.next)}>
        {t('Завантажити ще')}
      </Button>}
    </div>
  </Modal>;
}

export default function ReferralFields({ button, update, open }) {
  const referral = button.referral;
  const chatId = referral?.chatId, linkId = referral?.linkId;
  const [picking, setPicking] = useState(false);
  const [source, setSource] = useState(null);
  const parameters = referral?.parameters ?? [];

  useEffect(() => {
    setSource(null);
    if (!open || !chatId || !linkId) return;
    const controller = new AbortController();
    studioApi.referralReference(chatId, linkId, controller.signal).then(item => {
      if (!controller.signal.aborted) setSource(item);
    }).catch(() => {
      if (!controller.signal.aborted) setSource({ unavailable: true });
    });
    return () => controller.abort();
  }, [open, chatId, linkId]);

  const preview = referral ? buildReferralUrl(source?.url ?? button.url, parameters, referral.replace) : '';
  const setParameters = next => update({ referral: { ...referral, parameters: next } });
  function setParameter(index, patch) {
    setParameters(parameters.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  function choose(item) {
    update({ url: item.url, referral: { chatId: item.chatId, linkId: item.linkId, name: item.name,
      parameters, replace: referral?.replace ?? false } });
    setPicking(false);
  }

  return <>
    {referral ? <div className="referral-binding">
      <div className="referral-selected"><Link2 size={16} aria-hidden="true" /> <strong>{source?.name ?? referral.name}</strong></div>
      <div className="keyboard-editor-actions">
        <Button onClick={() => setPicking(true)}>{t('Змінити посилання')}</Button>
        <Button onClick={() => update({ referral: null, url: preview || source?.url || button.url })}>{t('Зробити звичайним URL')}</Button>
      </div>
      <fieldset className="question referral-parameters">
        <legend>{t('Параметри URL')}</legend>
        {parameters.map((row, index) => <div className="referral-parameter" key={index}>
          <Field label={t('Ключ параметра {index}', { index: index + 1 })}>
            <input name={'param-key-' + index} maxLength={64} value={row.key} placeholder="utm_source"
              autoCapitalize="none" spellCheck={false} onChange={event => setParameter(index, { key: event.target.value })} />
          </Field>
          <Field label={t('Значення параметра {index}', { index: index + 1 })}>
            <input name={'param-value-' + index} maxLength={512} value={row.value}
              onChange={event => setParameter(index, { value: event.target.value })} />
          </Field>
          <IconButton icon={Trash2} label={t('Видалити параметр')}
            onClick={() => setParameters(parameters.filter((_, i) => i !== index))} />
        </div>)}
        <Button icon={Plus} disabled={parameters.length >= maxReferralParameters}
          onClick={() => setParameters([...parameters, { key: '', value: '' }])}>{t('Додати параметр')}</Button>
        {parameters.length > 0 && <label className="checkbox">
          <input name="replace-url-parameters" type="checkbox" checked={referral.replace}
            onChange={event => update({ referral: { ...referral, replace: event.target.checked } })} />
          {t('Замінювати параметри з однаковим ключем')}
        </label>}
      </fieldset>
      <Field label={t('Підсумковий URL')}>
        <input type="url" name="effective-url" readOnly value={preview} />
      </Field>
      {preview && <a className="link-action referral-preview-link" href={preview} target="_blank" rel="noopener noreferrer">
        {t('Відкрити посилання')} <ExternalLink size={13} />
      </a>}
      {source?.unavailable && <small>{t('Попередній перегляд за збереженою адресою.')}</small>}
      {!preview && <small className="warning-text">{t('Перевірте адресу та ключі параметрів.')}</small>}
    </div> : <>
      <Field label={t('Посилання')} help={t('Підтримуються URL з http://, https:// і tg://.')}>
        <input type="url" placeholder="https://example.com" value={button.url || ''} onChange={event => update({ url: event.target.value })} />
      </Field>
      <Button icon={Link2} onClick={() => setPicking(true)}>{t('Вибрати посилання з ApproverBot')}</Button>
    </>}
    {picking && <ReferralPicker initialChannel={chatId} select={choose} close={() => setPicking(false)} />}
  </>;
}
