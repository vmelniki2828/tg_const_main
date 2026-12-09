import { t } from './i18n.js';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Download, File, Film, Image, Music2, Paperclip, X } from 'lucide-react';
import { assetKind, mediaAccept, openAsset, saveAssets } from './local-store';
import { IconButton } from './ui';
import { decodeAttachmentName } from './attachment-name';
import { productionStudio } from './workspace-mode';
import { studioApi } from './studio-api';

const displayName = asset => asset.unavailable ? decodeAttachmentName(asset.name) : asset.name;

function useUrl(asset) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    let resolved;
    setUrl('');
    openAsset(asset).then(value => {
      resolved = value;
      if (active) setUrl(value);
      else if (value.startsWith('blob:')) URL.revokeObjectURL(value);
    }).catch(() => { if (active) setUrl(null); });
    return () => { active = false; if (resolved?.startsWith('blob:')) URL.revokeObjectURL(resolved); };
  }, [asset]);
  return url;
}

export function Attachment({ asset, compact = false }) {
  const url = useUrl(asset);
  const kind = asset.kind || assetKind(asset.type || '', asset.name) || 'image';
  if (asset.unavailable) return compact && asset.thumbnail ? <AttachmentPreview asset={asset} /> :
    compact ? <File size={18} aria-hidden="true" /> : <small>{t("Файл з архіву:")} {displayName(asset)}</small>;
  if (url === null) return <small>{t("Файл недоступний:")} {asset.name}</small>;
  if (!url) return <small>{asset.name}</small>;
  if (kind === 'image') return <img className={compact ? 'attachment-thumb' : 'attachment-media'} src={url} alt={compact ? '' : asset.name} />;
  if (!compact && kind === 'video') return <video className="attachment-media" src={url} controls preload="metadata" aria-label={asset.name} />;
  if (!compact && kind === 'audio') return <audio className="attachment-media" src={url} controls preload="metadata" aria-label={asset.name} />;
  return compact ? <File size={18} aria-hidden="true" /> : <a className="attachment-link" href={url} download={asset.name}><Download size={15} />{asset.name}</a>;
}

const previewIcons = { image: Image, video: Film, audio: Music2, file: File };
const previewLabels = { image: 'Фото', video: 'Відео', audio: 'Аудіо', file: 'Файл' };

export function AttachmentPreview({ asset }) {
  const url = useUrl(asset.thumbnail ? null : asset);
  const source = asset.thumbnail || url;
  const [failed, setFailed] = useState('');
  const kind = asset.kind || assetKind(asset.type || '', asset.name) || 'file';
  const name = displayName(asset);
  const Icon = previewIcons[kind] || File;
  return <span className="attachment-preview" title={name}>
    {kind === 'image' && source && source !== failed ?
      <img src={source} alt={name} loading="lazy" decoding="async" width={62} height={42} onError={() => setFailed(source)} /> :
      kind === 'video' && source && source !== failed ?
        <video src={source} aria-label={name} loading="lazy" preload="metadata" muted playsInline
          width={62} height={42} onError={() => setFailed(source)} /> :
        <span aria-label={name}><Icon size={16} aria-hidden="true" />{t(previewLabels[kind] || previewLabels.file)}</span>}
  </span>;
}

export function MediaField({ value = [], onChange, notify, imageOnly = false, single = false, label }) {
  const latest = useRef(value);
  const [uploading, setUploading] = useState(false);
  latest.current = value;
  const update = (index, direction) => {
    const shifted = [...value];
    [shifted[index], shifted[index + direction]] = [shifted[index + direction], shifted[index]];
    onChange(shifted);
  };
  return <div className="attachment-list">
    {value.map((asset, index) => {
      const name = displayName(asset);
      return <div className="attachment-row" key={asset.id || asset.name + index}>
        <Attachment asset={asset} compact /><span title={name}>{name}{asset.unavailable && t(" · архів")}</span>
        {!single && <>
          <IconButton icon={ChevronUp} disabled={index === 0} label={t("Вище · ") + name} onClick={() => update(index, -1)} />
          <IconButton icon={ChevronDown} disabled={index === value.length - 1} label={t("Нижче · ") + name} onClick={() => update(index, 1)} />
        </>}
        <IconButton icon={X} label={t("Прибрати · ") + name} onClick={() => onChange(value.filter((_, n) => n !== index))} />
      </div>;
    })}
    <label className="upload-button">
      {imageOnly ? <Image size={17} /> : <Paperclip size={17} />}
      {label || (single && value.length ? t("Замінити зображення") : imageOnly ? t("Додати зображення") : t("Додати вкладення"))}
      <input type="file" disabled={uploading} multiple={!single} accept={imageOnly ? 'image/jpeg,image/png,image/webp,image/gif' : mediaAccept}
        onChange={async event => {
          const field = event.currentTarget;
          try {
            setUploading(true);
            const files = productionStudio ? await Promise.all(Array.from(field.files, file => studioApi.upload(file)))
              : await saveAssets(field.files, imageOnly);
            if (field.isConnected && files.length) onChange(single ? files.slice(0, 1) : [...latest.current, ...files]);
          } catch (error) { notify(error.message); }
          finally { field.value = ''; setUploading(false); }
        }} />
    </label>
  </div>;
}
