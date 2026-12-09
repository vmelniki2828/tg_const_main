const utf8 = new TextDecoder('utf-8', { fatal: true });
const windows1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

export function decodeAttachmentName(name) {
  // Legacy multipart uploads stored UTF-8 filename bytes as a single-byte string.
  if (!/[ÐÑÒÓ]/u.test(name) || /\p{Script=Cyrillic}/u.test(name)) return name;
  const bytes = Array.from(name, character => {
    const code = character.codePointAt(0);
    if (code <= 255) return code;
    const index = windows1252.indexOf(character);
    return index < 0 ? -1 : 128 + index;
  });
  if (bytes.includes(-1)) return name;
  try {
    const decoded = utf8.decode(Uint8Array.from(bytes));
    return /\p{Script=Cyrillic}/u.test(decoded) && !/[\u0000-\u001f\u007f-\u009f]/u.test(decoded) ? decoded : name;
  } catch {
    return name;
  }
}
