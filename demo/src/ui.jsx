import { t } from './i18n.js';
import React, { useEffect, useId, useRef } from 'react';
import { Activity, Bot, ChevronRight, CircleDot, Compass, Layers, Orbit, Search, Sparkles, Triangle, X } from 'lucide-react';
import { statusLabel } from './data';

const botIcons = { pulse: Activity, orbit: Orbit, studio: Triangle, forma: Layers, north: Compass };

export function Brand({ compact = false }) {
  return <div className="brand">
    <span className="brand-mark"><Bot size={23} strokeWidth={2.25} /></span>
    {!compact && <span>Brandbot<span className="brand-sub">{t("Робочий простір")}</span></span>}
  </div>;
}

export function BotMark({ bot, size = 19 }) {
  const Icon = botIcons[bot?.icon] || Sparkles;
  return <span className={'bot-mark tone-' + (bot?.color || 'blue')} aria-hidden="true"><Icon size={size} strokeWidth={2.1} /></span>;
}

export function Button({ icon: Icon, children, variant = 'secondary', className = '', type = 'button', ...props }) {
  return <button type={type} className={'button ' + variant + ' ' + className} {...props}>
    {Icon && <Icon size={17} aria-hidden="true" />}{children}
  </button>;
}

export const IconButton = React.forwardRef(function IconButton({ icon: Icon, label, ...props }, ref) {
  return <button ref={ref} type="button" className="icon-button" title={label} aria-label={label} {...props}><Icon size={19} aria-hidden="true" /></button>;
});

export function Status({ value, label }) {
  return <span className={'status ' + value}><span aria-hidden="true" />{label || t(statusLabel[value]) || value}</span>;
}

export function PageHeader({ title, description, children }) {
  return <div className="page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="page-actions">{children}</div>}
  </div>;
}

export function PanelHeader({ title, titleId, detail, children }) {
  return <div className="panel-heading">
    <div><h2 id={titleId}>{title}</h2>{detail && <p>{detail}</p>}</div>{children}
  </div>;
}

export function SectionTabs({ values, value, onChange, label }) {
  return <div className="section-tabs" role="group" aria-label={label}>
    {values.map(([id, name]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>{t(name)}</button>)}
  </div>;
}

export function BotSelect({ bots, value, onChange }) {
  return <select className="select-control" aria-label={t("Обрати бота")} value={value || ''} onChange={event => onChange(event.target.value)}>
    {!bots.length && <option value="">{t("Ботів немає")}</option>}
    {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
  </select>;
}

export function SearchField({ label, placeholder, value, onChange }) {
  return <label className="search-field"><Search size={17} aria-hidden="true" />
    <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
  </label>;
}

export function Field({ label, children, help }) {
  const fieldId = useId();
  return <div className="field">
    <label htmlFor={fieldId}>{label}</label>
    {React.cloneElement(children, { id: fieldId, 'aria-describedby': help ? fieldId + '-help' : undefined })}
    {help && <small id={fieldId + '-help'}>{help}</small>}
  </div>;
}

export function Empty({ title = t("Нічого не знайдено"), description, children }) {
  return <div className="empty"><CircleDot size={30} aria-hidden="true" /><strong>{title}</strong>{description && <p>{description}</p>}{children}</div>;
}

export function DataTable({ label, headings, children, empty }) {
  if (empty) return <Empty />;
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
    <table><thead><tr>{headings.map((heading, i) => <th scope="col" key={i}>{t(heading) || <span className="sr-only">{t("Дії")}</span>}</th>)}</tr></thead>
      <tbody>{children}</tbody></table>
  </div>;
}

export function Modal({ title, detail, close, children, wide = false }) {
  const dialog = useRef(null);
  const heading = useId();
  useEffect(() => {
    const node = dialog.current;
    if (!node.open) node.showModal();
  }, []);
  return <dialog ref={dialog} className={'dialog' + (wide ? ' dialog-wide' : '')} aria-labelledby={heading} onClose={close}>
    <div className="dialog-heading">
      <div><h1 id={heading}>{title}</h1>{detail && <p>{detail}</p>}</div>
      <IconButton icon={X} label={t("Закрити")} onClick={() => dialog.current.close()} />
    </div>
    {children}
  </dialog>;
}

export function Confirm({ title, text, close, onConfirm, confirmLabel = t("Видалити") }) {
  return <Modal title={title} detail={text} close={close}><div className="dialog-actions">
    <Button autoFocus onClick={close}>{t("Скасувати")}</Button>
    <Button variant="danger" onClick={() => { onConfirm(); close(); }}>{confirmLabel}</Button>
  </div></Modal>;
}

export function LinkAction({ children, href, onClick }) {
  return <a className="link-action" href={href} onClick={onClick}>{children}<ChevronRight size={16} aria-hidden="true" /></a>;
}
