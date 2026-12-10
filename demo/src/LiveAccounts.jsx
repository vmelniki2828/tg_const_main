import React, { useCallback, useId, useState } from 'react';
import { KeyRound, LogOut, Plus } from 'lucide-react';
import LanguageSelect from './LanguageSelect';
import { Button, Brand, DataTable, Field, Modal, PageHeader, PanelHeader, Status } from './ui';
import { t } from './i18n.js';
import { studioApi } from './studio-api.js';
import { useLiveResource } from './live-resource.js';

const roleLabel = role => t(role === 'superadmin' ? 'Суперадмін' : 'Адміністратор');

export function LiveForm({ submit, children, ...props }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return <form {...props} aria-busy={pending} onSubmit={async event => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try { await submit(new FormData(event.currentTarget, event.nativeEvent.submitter)); }
    catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }}>
    {children(pending)}
    {error && <p className="form-message error" role="alert">{t(error)}</p>}
  </form>;
}

function PasswordForm({ done }) {
  return <LiveForm submit={async fields => {
    if (fields.get('newPassword') !== fields.get('confirm')) throw new Error('Паролі не збігаються.');
    await studioApi.changePassword({
      currentPassword: fields.get('currentPassword'), newPassword: fields.get('newPassword'),
    });
    done?.();
  }}>{pending => <div className="stack tight">
    <Field label={t('Поточний пароль')}><input name="currentPassword" autoComplete="current-password" type="password" required /></Field>
    <Field label={t('Новий пароль')}><input name="newPassword" autoComplete="new-password" type="password" minLength={12} maxLength={128} required /></Field>
    <Field label={t('Повторіть пароль')}><input name="confirm" autoComplete="new-password" type="password" minLength={12} maxLength={128} required /></Field>
    <Button type="submit" variant="primary" disabled={pending}>{t('Змінити пароль')}</Button>
  </div>}</LiveForm>;
}

export function LiveAuthentication({ actor }) {
  return <div className="login-page"><section className="panel login-panel">
    <div className="login-heading"><Brand compact /><LanguageSelect /></div>
    <h1>{t(actor ? 'Змініть тимчасовий пароль' : 'Увійдіть до адмінки')}</h1>
    {actor ? <><PasswordForm /><LiveForm submit={studioApi.logout}>
      {pending => <Button icon={LogOut} type="submit" disabled={pending}>{t('Вийти')}</Button>}
    </LiveForm></> : <LiveForm submit={fields => studioApi.login({
      login: fields.get('login'), password: fields.get('password'),
    })}>{pending => <div className="stack tight">
      <Field label={t('Логін')}><input name="login" autoComplete="username" autoFocus required /></Field>
      <Field label={t('Пароль')}><input name="password" type="password" autoComplete="current-password" required /></Field>
      <Button type="submit" variant="primary" disabled={pending}>{t('Увійти')}</Button>
    </div>}</LiveForm>}
  </section></div>;
}

export function ResourceState({ resource, label = 'Завантаження…' }) {
  return resource.error ? <div className="panel panel-inset"><p role="alert">{t(resource.error.message)}</p>
    <Button onClick={resource.reload}>{t('Спробувати знову')}</Button></div>
    : <p role="status">{t(label)}</p>;
}

const approverPath = '/integrations/approver';

function ApproverSettings() {
  const heading = useId();
  const [notice, setNotice] = useState('');
  const load = useCallback(signal => studioApi.request(approverPath, { signal }), []);
  const resource = useLiveResource(load);
  const settings = resource.data;
  return <section className="panel">
    <PanelHeader title="ApproverBot" titleId={heading} />
    <div className="panel-inset">
      <div role="status">{notice && t(notice)}</div>
      {!settings ? <ResourceState resource={resource} /> : <LiveForm className="stack tight" method="post"
        action={'/api' + approverPath} aria-labelledby={heading} submit={async fields => {
          setNotice('');
          const removing = fields.get('intent') === 'remove';
          await studioApi.request(approverPath, removing ? { method: 'DELETE' } : { method: 'POST',
            json: { key: fields.get('key'), channelIds: fields.get('channelIds') } });
          resource.reload();
          setNotice(removing ? 'Ключ ApproverBot видалено' : 'Ключ ApproverBot збережено');
        }}>{pending => <>
          <p className="form-message">{t(settings.hasKey
            ? 'Ключ збережено · Каналів: {count}' : 'Інтеграцію вимкнено', { count: settings.channelCount })}</p>
          <Field label={t('Bearer-ключ ApproverBot')} help={t('Вставте ключ із префіксом Bearer або без нього.')}>
            <input type="password" name="key" maxLength={4103} autoComplete="off" autoCorrect="off"
              autoCapitalize="none" spellCheck={false} required disabled={pending} />
          </Field>
          <Field label={t('ID каналів (необов’язково)')} help={t('Вкажіть по одному ID на рядок або залиште поле порожнім для автоматичного вибору.')}>
            <textarea name="channelIds" rows={2} maxLength={4000} spellCheck={false} disabled={pending} defaultValue={settings.channelIds} />
          </Field>
          <div className="row-actions">
            <Button type="submit" variant="primary" disabled={pending}>{t(settings.hasKey ? 'Замінити ключ' : 'Зберегти ключ')}</Button>
            {settings.hasKey && <Button type="submit" name="intent" value="remove" formNoValidate disabled={pending}>
              {t('Видалити ключ')}
            </Button>}
          </div>
        </>}</LiveForm>}
    </div>
  </section>;
}

