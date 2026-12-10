import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { uid } from './data.js';
import { loyaltyTarget } from './domain.js';
import { archivedCampaign } from './campaign-archive.js';
import { t } from './i18n.js';
import { availableActions, buttonAction, buttonActions, buttonPlacement, buttonStyles, chatTypes, keyboardColumns, keyboardLabels } from './telegram-keyboard.js';
import { Button, Field, IconButton } from './ui';
import { productionStudio } from './workspace-mode';
import ReferralFields from './ReferralFields';

const replyOptions = {
  is_persistent: 'Завжди показувати клавіатуру',
  resize_keyboard: 'Компактна висота',
  one_time_keyboard: 'Згортати після натискання',
  selective: 'Показувати лише адресатам',
  force_reply: 'Запропонувати відповідь на повідомлення',
};

function Toggle({ label, checked, onChange }) {
  const id = useId();
  return <label className="checkbox" htmlFor={id}><input id={id} type="checkbox" checked={Boolean(checked)}
    onChange={event => onChange(event.target.checked)} /> {t(label)}</label>;
}

export function ScenarioTargetOptions({ blocks, bot, source, value }) {
  const archived = archivedCampaign(bot, value);
  return <>
    <option value={loyaltyTarget}>{t('Винагороди за лояльність')}</option>
    {archived && <option value={value}>{archived.block.title} · {t('Архівовано')}</option>}
    {blocks.filter(block => block.id !== source).map(block => <option key={block.id} value={block.id}>{block.title}</option>)}
  </>;
}

