import React from 'react';
import { date, telegramHandle } from './data';
import { Modal, Status } from './ui';

export default function AttemptDetails({ attempt, close }) {
  const rows = [
    ['Результат', Number.isFinite(attempt.score) ? attempt.score + '%' : '—'],
    ['Тривалість', Number.isFinite(attempt.duration) ? attempt.duration + ' с' : '—'],
    ['Дата', date(attempt.when)],
    ['Ваучер', attempt.code || '—'],
  ];
  return <Modal title={attempt.name || attempt.personId || 'Деталі спроби'} detail={telegramHandle(attempt.handle)} close={close}>
    <div className="dialog-content detail-list">
      {rows.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <div className="dialog-content stack tight">
      {attempt.answers?.length ? attempt.answers.map((answer, index) => <div className="answer-detail" key={index}>
        <strong>{answer.question}</strong><span>{answer.answer}</span>
        <Status value={answer.correct ? 'active' : 'paused'} label={answer.correct ? 'Правильно' : 'Помилка'} />
      </div>) : <p className="muted">У цієї спроби немає збережених відповідей.</p>}
    </div>
  </Modal>;
}
