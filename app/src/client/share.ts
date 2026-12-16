import qrcode from 'qrcode-generator';

export function qrLink(address: string): HTMLElement {
  const panel = document.createElement('details');
  const label = document.createElement('summary');
  label.textContent = 'Показать QR-код';
  const picture = document.createElement('img');
  picture.alt = 'QR-код опубликованной игры';
  picture.width = picture.height = 200;
  const invite = document.createElement('p');
  invite.textContent = 'Покажи другу';
  panel.append(label, invite, picture);
  panel.addEventListener('toggle', () => {
    if (!panel.open || picture.src) return;
    const qr = qrcode(0, 'M');
    qr.addData(address);
    qr.make();
    picture.src = qr.createDataURL(6,24);
  });
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    const hint = document.createElement('p');
    hint.textContent = 'Сейчас ссылка открывается только на этом устройстве.';
    panel.append(hint);
  }
  return panel;
}
