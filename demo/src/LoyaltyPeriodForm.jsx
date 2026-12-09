import React, { useEffect, useRef, useState } from 'react';
import { errorText, t } from './i18n.js';
import { durationUnits } from './loyalty-periods.js';
import { Button, Field, Modal } from './ui';

const units = { minute: 'Хвилини', hour: 'Години', day: 'Дні' };

export default function LoyaltyPeriodForm({ period, close, save }) {
  const [unit, setUnit] = useState(period?.duration.unit ?? 'day');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const alert = useRef(null);
  const title = t(period ? 'Налаштувати період' : 'Додати період');
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    try {
      await save({
        name: form.get('name'), amount: Number(form.get('amount')), unit,
        enabled: form.has('enabled'), message: form.get('message'),
      });
    } catch (failure) { setError(failure); }
    finally { setSaving(false); }
  }

  return <Modal title={title} close={close}>
    <form className="loyalty-period-form" aria-label={title} onSubmit={submit} onChange={() => setError(null)}>
      <div className="dialog-content stack tight">
        <Field label={t('Назва періоду')} help={t('Якщо залишити порожнім, назвою буде тривалість.')}>
          <input name="name" maxLength={80} defaultValue={period?.name} autoFocus />
        </Field>
        <div className="form-grid">
          <Field label={t('Тривалість')} help={t('Час участі до отримання винагороди.')}>
            <input type="number" name="amount" min="1" max={Math.floor(Number.MAX_SAFE_INTEGER / durationUnits[unit])}
              step="1" required defaultValue={period?.duration.amount ?? ''} />
          </Field>
          <Field label={t('Одиниця часу')}>
            <select name="unit" value={unit} onChange={event => setUnit(event.target.value)}>
              {Object.entries(units).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
            </select>
          </Field>
        </div>
        <label className="toggle"><input type="checkbox" name="enabled" defaultChecked={period?.enabled ?? false} />{t('Видавати винагороду')}</label>
        <Field label={t('Повідомлення про винагороду')}><textarea name="message" rows={3} maxLength={2000} defaultValue={period?.message ?? ''} /></Field>
        {error && <p className="error" role="alert" tabIndex={-1} ref={alert}>{errorText(error)}</p>}
      </div>
      <div className="dialog-actions">
        <Button onClick={close}>{t('Скасувати')}</Button>
        <Button type="submit" variant="primary" disabled={saving}>{t(period ? 'Зберегти' : 'Додати період')}</Button>
      </div>
    </form>
  </Modal>;
}
