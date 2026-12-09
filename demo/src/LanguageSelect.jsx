import React, { useId } from 'react';
import { Languages } from 'lucide-react';
import { getLanguage, languages, setLanguage, t } from './i18n.js';

export default function LanguageSelect() {
  const id = useId();
  return <div className="language-control">
    <label htmlFor={id}><Languages size={17} aria-hidden="true" /><span className="sr-only">{t('Мова інтерфейсу')}</span></label>
    <select id={id} value={getLanguage()} onChange={event => setLanguage(event.target.value)}>
      {Object.entries(languages).map(([code, { name }]) => <option key={code} value={code} lang={code}>{name}</option>)}
    </select>
  </div>;
}
