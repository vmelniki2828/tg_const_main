import React from 'react';
import { Link2, Smile } from 'lucide-react';
import { t } from './i18n.js';
import { buttonAction, buttonUrl, keyboardLabels } from './telegram-keyboard.js';
import { Button } from './ui';

export function ChatButton({ button, click }) {
  const action = buttonAction(button);
  const isLink = ['url', 'login_url', 'web_app'].includes(action);
  const url = isLink ? buttonUrl(button) : '';
  const appearance = { 'data-button-style': button.style || undefined };
  const label = <>
    {button.icon_custom_emoji_id ? <Smile size={15} aria-hidden="true" /> : isLink && <Link2 size={15} aria-hidden="true" />}
    <span>{button.label}</span>
  </>;
  return url
    ? <a className="button secondary" href={url} target="_blank" rel="noreferrer" onClick={click} {...appearance}>{label}</a>
    : <Button disabled={action === 'disabled' || isLink || (action === 'transition' && !button.target)}
      onClick={click} {...appearance}>{label}</Button>;
}

export function ChatKeyboard({ buttons, mode, columns, compact }) {
  if (!buttons.length) return null;
  return <div className={'chat-buttons chat-buttons-' + mode} role="group" aria-label={t(keyboardLabels[mode])}
    data-compact={compact || undefined} style={{ '--chat-columns': Math.min(columns, buttons.length) }}>
    {buttons}
  </div>;
}
