import { t } from './i18n.js';
import React from 'react';
import { date, telegramHandle } from './data';
import { Modal, Status } from './ui';

export default function AttemptDetails({ attempt, close }) {
  const rows = [
    [t("Результат"), Number.isFinite(attempt.score) ? attempt.score + '%' : '—'],
    [t("Тривалість"), Number.isFinite(attempt.duration) ? attempt.duration + t(" с") : '—'],
    [t("Дата"), date(attempt.when)],
    [t("Ваучер"), attempt.code || '—'],
  ];
  return <Modal title={attempt.name || attempt.personId || t("Деталі спроби")} detail={telegramHandle(attempt.handle)} close={close}>
    <div className="dialog-content detail-list">
      {rows.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <div className="dialog-content stack tight">
      {attempt.answers?.length ? attempt.answers.map((answer, index) => <div className="answer-detail" key={index}>
        <strong>{answer.question}</strong><span>{answer.answer}</span>
        <Status value={answer.correct ? 'active' : 'paused'} label={answer.correct ? t("Правильно") : t("Помилка")} />
      </div>) : <p className="muted">{t("У цієї спроби немає збережених відповідей.")}</p>}
    </div>
  </Modal>;
}
