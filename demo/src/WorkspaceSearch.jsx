import React, { useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { t } from './i18n.js';
import { BotMark, Empty, Modal } from './ui';

export default function WorkspaceSearch({ bots, pages, close, go, openBot }) {
  const [term, setTerm] = useState('');
  const q = term.trim().toLowerCase();
  const botResults = bots.filter(bot => (bot.name + ' ' + bot.handle).toLowerCase().includes(q));
  const pageResults = pages.filter(item => t(item[1]).toLocaleLowerCase().includes(q));
  return <Modal title={t("Пошук у Brandbot")} close={close}>
    <div className="dialog-content search-dialog">
      <label className="search-field"><Search size={19} /><input type="search" autoFocus aria-label={t("Шукати бота або розділ")} placeholder={t("Ім’я бота або розділ")} value={term} onChange={e => setTerm(e.target.value)} /></label>
      <div className="choice-list">
        {botResults.map(bot => <button key={bot.id} type="button" onClick={() => { openBot(bot.id); close(); }}><BotMark bot={bot} /><strong>{bot.name}</strong><ArrowRight size={17} /></button>)}
        {pageResults.map(([id, name, Icon]) => <button type="button" key={id} onClick={() => { go(id); close(); }}><Icon size={18} /><strong>{t(name)}</strong><ArrowRight size={17} /></button>)}
      </div>
      {!botResults.length && !pageResults.length && <Empty />}
    </div>
  </Modal>;
}
