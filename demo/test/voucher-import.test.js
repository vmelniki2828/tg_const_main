import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeVoucherFile, parseVoucherCodes } from '../src/voucher-import.js';

test('voucher import selects the code column and preserves exact values', () => {
  const csv = '\uFEFFsep=;\r\nID;Voucher Code;User\r\n101;"00047";\r\n102;"CODE,2";Someone\r\n103;00047;\r\n';
  assert.deepEqual(parseVoucherCodes(csv, { file: true }), ['00047', 'CODE,2']);
  assert.deepEqual(parseVoucherCodes('Code, User, Activated\nAbC+,\nXYZ,,', { file: true }), ['AbC+', 'XYZ']);
  assert.deepEqual(parseVoucherCodes('ID\tКод ваучера\tСтатус\n1\tA-89\tНовий', { file: true }), ['A-89']);
  assert.deepEqual(parseVoucherCodes('A1 A2\nA1'), ['A1', 'A2']);
  assert.deepEqual(parseVoucherCodes('Code,User\n', { file: true }), []);
  assert.throws(() => parseVoucherCodes('ID,User\n1,Name', { file: true }), /стовпець/);
});

test('voucher import reads common spreadsheet encodings', () => {
  const utf16 = Buffer.from('\uFEFFКод ваучера\tСтатус\r\n00003\tНовий', 'utf16le');
  assert.deepEqual(parseVoucherCodes(decodeVoucherFile(utf16), { file: true }), ['00003']);
  const win1251 = Uint8Array.of(0xca, 0xee, 0xe4, 0x0a, 0x41, 0x31);
  assert.deepEqual(parseVoucherCodes(decodeVoucherFile(win1251), { file: true }), ['A1']);
});
