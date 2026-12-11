import qrcode from 'qrcode-generator';

/** Invite link for a room code (works on any host, incl. file hosting with a path). */
export function inviteUrl(code: string): string {
  const u = new URL(location.href);
  u.search = ''; u.hash = '';
  u.searchParams.set('r', code);
  return u.toString();
}

/** Returns inline SVG markup for a QR code (generated locally by qrcode-generator, no user HTML). */
export function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
