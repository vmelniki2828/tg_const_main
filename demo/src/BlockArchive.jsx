import React, { useState } from 'react';
import { ArchiveRestore } from 'lucide-react';
import { blockTypes, date } from './data';
import { blockSummaryText } from './flow-content';
import { t } from './i18n.js';
import { matchesSearch } from './list-search.js';
import { Button, Empty, Modal, SearchField } from './ui';

export default function BlockArchive({ bot, close, restore, resultsHref }) {
  const [query, setQuery] = useState('');
  const archived = Object.values(bot.archivedCampaigns ?? {}).sort((a, b) => b.when.localeCompare(a.when));
  const visible = archived.filter(({ block }) => matchesSearch(query, block.title, t(blockTypes[block.type]), blockSummaryText(block)));

  return <Modal title={t('Архів блоків')} detail={bot.name} close={close}>
    <div className="dialog-content stack tight">
      {archived.length > 0 && <SearchField label={t('Пошук в архіві блоків')} placeholder={t('Назва блоку або текст')}
        value={query} onChange={setQuery} />}
      {visible.length === 0 ? <Empty title={t(archived.length ? 'Нічого не знайдено' : 'Архів порожній')} /> :
        <ul className="block-archive-list">{visible.map(({ block, when }) => {
          const title = block.title || t('Блок без назви');
          return <li className="version-row" key={block.id}>
            <div><strong>{title}</strong><small>{t(blockTypes[block.type])} · {date(when)}</small></div>
            {resultsHref && ['quiz', 'trivia'].includes(block.type) &&
              <a className="button secondary" href={resultsHref(block)} onClick={event => event.currentTarget.closest('dialog').close()}>
                {t('Результати та ваучери')}
              </a>}
            <Button icon={ArchiveRestore} aria-label={t('Відновити блок «{title}»', { title })}
              onClick={event => { if (restore(block)) event.currentTarget.closest('dialog').close(); }}>
              {t('Відновити')}
            </Button>
          </li>;
        })}</ul>}
    </div>
  </Modal>;
}
