import React, { useEffect, useId, useRef, useState } from 'react';
import { errorText, t } from './i18n.js';
import QuestionFields, { emptyQuestion } from './QuestionFields';
import { quizStartOptions } from './quiz-draft.js';
import { Button, Field, Modal } from './ui';

export default function QuizDraftForm({ bot, close, save, notify }) {
  const { start, entries } = quizStartOptions(bot.blocks, bot.archivedCampaigns);
  const [title, setTitle] = useState('');
  const [questions, setQuestions] = useState(() => [emptyQuestion()]);
  const [entry, setEntry] = useState(start ? 'new' : 'none');
  const [buttonText, setButtonText] = useState(null);
  const [buttonId, setButtonId] = useState(entries[0]?.button.id ?? '');
  const [error, setError] = useState('');
  const errorSummary = useRef(null);
  const group = useId();
  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  function submit(event) {
    event.preventDefault();
    try { save({ title, questions, entry, buttonText: buttonText ?? title, buttonId }); }
    catch (failure) { setError(errorText(failure)); }
  }

  return <Modal title={t('Створити квіз')} detail={bot.name} close={close} wide>
    <form className="quiz-draft-form" method="post" aria-label={t('Створити квіз')} onSubmit={submit} onChange={() => setError('')}>
      <div className="dialog-content stack">
        <Field label={t('Назва квізу')}>
          <input name="title" required autoFocus value={title} onChange={event => setTitle(event.target.value)} />
        </Field>
        <div className="stack tight">
          <p className="muted">{t('Позначте одну правильну відповідь у кожному запитанні.')}</p>
          <QuestionFields questions={questions} onChange={setQuestions} notify={notify} required />
        </div>
        {start && <fieldset className="question quiz-entry">
          <legend>{t('Як відкрити квіз зі старту')}</legend>
          {[
            ['new', 'Додати нову кнопку'],
            ...(entries.length ? [['replace', 'Перепідключити кнопку квізу']] : []),
            ['none', 'Без кнопки'],
          ].map(([value, label]) => <label className="checkbox" key={value}>
            <input type="radio" name={group} value={value} checked={entry === value} onChange={() => setEntry(value)} />{t(label)}
          </label>)}
          {entry === 'new' && <Field label={t('Текст кнопки')}>
            <input name="buttonText" required value={buttonText ?? title} onChange={event => setButtonText(event.target.value)} />
          </Field>}
          {entry === 'replace' && <Field label={t('Кнопка на старті')} help={t('Після публікації ця кнопка відкриватиме новий квіз.')}>
            <select name="buttonId" required value={buttonId} onChange={event => setButtonId(event.target.value)}>
              <option value="">{t('Оберіть кнопку')}</option>
              {entries.map(({ button, quiz }) => <option key={button.id} value={button.id}>{button.label} · {quiz.title}</option>)}
            </select>
          </Field>}
        </fieldset>}
        {error && <p className="error" role="alert" tabIndex={-1} ref={errorSummary}>{error}</p>}
      </div>
      <div className="dialog-actions">
        <Button onClick={close}>{t('Скасувати')}</Button>
        <Button type="submit" variant="primary">{t('Створити чернетку')}</Button>
      </div>
    </form>
  </Modal>;
}
