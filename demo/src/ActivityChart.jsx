import { t } from './i18n.js';
import React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { date, number } from './data';
import { PanelHeader } from './ui';

export default function ActivityChart({ daily, title = t("Активність аудиторії"), caption = t("Користувачі, які взаємодіяли з ботами") }) {
  const chart = daily.map(row => ({ label: date(row.when), value: row.active }));
  const id = React.useId().replace(/:/g, '');
  return <section className="panel chart-panel">
    <PanelHeader title={title} detail={caption}><span className="chart-legend"><i /> {t("Активні користувачі")}</span></PanelHeader>
    <div className="chart-figure" role="img" aria-label={title + t(", максимум за день ") + number(Math.max(0, ...chart.map(row => row.value)))}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chart} margin={{ top: 10, right: 12, bottom: 1, left: -9 }}>
          <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="2%" stopColor="#6381ff" stopOpacity={0.29} />
            <stop offset="100%" stopColor="#6381ff" stopOpacity={0.015} />
          </linearGradient></defs>
          <CartesianGrid vertical={false} stroke="#e9eef6" strokeDasharray="4 4" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={13} minTickGap={26} interval="preserveStartEnd" tick={{ fill: '#5e6f8b', fontSize: 11 }} />
          <YAxis width={47} axisLine={false} tickLine={false} tickCount={5} tick={{ fill: '#5e6f8b', fontSize: 11 }} tickFormatter={number} />
          <Tooltip labelStyle={{ color: '#283551', fontWeight: 700 }} contentStyle={{ borderRadius: 10, border: '1px solid #e1e8f4', boxShadow: '0 10px 24px #17233812' }} formatter={value => [number(value), t("Активні")]} />
          <Area dataKey="value" type="monotone" stroke="#3159eb" strokeWidth={3} fill={'url(#' + id + ')'} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  </section>;
}
