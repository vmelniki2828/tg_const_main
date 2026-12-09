import React, { useId, useLayoutEffect, useRef } from 'react';
import { Bold, Code, Italic, Strikethrough, Underline } from 'lucide-react';
import { t } from './i18n.js';
import { markers, messageParts, toggleMessageFormat } from './message-format.js';
import { IconButton } from './ui';

const tools = [
  ['bold', Bold, 'Жирний'], ['italic', Italic, 'Курсив'], ['underline', Underline, 'Підкреслений'],
  ['strike', Strikethrough, 'Закреслений'], ['code', Code, 'Моноширинний'],
];
const tags = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' };

export function RenderMessage({ text, formatted, onLink }) {
  return messageParts(text, formatted).map((part, index) => {
    if (part.type === 'link') return <a key={index} href={part.url} target="_blank" rel="noreferrer"
      onClick={() => onLink?.(part.text)}>{part.text}</a>;
    const Tag = tags[part.type];
    if (!Tag) return part.text;
    return <Tag key={index}>{part.type === 'code' ? part.text : <RenderMessage text={part.text} formatted onLink={onLink} />}</Tag>;
  });
}

export default function MessageField({ label, value, formatted, onChange, rows = 3, required, action, help }) {
  const id = useId();
  const input = useRef(null);
  const selection = useRef(null);

  useLayoutEffect(() => {
    if (!selection.current) return;
    const { start, end } = selection.current;
    selection.current = null;
    input.current.focus();
    input.current.setSelectionRange(start, end);
  });

  function format(type) {
    const { selectionStart, selectionEnd } = input.current;
    const next = toggleMessageFormat(value ?? '', selectionStart, selectionEnd, markers[type]);
    selection.current = next;
    onChange(next.value, true);
  }

  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="message-format-actions" role="group" aria-label={t('Форматування тексту') + ' · ' + label}>
      {tools.map(([type, icon, name]) => <IconButton key={type} icon={icon} label={t(name)} onClick={() => format(type)} />)}
      {action}
    </div>
    <textarea id={id} ref={input} rows={rows} required={required} value={value ?? ''} aria-describedby={help ? id + '-help' : undefined}
      onChange={event => onChange(event.target.value, formatted)} />
    {help && <small id={id + '-help'}>{help}</small>}
    {formatted && value && <details className="message-format-preview">
      <summary>{t('Перегляд форматування')}</summary>
      <div><RenderMessage text={value} formatted /></div>
    </details>}
  </div>;
}
