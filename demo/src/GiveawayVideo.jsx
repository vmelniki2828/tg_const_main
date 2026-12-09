import { t } from './i18n.js';
import React, { useEffect, useRef, useState } from 'react';
import { Download, Film } from 'lucide-react';
import { openAsset } from './local-store';
import { Button, Modal } from './ui';

const slideMs = 1800;
const formats = ['video/webm;codecs=vp8', 'video/mp4', 'video/webm'];

async function loadPicture(asset, urls) {
  const url = await openAsset(asset);
  if (!url) return null;
  urls.push(url);
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function cover(context, image, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const w = image.width * scale, h = image.height * scale;
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

function drawSlide(context, giveaway, background, winners, count, pictures) {
  const { width, height } = context.canvas;
  context.fillStyle = giveaway.color;
  context.fillRect(0, 0, width, height);
  if (background) {
    cover(context, background, width, height);
    context.fillStyle = '#0000009c';
    context.fillRect(0, 0, width, height);
  }
  context.fillStyle = giveaway.textColor;
  context.font = 'bold 32px sans-serif';
  context.fillText(giveaway.name, 40, 60, width - 80);
  if (!winners.length) {
    context.font = 'bold 48px sans-serif';
    context.fillText(t("Переможці розіграшу"), 40, 201, width - 80);
    context.font = '22px sans-serif';
    context.fillText(count + t(" призових місць"), 40, 249, width - 80);
    return;
  }
  winners.forEach((winner, index) => {
    const y = 115 + index * 75;
    const image = pictures.get(winner.media);
    context.fillStyle = giveaway.winnerColor;
    context.font = 'bold 27px sans-serif';
    context.fillText(winner.place + '. ' + winner.name, 40, y + 20, image ? 540 : 640);
    context.fillStyle = giveaway.textColor;
    context.font = '18px sans-serif';
    context.fillText(winner.prize, 40, y + 47, image ? 540 : 640);
    if (image) context.drawImage(image, 610, y, 56, 56);
  });
}

async function renderVideo(canvas, giveaway, signal, progress) {
  const format = typeof MediaRecorder !== 'undefined' && formats.find(type => MediaRecorder.isTypeSupported(type));
  if (!format || !canvas.captureStream) throw Error(t("У цьому браузері недоступний запис відео з Canvas."));
  const context = canvas.getContext('2d');
  if (!context) throw Error(t("Не вдалося створити область для відео."));
  const urls = [];
  let stream;
  try {
    const background = await loadPicture(giveaway.background, urls);
    const images = [...new Set(giveaway.winners.map(w => w.media).filter(Boolean))];
    const pictures = new Map();
    for (const asset of images) {
      signal.throwIfAborted();
      pictures.set(asset, await loadPicture(asset, urls));
    }
    signal.throwIfAborted();
    const slides = [[]];
    const winners = [...giveaway.winners].sort((a, b) => a.place - b.place);
    for (let i = 0; i < winners.length; i += 4) slides.push(winners.slice(i, i + 4));
    drawSlide(context, giveaway, background, slides[0], winners.length, pictures);
    stream = canvas.captureStream(24);
    const recorder = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 1800000 });
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const blob = await new Promise((resolve, reject) => {
      let frame;
      const start = performance.now();
      const abort = () => {
        cancelAnimationFrame(frame);
        if (recorder.state !== 'inactive') recorder.stop();
        reject(signal.reason);
      };
      recorder.onstop = () => {
        signal.removeEventListener('abort', abort);
        cancelAnimationFrame(frame);
        resolve(new Blob(chunks, { type: recorder.mimeType }));
      };
      recorder.onerror = () => {
        signal.removeEventListener('abort', abort);
        cancelAnimationFrame(frame);
        reject(Error(t("Не вдалося записати відео.")));
      };
      function tick(time) {
        const index = Math.max(0, Math.floor((time - start) / slideMs));
        if (index >= slides.length) { recorder.stop(); return; }
        drawSlide(context, giveaway, background, slides[index], winners.length, pictures);
        progress(index + 1, slides.length);
        frame = requestAnimationFrame(tick);
      }
      recorder.start();
      signal.addEventListener('abort', abort, { once: true });
      frame = requestAnimationFrame(tick);
    });
    signal.throwIfAborted();
    if (!blob.size) throw Error(t("Браузер повернув порожній відеофайл."));
    return { blob, ext: blob.type.startsWith('video/mp4') ? 'mp4' : 'webm' };
  } finally {
    stream?.getTracks().forEach(track => track.stop());
    urls.filter(url => url.startsWith('blob:')).forEach(url => URL.revokeObjectURL(url));
  }
}

export function GiveawayVideo({ giveaway, close }) {
  const canvas = useRef(null);
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState([0, 1]);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let url;
    renderVideo(canvas.current, giveaway, controller.signal, (value, max) => {
      setProgress(previous => previous[0] === value && previous[1] === max ? previous : [value, max]);
    }).then(({ blob, ext }) => {
      url = URL.createObjectURL(blob);
      setResult({ url, ext });
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [giveaway]);
  return <Modal title={t("Відео розіграшу")} detail={giveaway.name} close={close} wide>
    <div className="dialog-content stack tight">
      {result ? <video className="giveaway-video" src={result.url} controls aria-label={t("Відео результатів")} /> :
        <canvas className="giveaway-video" ref={canvas} width="720" height="420" aria-label={t("Кадр відео результатів")} />}
      {!result && !error && <progress aria-label={t("Створення відео")} value={progress[0]} max={progress[1]} />}
      <div role="status">{result ? t("Відео готове до завантаження") : error || t("Створюємо відео у браузері")}</div>
    </div>
    <div className="dialog-actions">
      <Button onClick={close}>{result || error ? t("Закрити") : t("Скасувати")}</Button>
      {result && <a className="button primary" href={result.url} download={'brandbot-results.' + result.ext}><Download size={17} />{t("Завантажити відео")}</a>}
    </div>
  </Modal>;
}
