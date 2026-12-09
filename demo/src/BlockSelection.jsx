import React from 'react';
import { Archive, Trash2 } from 'lucide-react';
import { canArchiveBlock } from './campaign-archive.js';
import { number } from './data';
import { t } from './i18n.js';
import { Button } from './ui';

export function BlockCheckbox({ block, selection, id }) {
  return <input className="block-checkbox" id={id} type="checkbox" disabled={!canArchiveBlock(block)}
    aria-label={t('Виділити блок «{title}»', { title: block.title || t('Блок без назви') })}
    checked={selection.ids.has(block.id)} onChange={event => selection.toggle([block.id], event.target.checked)} />;
}

export function BlockSelectionBar({ selection, blocks }) {
  const visibleIds = blocks.filter(canArchiveBlock).map(block => block.id);
  const visibleSelected = visibleIds.filter(id => selection.ids.has(id)).length;
  const all = visibleIds.length > 0 && visibleSelected === visibleIds.length;
  const count = selection.ids.size;
  const hidden = count - visibleSelected;

  return <div className="block-selection-bar" role="group" aria-label={t('Масове виділення')}>
    <label className="checkbox">
      <input className="block-checkbox" type="checkbox" checked={all} disabled={!visibleIds.length}
        ref={input => { if (input) input.indeterminate = visibleSelected > 0 && !all; }}
        onChange={event => selection.toggle(visibleIds, event.target.checked)} />
      {t('Виділити всі показані')}
    </label>
    <span role="status">
      {t('Вибрано блоків: {count}', { count: number(count) })}
      {hidden > 0 && <small> · {t('Поза поточним виглядом: {count}', { count: number(hidden) })}</small>}
    </span>
    <div className="block-selection-actions">
      <Button disabled={!count} onClick={selection.clear}>{t('Скинути виділення')}</Button>
      <Button icon={Archive} disabled={!count} onClick={selection.archive}>{t('Архівувати')}</Button>
      <Button variant="danger" icon={Trash2} disabled={!count} onClick={selection.remove}>{t('Видалити')}</Button>
    </div>
  </div>;
}
