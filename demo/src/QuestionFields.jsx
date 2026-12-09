import React, { useId } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { t } from './i18n.js';
import { MediaField } from './Media';
import { Button, IconButton } from './ui';
import { attachmentsOf as attachments } from './flow-content';

export function emptyQuestion() {
  return { text: '', options: ['', ''], correct: -1 };
}

export default function QuestionFields({ questions, onChange, notify, required = false }) {
  const group = useId();
  function change(index, patch) { onChange(questions.map((question, current) => current === index ? { ...question, ...patch } : question)); }
  return <div className="question-list">
    {questions.map((question, index) => <fieldset key={index} className="question">
      <legend>{t("Запитання")} {index + 1}</legend>
      <div className="inline-input"><input aria-label={t("Запитання ") + (index + 1)} required={required} value={question.text} onChange={e => change(index, { text: e.target.value })} />
        {questions.length > 1 && <IconButton icon={Trash2} label={t("Видалити запитання")} onClick={() => onChange(questions.filter((_, n) => n !== index))} />}</div>
      {question.options.map((option, oi) => <div className="option" key={oi}>
        <label className="correct-answer" title={t("Правильний варіант ") + (oi + 1)}>
          <input type="radio" name={group + '-' + index} aria-label={t("Правильний варіант ") + (oi + 1)}
            required={required} checked={question.correct === oi} onChange={() => change(index, { correct: oi })} />
        </label>
        <input aria-label={t("Варіант ") + (oi + 1)} required={required} value={option} onChange={e => change(index, { options: question.options.map((text, n) => n === oi ? e.target.value : text) })} />
        {question.options.length > 2 && <IconButton icon={X} label={t("Видалити варіант")} onClick={() => change(index, {
          options: question.options.filter((_, n) => n !== oi), correct: question.correct > oi ? question.correct - 1 : question.correct === oi ? (required ? -1 : 0) : question.correct,
        })} />}
      </div>)}
      <div className="row-actions">
        <Button icon={Plus} onClick={() => change(index, { options: [...question.options, required ? '' : 'Новий варіант'] })}>{t("Варіант відповіді")}</Button>
        <MediaField label={t("Вкладення до запитання")} value={attachments(question)} onChange={assets => change(index, { assets })} notify={notify} />
      </div>
    </fieldset>)}
    <Button icon={Plus} onClick={() => onChange([...questions, required ? emptyQuestion() : { text: 'Нове запитання', options: ['Так', 'Ні'], correct: 0 }])}>{t("Додати запитання")}</Button>
  </div>;
}