function ButtonFields({ block, button, index, blocks, bot, update, remove, move, open, toggle, labelInput }) {
  const action = buttonAction(button);
  const placement = buttonPlacement(button, block);
  const supportedActions = availableActions(placement);
  const actions = Object.keys(buttonActions).filter(value => value === 'url' || supportedActions.includes(value));
  const urlAction = ['url', 'web_app', 'login_url'].includes(action);

  function changeAction(value) {
    const patch = {
      action: value,
      target: value === 'url' ? 'url' : '',
      url: urlAction && ['url', 'web_app', 'login_url'].includes(value) ? button.url : '',
      ...(value !== 'url' && { referral: null }),
    };
    if (value === 'url') patch.placement = 'inline';
    update(patch);
  }

  function changePlacement(value) {
    const patch = { placement: value };
    if (!availableActions(value).includes(action)) Object.assign(patch, { action: 'transition', target: '', url: '', referral: null });
    update(patch);
  }

  return <details className="keyboard-button-editor" open={open}>
    <summary onClick={event => { event.preventDefault(); toggle(); }}>
      <span className="keyboard-style-swatch" data-button-style={button.style || undefined} aria-hidden="true" />
      <span>{button.label || t('Кнопка без назви')}<small>{placement === 'inline' ? 'Inline' : 'Reply'} · {t(buttonActions[action])}</small></span>
    </summary>
    <fieldset className="question keyboard-button-fields">
      <legend>{t('Кнопка')} {index + 1}</legend>
      <div className="inline-input">
        <input ref={labelInput} aria-label={t('Текст кнопки ') + (index + 1)} value={button.label}
          onChange={event => update({ label: event.target.value })} />
        <IconButton icon={ArrowUp} label={t('Перемістити кнопку вгору')} disabled={index === 0} onClick={() => move(-1)} />
        <IconButton icon={ArrowDown} label={t('Перемістити кнопку вниз')} disabled={index === block.buttons.length - 1} onClick={() => move(1)} />
        <IconButton icon={Trash2} label={t('Видалити кнопку')} onClick={remove} />
      </div>
      <Field label={t('Розташування кнопки')}>
        <select value={placement} onChange={event => changePlacement(event.target.value)}>
          {Object.entries(keyboardLabels).map(([value, label]) =>
            <option key={value} value={value} disabled={action === 'url' && value === 'reply'}>{t(label)}</option>)}
        </select>
      </Field>
      <Field label={t('Тип кнопки')}
        help={placement === 'reply' || action === 'url' ? t('Посилання на сайт відкривається з Inline-кнопки.') : undefined}>
        <select value={action} onChange={event => changeAction(event.target.value)}>
          {actions.map(value => <option key={value} value={value}>{t(buttonActions[value])}</option>)}
        </select>
      </Field>
      {action === 'transition' && <Field label={t('Дія')}>
        <select value={button.target} onChange={event => update({ target: event.target.value })}>
          <option value="">{t('Оберіть перехід')}</option>
          <ScenarioTargetOptions blocks={blocks} bot={bot} source={block.id} value={button.target} />
        </select>
      </Field>}
      {action === 'url' && productionStudio && <ReferralFields button={button} update={update} open={open} />}
      {urlAction && !(action === 'url' && productionStudio) && <Field label={t('Посилання')} help={t(action === 'url' ? 'Підтримуються URL з http://, https:// і tg://.' : 'Потрібне посилання HTTPS.')}>
        <input type="url" placeholder="https://example.com" value={button.url || ''} onChange={event => update({ url: event.target.value })} />
      </Field>}
      {action === 'copy_text' && <Field label={t('Текст для копіювання')}>
        <input maxLength={256} value={button.value || ''} onChange={event => update({ value: event.target.value })} />
      </Field>}
      {action.startsWith('switch_inline_query') && <Field label={t('Початковий Inline-запит')}>
        <input value={button.query || ''} onChange={event => update({ query: event.target.value })} />
      </Field>}
      {action === 'switch_inline_query_chosen_chat' && <fieldset className="question">
        <legend>{t('Дозволені типи чатів')}</legend>
        {Object.entries(chatTypes).map(([key, label]) => <Toggle key={key} label={label} checked={button.chatTypes?.[key]}
          onChange={checked => update({ chatTypes: { ...button.chatTypes, [key]: checked } })} />)}
      </fieldset>}
      {action === 'login_url' && <>
        <Field label={t('Текст після пересилання')}>
          <input value={button.forwardText || ''} onChange={event => update({ forwardText: event.target.value })} />
        </Field>
        <Field label={t('Ім’я бота для авторизації')}>
          <input value={button.loginBot || ''} onChange={event => update({ loginBot: event.target.value })} />
        </Field>
        <Toggle label="Запитати дозвіл надсилати повідомлення" checked={button.requestWriteAccess}
          onChange={requestWriteAccess => update({ requestWriteAccess })} />
      </>}
      <div className="keyboard-style-field">
        <span className="keyboard-style-swatch" data-button-style={button.style || undefined} aria-hidden="true" />
        <Field label={t('Колір кнопки')}>
          <select value={button.style || ''} onChange={event => update({ style: event.target.value })}>
            {Object.entries(buttonStyles).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </Field>
      </div>
      <details className="keyboard-options">
        <summary>{t('Іконка Telegram')}</summary>
        <Field label={t('ID кастомного емодзі')} help={t('Доступність кастомного емодзі залежить від прав бота в Telegram.')}>
          <input inputMode="numeric" pattern="[0-9]*" value={button.icon_custom_emoji_id || ''}
            onChange={event => update({ icon_custom_emoji_id: event.target.value })} />
        </Field>
      </details>
    </fieldset>
  </details>;
}

export default function KeyboardFields({ block, blocks, bot, update }) {
  const reply = block.replyKeyboard || {};
  const [expanded, setExpanded] = useState('');
  const labelInput = useRef(null);
  const added = useRef(false);

  useLayoutEffect(() => {
    if (!added.current) return;
    added.current = false;
    labelInput.current?.focus();
    labelInput.current?.select();
  }, [expanded]);

  function add(placement) {
    const id = uid();
    added.current = true;
    update({ buttons: [...block.buttons, { id, label: t('Нова кнопка'), target: '', url: '', placement }] });
    setExpanded(id);
  }

  function move(index, offset) {
    const reordered = [...block.buttons];
    [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
    update({ buttons: reordered });
  }

  return <>
    <div className="keyboard-editor-actions">
      <Button icon={Plus} onClick={() => add('inline')}>{t('Додати Inline')}</Button>
      <Button icon={Plus} onClick={() => add('reply')}>{t('Додати Reply')}</Button>
    </div>
    {block.buttons.map((button, index) => <ButtonFields key={button.id} block={block} button={button} index={index} blocks={blocks} bot={bot}
      open={expanded === button.id} labelInput={expanded === button.id ? labelInput : null}
      toggle={() => setExpanded(expanded === button.id ? '' : button.id)}
      update={patch => update({ buttons: block.buttons.map(value => value === button ? { ...value, ...patch } : value) })}
      remove={() => update({ buttons: block.buttons.filter(value => value !== button) })}
      move={offset => move(index, offset)} />)}
    <details className="keyboard-options">
      <summary>{t('Розкладка і параметри клавіатур')}</summary>
      {[['inline', 'inlineColumns', 'Inline-кнопок у рядку'], ['reply', 'replyColumns', 'Reply-кнопок у рядку']].map(([mode, field, label]) =>
        <Field key={mode} label={t(label)}>
          <select value={keyboardColumns(block, mode)} onChange={event => update({ [field]: Number(event.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map(columns => <option key={columns} value={columns}>{columns}</option>)}
          </select>
        </Field>)}
      <Field label={t('Відповіді квізу та службові кнопки')}>
        <select value={block.systemKeyboardMode ?? block.keyboardMode ?? 'reply'}
          onChange={event => update({ systemKeyboardMode: event.target.value })}>
          {Object.entries(keyboardLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
        </select>
      </Field>
      <fieldset className="question">
        <legend>{t('Клавіатура біля поля вводу')}</legend>
        <Field label={t('Підказка в полі вводу')}>
          <input maxLength={64} value={reply.input_field_placeholder || ''}
            onChange={event => update({ replyKeyboard: { ...reply, input_field_placeholder: event.target.value } })} />
        </Field>
        {Object.entries(replyOptions).map(([key, label]) => <Toggle key={key} label={label}
          checked={reply[key] ?? (key === 'resize_keyboard')}
          onChange={checked => update({ replyKeyboard: { ...reply, [key]: checked } })} />)}
      </fieldset>
    </details>
  </>;
}
