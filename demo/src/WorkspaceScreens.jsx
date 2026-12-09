import React, { useState } from 'react';
import { Brand, Button, Confirm } from './ui';

export function WorkspaceScreen({ snapshot, retry }) {
  const loading = snapshot.phase !== 'load-error';
  const title = snapshot.phase === 'resetting' ? 'Відновлюємо робочу копію'
    : loading ? 'Завантажуємо робочу копію' : 'Не вдалося відкрити робочу копію';
  return <div className="login-page"><section className="panel login-panel" aria-busy={loading}>
    <Brand compact /><h1>{title}</h1>
    {loading ? <progress aria-label={title} /> : <>
      <p role="alert">{typeof snapshot.requestError === 'string' ? snapshot.requestError : 'Перевірте, чи запущено локальний сервер робочої копії.'}</p>
      <Button variant="primary" onClick={retry}>Спробувати знову</Button>
    </>}
  </section></div>;
}

export function WorkspaceStatus({ snapshot, store }) {
  const [reload, setReload] = useState(false);
  if (snapshot.save === 'saved' && !snapshot.requestError) return null;

  const retry = snapshot.save === 'save-error';
  const conflict = snapshot.save === 'conflict';
  const liveMessage = conflict ? 'Копія вже змінена в іншій вкладці. Ваші зміни ще не збережені.'
    : retry ? 'Зміни лишилися в цій вкладці. Повторіть збереження.'
      : snapshot.save === 'storage-error' ? 'Локальне сховище заповнене. Зміни лишилися в цій вкладці.'
        : snapshot.requestError ? 'Не вдалося оновити робочу копію.' : 'Зберігаємо зміни…';
  const error = snapshot.save !== 'saving' || snapshot.requestError;
  return <>
    <div className={'workspace-status' + (error ? ' workspace-status-error' : '')}>
      <span role={error ? 'alert' : 'status'}>{liveMessage}</span>
      {retry && <Button onClick={store.retry}>Зберегти повторно</Button>}
      {conflict && <Button onClick={() => setReload(true)}>Завантажити актуальну копію</Button>}
    </div>
    {reload && <Confirm title="Завантажити актуальну копію?"
      text="Незбережені зміни в цій вкладці буде втрачено."
      confirmLabel="Завантажити копію" onConfirm={() => store.load()} close={() => setReload(false)} />}
  </>;
}

export function WorkspaceSample() {
  return <p className="workspace-sample">
    Робочі екрани використовують вибірку з копії. Повна історія доступна в <a href="#archive">архіві даних</a>.
  </p>;
}
