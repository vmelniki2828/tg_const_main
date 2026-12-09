import React, { useState } from 'react';
import { Settings2, Waypoints } from 'lucide-react';
import Dashboard from './Dashboard';
import { LiveForm } from './LiveAccounts';
import { Button, Field, Modal } from './ui';
import { t } from './i18n.js';

export function LiveOverview({ bots, ...props }) {
  const [period, setPeriod] = useState('30');
  return <Dashboard data={{ bots }} period={period} setPeriod={setPeriod} {...props} live />;
}

export function LiveBotForm({ bot, request, close, saved }) {
  return <Modal title={t(bot ? 'Налаштування бота' : 'Створити бота')} close={close}>
    <LiveForm submit={async fields => {
      const token = fields.get('token').trim();
      const name = fields.get('name').trim();
      if (!name) throw new Error('Вкажіть назву бота.');
      const username = fields.get('username').trim().replace(/^@/, '');
      const json = { name, username, ...((token || !bot) && { token }) };
      let result;
      try {
        result = await request(bot ? '/bots/' + encodeURIComponent(bot.id) + '/settings' : '/bots', {
          method: bot ? 'PUT' : 'POST', json, timeout: 90000,
        });
      } catch (error) {
        if (error.saved) saved(bot.id, error.message);
        throw error;
      }
      saved(result.id ?? bot.id, bot ? 'Налаштування збережено' : 'Бота створено');
      close();
    }}>{pending => <>
      <div className="dialog-content stack tight">
        <Field label={t('Назва')}><input name="name" autoFocus maxLength={70} required defaultValue={bot?.name} /></Field>
        <Field label={t('Ім’я в Telegram')}><input name="username" maxLength={49} pattern="@?[a-zA-Z0-9_]{3,48}"
          defaultValue={bot?.handle} /></Field>
        <Field label={t('Токен Telegram')} help={bot ? t('Залиште порожнім, щоб зберегти чинний токен.') : undefined}>
          <input name="token" type="password" autoComplete="off" maxLength={128} required={!bot} />
        </Field>
      </div>
      <div className="dialog-actions"><Button onClick={close}>{t('Скасувати')}</Button>
        <Button type="submit" variant="primary" disabled={pending}>{t(bot ? 'Зберегти зміни' : 'Створити бота')}</Button>
      </div>
    </>}</LiveForm>
  </Modal>;
}

export function LiveBotActions({ bot, request, close, configure, openBot, saved }) {
  const id = encodeURIComponent(bot.id);
  const paused = bot.status !== 'active';
  return <Modal title={bot.name} close={close}>
    <div className="dialog-content stack tight">
      <Button icon={Waypoints} onClick={() => { openBot(bot.id); close(); }}>{t('Відкрити конструктор')}</Button>
      <Button icon={Settings2} onClick={() => { configure(bot); close(); }}>{t('Налаштування бота')}</Button>
      <LiveForm submit={async () => {
        try {
          await request('/bots/' + id + '/' + (paused ? 'activate' : 'deactivate'), { method: 'POST', timeout: 90000 });
        } finally { saved(); }
        close();
      }}>{pending => <Button type="submit" disabled={pending}>{t(paused ? 'Запустити' : 'Призупинити')}</Button>}</LiveForm>
      <LiveForm submit={async fields => {
        if (fields.get('confirm') !== bot.name) throw new Error('Назва бота не збігається.');
        await request('/bots/' + id, { method: 'DELETE', timeout: 120000 });
        saved();
        close();
      }}>{pending => <details>
        <summary className="danger-text">{t('Видалити бота')}</summary>
        <div className="stack tight">
          <Field label={t('Введіть назву бота для підтвердження')}><input name="confirm" required /></Field>
          <Button type="submit" variant="danger" disabled={pending}>{t('Видалити бота')}</Button>
        </div>
      </details>}</LiveForm>
    </div>
  </Modal>;
}
