import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Download, File, Image, Paperclip, X } from 'lucide-react';
import { assetKind, mediaAccept, openAsset, saveAssets } from './local-store';
import { IconButton } from './ui';
import { decodeAttachmentName } from './attachment-name';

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
  if (asset.unavailable) return compact ? <File size={18} aria-hidden="true" /> : <small>Файл з архіву: {displayName(asset)}</small>;
  if (url === null) return <small>Файл недоступний: {asset.name}</small>;
  if (!url) return <small>{asset.name}</small>;
  if (kind === 'image') return <img className={compact ? 'attachment-thumb' : 'attachment-media'} src={url} alt={compact ? '' : asset.name} />;
  if (!compact && kind === 'video') return <video className="attachment-media" src={url} controls preload="metadata" aria-label={asset.name} />;
  if (!compact && kind === 'audio') return <audio className="attachment-media" src={url} controls preload="metadata" aria-label={asset.name} />;
  return compact ? <File size={18} aria-hidden="true" /> : <a className="attachment-link" href={url} download={asset.name}><Download size={15} />{asset.name}</a>;
}

export function MediaField({ value = [], onChange, notify, imageOnly = false, single = false, label }) {
  const update = (index, direction) => {
    const shifted = [...value];
    [shifted[index], shifted[index + direction]] = [shifted[index + direction], shifted[index]];
    onChange(shifted);
  };
  return <div className="attachment-list">
    {value.map((asset, index) => {
      const name = displayName(asset);
      return <div className="attachment-row" key={asset.id || asset.name + index}>
        <Attachment asset={asset} compact /><span title={name}>{name}{asset.unavailable && ' · лише назва'}</span>
        {!single && <>
          <IconButton icon={ChevronUp} disabled={index === 0} label={'Вище · ' + name} onClick={() => update(index, -1)} />
          <IconButton icon={ChevronDown} disabled={index === value.length - 1} label={'Нижче · ' + name} onClick={() => update(index, 1)} />
        </>}
        <IconButton icon={X} label={'Прибрати · ' + name} onClick={() => onChange(value.filter((_, n) => n !== index))} />
      </div>;
    })}
    <label className="upload-button">
      {imageOnly ? <Image size={17} /> : <Paperclip size={17} />}
      {label || (single && value.length ? 'Замінити зображення' : imageOnly ? 'Додати зображення' : 'Додати вкладення')}
      <input type="file" multiple={!single} accept={imageOnly ? 'image/jpeg,image/png,image/webp,image/gif' : mediaAccept}
        onChange={async event => {
          const field = event.currentTarget;
          try {
            const files = await saveAssets(field.files, imageOnly);
            if (files.length) onChange(single ? files.slice(0, 1) : [...value, ...files]);
          } catch (error) { notify(error.message); }
          finally { field.value = ''; }
        }} />
    </label>
  </div>;
}
