import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { date, exportWorkbook, number, telegramHandle } from './data';
import { t } from './i18n.js';
import { studioApi } from './studio-api';
import { Button, DataTable, PageHeader, Status } from './ui';

export default function StudioResults({ botId, blockId, embedded = false }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setResult(null);
    studioApi.results(botId, blockId, page, controller.signal).then(setResult, failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [botId, blockId, page, attempt]);

  async function exportPage() {
    setExportError('');
    try {
      await exportWorkbook('brandbot-results', [
        { name: t('Спроби'), labels: [t('Учасник'), 'Telegram', t('Результат'), t('Бал'), t('Дата')],
          rows: result.rows.map(row => [row.name, row.handle, t(row.success ? 'Успішно' : 'Помилка'), row.score, row.when]) },
      ]);
    } catch { setExportError(t('Не вдалося створити звіт')); }
  }

  const back = '#builder/' + botId + '?' + new URLSearchParams({ block: blockId });
  return <>
    <PageHeader title={embedded ? t('Спроби') : result?.title || t('Результати та ваучери')}>
      {!embedded && <a className="button secondary" href={back}><ArrowLeft size={17} aria-hidden="true" />{t('Відкрити конструктор')}</a>}
      <Button icon={Download} disabled={!result?.rows.length} onClick={exportPage}>{t('Експорт сторінки')}</Button>
    </PageHeader>
    {exportError && <p role="alert">{exportError}</p>}
    {error ? <div role="alert"><p>{error}</p><Button onClick={() => setAttempt(value => value + 1)}>{t('Спробувати знову')}</Button></div>
      : !result ? <p role="status">{t('Завантажуємо результати…')}</p> : <section className="panel">
        <div className="summary-strip">
          <div><small>{t('Спроби')}</small><strong>{number(result.attempts)}</strong></div>
          <div><small>{t('Успішно')}</small><strong>{number(result.successes)}</strong></div>
          <div><small>{t('Залишок ваучерів')}</small><strong>{number(result.available)}</strong></div>
          <div><small>{t('Видано ваучерів')}</small><strong>{number(result.used)}</strong></div>
        </div>
        <DataTable label={t('Спроби')} headings={[t('Учасник'), t('Результат'), t('Бал'), t('Дата'), t('Відповіді')]} empty={!result.rows.length}>
          {result.rows.map(row => <tr key={row.id}>
            <th scope="row">{row.name}{row.handle && <small className="table-sub">{telegramHandle(row.handle)}</small>}</th>
            <td><Status value={row.success ? 'active' : 'paused'} label={t(row.success ? 'Успішно' : 'Помилка')} /></td>
            <td>{row.score}%</td><td>{date(row.when)}</td>
            <td>{row.answers.length > 0 && <details><summary>{t('Відповіді')}</summary><ol>
              {row.answers.map((answer, index) => <li key={index}>{answer.answer} · {t(answer.correct ? 'Так' : 'Ні')}</li>)}
            </ol></details>}</td>
          </tr>)}
        </DataTable>
        {result.attempts > result.pageSize && <div className="panel-inset row-actions">
          <Button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>{t('Попередня')}</Button>
          <Button disabled={page * result.pageSize >= result.attempts} onClick={() => setPage(value => value + 1)}>{t('Наступна')}</Button>
        </div>}
      </section>}
  </>;
}
