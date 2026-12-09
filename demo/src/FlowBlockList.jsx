import React, { useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { blockTypes } from './data';
import { Empty } from './ui';

export default function FlowBlockList({ blocks, selected, select }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase('uk');
  const results = term ? blocks.filter(block => [
    block.title, block.text, blockTypes[block.type],
    ...block.questions.map(question => question.text), ...block.buttons.map(button => button.label),
  ].some(text => text?.toLocaleLowerCase('uk').includes(term))) : blocks;
  return <div className="flow-block-list">
    <label className="search-field"><Search size={17} />
      <input type="search" aria-label="Знайти блок за назвою чи текстом" placeholder="Назва блоку або текст"
        value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <p className="muted" role="status">Блоків у списку — {results.length} з {blocks.length}</p>
    {results.length ? <ul aria-label="Блоки сценарію">
      {results.map(block => <li key={block.id}>
        <button type="button" aria-pressed={block.id === selected} onClick={() => select(block.id)}>
          <span><strong>{block.title || 'Блок без назви'}</strong><small>{blockTypes[block.type]} · {block.text || block.questions[0]?.text || 'Порожнє повідомлення'}</small></span>
          <ChevronRight size={17} />
        </button>
      </li>)}
    </ul> : <Empty title="Блоків не знайдено" />}
  </div>;
}
