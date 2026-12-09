import { t } from './i18n.js';
import LanguageSelect from './LanguageSelect';
import React, { useState } from 'react';
import { Brand, Button, Confirm } from './ui';

export function WorkspaceScreen({ snapshot, retry }) {
  const loading = snapshot.phase !== 'load-error';
  const title = snapshot.phase === 'resetting' ? t("Відновлюємо робочу копію")
    : loading ? t("Завантажуємо робочу копію") : t("Не вдалося відкрити робочу копію");
  return <div className="login-page"><section className="panel login-panel" aria-busy={loading}>
    <div className="login-heading"><Brand compact /><LanguageSelect /></div><h1>{title}</h1>
    {loading ? <progress aria-label={title} /> : <>
      <p role="alert">{typeof snapshot.requestError === 'string' ? t(snapshot.requestError) : t("Перевірте, чи запущено локальний сервер робочої копії.")}</p>
      <Button variant="primary" onClick={retry}>{t("Спробувати знову")}</Button>
    </>}
  </section></div>;
}

export function WorkspaceStatus({ snapshot, store }) {
  const [reload, setReload] = useState(false);
  if (snapshot.save === 'saved' && !snapshot.requestError) return null;

  const retry = snapshot.save === 'save-error';
  const conflict = snapshot.save === 'conflict';
  const liveMessage = conflict ? t("Копія вже змінена в іншій вкладці. Ваші зміни ще не збережені.")
    : retry ? t("Зміни лишилися в цій вкладці. Повторіть збереження.")
      : snapshot.save === 'storage-error' ? t("Локальне сховище заповнене. Зміни лишилися в цій вкладці.")
        : snapshot.requestError ? t("Не вдалося оновити робочу копію.") : t("Зберігаємо зміни…");
  const error = snapshot.save !== 'saving' || snapshot.requestError;
  return <>
    <div className={'workspace-status' + (error ? ' workspace-status-error' : '')}>
      <span role={error ? 'alert' : 'status'}>{liveMessage}</span>
      {retry && <Button onClick={store.retry}>{t("Зберегти повторно")}</Button>}
      {conflict && <Button onClick={() => setReload(true)}>{t("Завантажити актуальну копію")}</Button>}
    </div>
    {reload && <Confirm title={t("Завантажити актуальну копію?")}
      text={t("Незбережені зміни в цій вкладці буде втрачено.")}
      confirmLabel={t("Завантажити копію")} onConfirm={() => store.load()} close={() => setReload(false)} />}
  </>;
}

export function WorkspaceSample() {
  return <p className="workspace-sample">
    {t("Робочі екрани використовують вибірку з копії. Повна історія доступна в")} <a href="#archive">{t("архіві даних")}</a>.
  </p>;
}
