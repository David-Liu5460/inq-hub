import QRCode from 'qrcode';

const MODULE_MM = 1;
const QUIET_ZONE_MODULES = 4;

/**
 * 纯二维码的矢量输出：SVG 走 qrcode 自带 renderer；DXF 把矩阵里的黑块写成闭合 LWPOLYLINE 矩形。
 * DXF 用 R2000（AC1015）文本格式，坐标单位毫米、Y 向上，镭雕 / 激光软件可直接导入。
 */
export async function qrSvg(text) {
  return QRCode.toString(text, {
    type: 'svg',
    margin: QUIET_ZONE_MODULES,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  });
}

export function qrDxf(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = modules.size;

  const lines = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '4', // 毫米
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  // QRCode 矩阵 data 按行优先，1 为黑块；DXF 以左下角为原点、Y 向上，所以行号要翻转
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!modules.data[row * size + col]) continue;
      const x = (col + QUIET_ZONE_MODULES) * MODULE_MM;
      const y = (size - 1 - row + QUIET_ZONE_MODULES) * MODULE_MM;
      lines.push(
        '0', 'LWPOLYLINE', '8', 'QR_CODE', '90', '4', '70', '1',
        '10', String(x), '20', String(y),
        '10', String(x + MODULE_MM), '20', String(y),
        '10', String(x + MODULE_MM), '20', String(y + MODULE_MM),
        '10', String(x), '20', String(y + MODULE_MM),
      );
    }
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return `${lines.join('\n')}\n`;
}
