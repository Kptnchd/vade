import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPosNotice, posNotices } from '../src/parsers/notice.ts';
import { setcardRows } from '../src/parsers/setcard.ts';

const notice = [
  'Ziraat Bankası POS bildirimi',
  'İŞLEM TARİHİ : 05/03/2031-10:20:30',
  'İŞYERİ: TEST MARKET',
  'Hesabınızdan 12,34 TL tutarında işlem Çekilmiştir.',
];

test('POS bildirimi tanınır ve satıra dönüşür', () => {
  assert.equal(isPosNotice(notice), true);
  const r = posNotices([notice]);
  assert.equal(r.lines.length, 1);
  assert.match(r.lines[0], /^05\.03\.2031\t.*\t-12,34$/);
});

test('aynı bildirim iki kez gelirse tek satır olur', () => {
  assert.equal(posNotices([notice, notice]).lines.length, 1);
});

test('Setcard ekranı: iki farklı kayıt ayrı kalır, yükleme atlanır', () => {
  const screen = [
    'ORNEK LOKANTA',
    '-11,00',
    '06.03.2031 12:00 HARCAMA',
    'ORNEK LOKANTA',
    '-222,00',
    '06.03.2031 12:00 HARCAMA',
    'TEST MARKET',
    '-15,00',
    '07.03.2031 12:00 HARCAMA',
    'KART YÜKLEME',
    '+500,00',
    '08.03.2031 12:00 YÜKLEME',
  ];
  const r = setcardRows([screen]);
  assert.equal(r.loads, 1);
  assert.equal(r.lines.length, 3);
});
