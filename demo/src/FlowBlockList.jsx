import { locale, t } from './i18n.js';
import React, { useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { blockTypes } from './data';
import { blockSummaryText } from './flow-content';
import { messagePlainText } from './message-format.js';
import { Empty } from './ui';
import { BlockCheckbox, BlockSelectionBar } from './BlockSelection';

export default function FlowBlockList({ blocks, selected, select, selection }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase(locale());
  const results = term ? blocks.filter(block => [
    block.title, messagePlainText(block.text, block.textFormatted), t(blockTypes[block.type]),
    ...block.questions.map(question => messagePlainText(question.text, question.formatted)), ...block.buttons.map(button => button.label),
  ].some(text => text?.toLocaleLowerCase(locale()).includes(term))) : blocks;
  return <div className="flow-block-list">
    <label className="search-field"><Search size={17} />
      <input type="search" aria-label={t("Знайти блок за назвою чи текстом")} placeholder={t("Назва блоку або текст")}
        value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <p className="muted" role="status">{t("Блоків у списку — {shown} з {total}", { shown: results.length, total: blocks.length })}</p>
    {selection && <BlockSelectionBar selection={selection} blocks={results} />}
    {results.length ? <ul aria-label={t("Блоки сценарію")}>
      {results.map(block => {
        const summary = <span><strong>{block.title || t("Блок без назви")}</strong>
          <small>{t(blockTypes[block.type])} · {blockSummaryText(block) || t("Порожнє повідомлення")}</small></span>;
        return <li key={block.id}>{selection
          ? <label className="flow-list-selection"><BlockCheckbox block={block} selection={selection} />{summary}</label>
          : <button type="button" aria-pressed={block.id === selected} onClick={() => select(block.id)}>
            {summary}<ChevronRight size={17} />
          </button>}
        </li>;
      })}
    </ul> : <Empty title={t("Блоків не знайдено")} />}
  </div>;
}
