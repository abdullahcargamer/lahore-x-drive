// Number plates, drawn as a picture 512 x 128. Port of SlipPlate.
export const PLATES = ['PUNJAB', 'ISLAMABAD (ICT)', 'SINDH', 'KHYBER PAKHTUNKHWA', 'BALOCHISTAN', 'CUSTOM BLACK + GOLD', 'NO PLATE'];
const digits = (n, r) => String(Math.floor(r() * 10 ** n)).padStart(n, '0'), letter = r => 'ABCDEFGHJKLMNPRSTUVWXYZ'[Math.floor(r() * 23)];
export function randomPlate(style, r = Math.random) {
  const L = letter;
  return [() => `LE${L(r)}-${12 + Math.floor(r() * 9)}-${digits(4, r)}`, () => `A${L(r)}-${digits(3, r)}`, () => `B${L(r)}${L(r)}-${digits(3, r)}`, () => `P${L(r)}-${digits(4, r)}`, () => `Q${L(r)}-${digits(3, r)}`, () => 'SLIP 1', () => ''][style]();
}
export const cleanPlate = t => t.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 11);
export function drawPlate(cv, style, text) {
  const c = cv.getContext('2d'), W = 512, H = 128; c.setTransform(1, 0, 0, 1, 0, 0);
  const S = [['#f0f0ec', '#101214', '#006837', 'PUNJAB'], ['#f0f0ec', '#0c2340', '#006837', 'ICT ISLAMABAD'], ['#f6be12', '#101010', '#101010', 'SINDH'], ['#f0f0ec', '#101214', '#0b5d2a', 'KHYBER PAKHTUNKHWA'], ['#f0f0ec', '#101214', '#7a1420', 'BALOCHISTAN'], ['#0a0a0b', '#d9ae48', '#d9ae48', '']][Math.min(style, 5)];
  c.fillStyle = S[0]; c.fillRect(0, 0, W, H); c.strokeStyle = S[2]; c.lineWidth = 6; c.beginPath(); c.roundRect(6, 6, W - 12, H - 12, 12); c.stroke(); c.textAlign = 'center'; c.textBaseline = 'middle';
  let left = 0;
  if (style < 2) {                                    // green band with the crescent and star
    left = 58; c.fillStyle = S[2]; c.beginPath(); c.roundRect(6, 6, left, H - 12, [12, 0, 0, 12]); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(35, 56, 17, 0, 7); c.fill(); c.fillStyle = S[2]; c.beginPath(); c.arc(41, 51, 14.5, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5 + .4, r = i % 2 ? 2.6 : 6.4; c.lineTo(44 + Math.cos(a) * r, 47 + Math.sin(a) * r); } c.fill(); c.font = '700 15px Arial'; c.fillText('PAK', 35, 98);
  }
  const mid = left ? (left + W) / 2 : W / 2, wide = W - left - 40; c.fillStyle = S[1]; let size = S[3] ? 78 : 88; c.font = `800 ${size}px "Arial Narrow", Arial, sans-serif`; while (c.measureText(text).width > wide && size > 30) c.font = `800 ${--size}px "Arial Narrow", Arial, sans-serif`;
  c.fillText(text, mid, S[3] ? 56 : 68); if (S[3]) { c.font = '700 20px Arial'; c.fillStyle = S[2]; c.fillText(S[3], mid, 107); }
}