export function LiveSettings({ actor, notify }) {
  const [password, setPassword] = useState(false);
  return <>
    <PageHeader title={t('Налаштування')} />
    <section className="panel settings-panel">
      <PanelHeader title={actor.name} detail={actor.login} />
      <div className="settings-line"><div><strong>{t('Мова інтерфейсу')}</strong></div><LanguageSelect /></div>
      <div className="settings-line"><div><strong>{roleLabel(actor.role)}</strong></div>
        <Button icon={KeyRound} onClick={() => setPassword(true)}>{t('Змінити пароль')}</Button></div>
      <div className="panel-inset"><LiveForm submit={studioApi.logout}>
        {pending => <Button icon={LogOut} type="submit" disabled={pending}>{t('Вийти')}</Button>}
      </LiveForm></div>
    </section>
    {actor.role === 'superadmin' && <ApproverSettings />}
    {password && <Modal title={t('Змінити пароль')} close={() => setPassword(false)}>
      <div className="dialog-content"><PasswordForm done={() => { setPassword(false); notify('Пароль змінено'); }} /></div>
    </Modal>}
  </>;
}

export function LiveTeam({ actor, request, notify }) {
  const load = useCallback(signal => request('/admin-users', { signal }), [request]);
  const resource = useLiveResource(load);
  const [action, setAction] = useState(null);
  const current = action?.account;
  const title = action?.type === 'create' ? 'Додати адміністратора'
    : action?.type === 'reset' ? 'Скинути пароль' : 'Налаштування доступу';

  async function save(fields) {
    const url = '/admin-users' + (current ? '/' + encodeURIComponent(current.id) : '');
    const role = fields.get('role');
    if (action.type === 'create') await request(url, { method: 'POST', json: {
      name: fields.get('name'), login: fields.get('login'), role, password: fields.get('password'),
    } });
    if (action.type === 'reset') await request(url + '/reset-password', { method: 'POST', json: { password: fields.get('password') } });
    if (action.type === 'edit') {
      const isActive = fields.get('state') === 'active';
      const json = {};
      if (current.role !== role) json.role = role;
      if (current.isActive !== isActive) json.isActive = isActive;
      if (Object.keys(json).length) await request(url, { method: 'PATCH', json });
    }
    setAction(null);
    resource.reload();
    notify('Доступ збережено');
  }

  return <>
    <PageHeader title={t('Команда й доступ')} description={t('Адміністратори робочого простору та їхні ролі.')}>
      <Button icon={Plus} variant="primary" onClick={() => setAction({ type: 'create' })}>{t('Додати адміністратора')}</Button>
    </PageHeader>
    {!resource.data ? <ResourceState resource={resource} /> : <section className="panel">
      <DataTable label={t('Адміністратори')} headings={['Учасник', 'Роль', 'Доступ', 'Дії']} empty={!resource.data.users.length}>
        {resource.data.users.map(account => <tr key={account.id}><th scope="row">{account.name}<small className="table-sub">{account.login}</small></th>
          <td>{roleLabel(account.role)}</td><td><Status value={account.isActive ? 'active' : 'paused'}
            label={t(!account.isActive ? 'Призупинено' : account.mustChangePassword ? 'Зміна пароля' : 'Активний')} /></td>
          <td>{account.id !== actor.id && <div className="row-actions">
            <Button onClick={() => setAction({ type: 'edit', account })}>{t('Редагувати')}</Button>
            <Button onClick={() => setAction({ type: 'reset', account })}>{t('Скинути пароль')}</Button>
          </div>}</td></tr>)}
      </DataTable>
    </section>}
    {action && <Modal title={t(title)} detail={current?.name} close={() => setAction(null)}>
      <LiveForm submit={save}>{pending => <>
        <div className="dialog-content stack tight">
          {action.type === 'create' && <>
            <Field label={t('Ім’я')}><input name="name" required autoFocus /></Field>
            <Field label={t('Логін')}><input name="login" autoComplete="off" required /></Field>
          </>}
          {action.type !== 'reset' && <Field label={t('Роль')}><select name="role" defaultValue={current?.role ?? 'admin'}>
            <option value="admin">{roleLabel('admin')}</option><option value="superadmin">{roleLabel('superadmin')}</option>
          </select></Field>}
          {action.type === 'edit' ? <Field label={t('Доступ')}><select name="state" defaultValue={current.isActive ? 'active' : 'paused'}>
            <option value="active">{t('Активний')}</option><option value="paused">{t('Призупинено')}</option>
          </select></Field> : <Field label={t('Тимчасовий пароль')}><input name="password" type="password"
            autoComplete="new-password" minLength={12} maxLength={128} required /></Field>}
        </div>
        <div className="dialog-actions">
          <Button onClick={() => setAction(null)}>{t('Скасувати')}</Button>
          <Button variant="primary" type="submit" disabled={pending}>{t('Зберегти')}</Button>
        </div>
      </>}</LiveForm>
    </Modal>}
  </>;
}
