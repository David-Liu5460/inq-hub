import React from 'react';
import { FORBIDDEN_INSET } from './forbiddenSign';

// 安全/回收标识有约定俗成的图形（带叉带轮垃圾桶、压板夹击、三角闪电等），
// 通用图标库里没有一一对应的，这里按标准符号自绘，保证跨设备渲染一致。
// 风格：与 CDN 上的合规符号统一为「黑色实心图案 + 透明底」；禁止类由 IconGlyph 叠加标准禁令标识（红圈 + 斜杠），
// 图形用 INSET 包一层缩小后放进红圈内。
const INSET = { transform: `translate(32 32) scale(${FORBIDDEN_INSET}) translate(-32 -32)` };
const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

// 部分图形（垃圾桶、火焰、循环箭头）在 64×64 画布里留白偏大，
// 与三角形/球形图标并列时显得偏小；允许传紧凑 viewBox 收紧画布，图形等比放大。
function Frame({ viewBox = '0 0 64 64', children }) {
  return (
    <svg viewBox={viewBox} width="1em" height="1em" focusable="false" aria-hidden="true">
      {children}
    </svg>
  );
}

/** 三段旋转对称的循环箭头，用于「循环利用 / 回收」类图标。 */
function RecycleLoop(props) {
  return (
    <g {...props}>
      {[0, 120, 240].map((angle) => (
        <g key={angle} transform={`rotate(${angle} 32 32)`}>
          <path d="M32 12 A20 20 0 0 1 51.3 26.8" {...LINE} />
          <polygon points="52.9,32.6 56.2,25.5 46.5,28.1" fill="currentColor" />
        </g>
      ))}
    </g>
  );
}

/** 垃圾桶轮廓。wheels=true 为 WEEE 单独收集符号的带轮版本。 */
function Bin({ wheels = false, children = null }) {
  return (
    <g>
      <path d={wheels ? 'M14 22 L18 48 H46 L50 22' : 'M14 22 L18 54 H46 L50 22'} {...LINE} />
      <path d="M11 22 H53" {...LINE} />
      <path d="M24 15 H40 M32 15 V22" {...LINE} />
      {wheels && (
        <>
          <circle cx="24" cy="54.5" r="3.4" {...LINE} />
          <circle cx="40" cy="54.5" r="3.4" {...LINE} />
        </>
      )}
      {children}
    </g>
  );
}

/** 贯穿整个图形的大叉，用于「禁止丢弃」类符号。 */
function BigCross({ inset = 7, width = 4.5 }) {
  return (
    <path
      d={`M${inset} ${inset} L${64 - inset} ${64 - inset} M${64 - inset} ${inset} L${inset} ${64 - inset}`}
      {...LINE}
      strokeWidth={width}
    />
  );
}

/** 篝火：下方交叉木柴 + 上方火焰，火源类图标统一使用该造型。 */
function Campfire({ transform }) {
  return (
    <g transform={transform}>
      <path d="M32 7 C38 16 45 20 45 29 A13 13 0 0 1 19 29 C19 22 25 17 28 12 C28 17 31 19 32 21 C35 17 33 11 32 7 Z" {...LINE} />
      <path d="M32 25 c2.5 3 4.5 4.5 4.5 7 a4.5 4.5 0 0 1 -9 0 c0-2.5 2-4 4.5-7 z" fill="currentColor" stroke="none" />
      <path d="M17 52 L47 42 M47 52 L17 42" {...LINE} strokeWidth={4} />
    </g>
  );
}

/** 五角星顶点：顶点朝上，外接圆半径 outer、内切圆半径 inner。 */
function Star({ cx, cy, outer, inner = outer * 0.42 }) {
  const points = Array.from({ length: 10 }, (_, index) => {
    const radius = index % 2 ? inner : outer;
    const angle = -Math.PI / 2 + index * Math.PI / 5;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
  return <polygon points={points} fill="currentColor" stroke="none" />;
}

export const SECTION_ICON_ART = {
  // 工厂：制造商信息板块标题图标
  factory: () => (
    <Frame>
      <path d="M10 54 V30 L22 38 L34 30 L46 38 V16 H54 V54 Z" {...LINE} />
      <path d="M6 54 H58" {...LINE} />
      <rect x="17" y="44" width="8" height="7" {...LINE} />
      <rect x="30" y="44" width="8" height="7" {...LINE} />
    </Frame>
  ),

  // GHS 感叹号（ISO 7010 W001 造型）：实心黑三角 + 白色感叹号，与 CDN 上的合规符号同一风格（viewBox 收紧到三角形外沿）
  hazard: () => (
    <Frame viewBox="2 5 60 53">
      <path d="M32 7 L60 56 H4 Z" fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
      <rect x="28.4" y="22.5" width="7.2" height="18" rx="3.6" fill="#fff" />
      <circle cx="32" cy="48" r="4" fill="#fff" />
    </Frame>
  ),

  // 层叠材料：关键原材料板块标题图标
  materials: () => (
    <Frame>
      <path d="M32 9 L56 19 L32 29 L8 19 Z" {...LINE} />
      <path d="M8 28.5 L32 38.5 L56 28.5" {...LINE} />
      <path d="M8 40 L32 50 L56 40" {...LINE} />
    </Frame>
  ),

  // 灭火器：灭火剂板块标题图标
  extinguisher: () => (
    <Frame>
      <rect x="21" y="26" width="17" height="29" rx="5" {...LINE} />
      <path d="M30 26 V18 M25 18 H38" {...LINE} />
      <path d="M38 18 C46 18 50 22 50 28" {...LINE} />
      <path d="M50 28 L53 27 M50 33 L55 34 M53 38 L57 41" {...LINE} strokeWidth={2.4} />
    </Frame>
  ),

  // CE 标志：方框样式
  'ce-box': () => (
    <Frame>
      <rect x="7" y="17" width="50" height="30" rx="5" {...LINE} />
      <text x="32" y="39" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="23" fontWeight="700" fill="currentColor" stroke="none">CE</text>
    </Frame>
  ),

  // CE 标志：圆形印章样式
  'ce-circle': () => (
    <Frame>
      <circle cx="32" cy="32" r="23" {...LINE} />
      <text x="32" y="39" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="21" fontWeight="700" fill="currentColor" stroke="none">CE</text>
    </Frame>
  ),

  // RoHS：叶片环绕标识
  'rohs-leaf': () => (
    <Frame>
      <path d="M11 53 C11 29 27 11 53 9 C51 35 35 53 11 53 Z" {...LINE} />
      <path d="M11 53 C24 40 38 25 51 12" {...LINE} strokeWidth={2} />
      <text x="30" y="42" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="12" fontWeight="700" fill="currentColor" stroke="none">RoHS</text>
    </Frame>
  ),

  // 无铅：Pb 打叉
  'lead-free': () => (
    <Frame>
      <circle cx="32" cy="32" r="22" {...LINE} />
      <text x="32" y="38" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="18" fontWeight="700" fill="currentColor" stroke="none">Pb</text>
      <path d="M17 47 L47 17" {...LINE} strokeWidth={3.5} />
    </Frame>
  ),

  // 带叉带轮垃圾桶：WEEE 单独收集符号（不可随生活垃圾丢弃）
  weee: () => (
    <Frame viewBox="6 8 53 53">
      <Bin wheels>
        <path d="M22 28 L42 42 M42 28 L22 42" {...LINE} />
      </Bin>
    </Frame>
  ),

  // 莫比乌斯循环三角
  recycle: () => (
    <Frame viewBox="10 10 44 44">
      <RecycleLoop />
    </Frame>
  ),

  // 回收垃圾桶：桶身内置循环箭头
  'recycle-bin': () => (
    <Frame>
      <Bin>
        <RecycleLoop transform="translate(16 21) scale(0.5)" />
      </Bin>
    </Frame>
  ),

  // 循环标：带数字的树脂识别码（三角内 01）
  'recycle-resin': () => (
    <Frame>
      <RecycleLoop />
      <text x="32" y="36" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="13" fontWeight="700" fill="currentColor" stroke="none">01</text>
    </Frame>
  ),

  // 循环标：双箭头首尾相接（通用可回收）
  'recycle-arrows': () => (
    <Frame>
      <path d="M10 25 H49 M43 19 L49 25 L43 31" {...LINE} />
      <path d="M54 39 H15 M21 33 L15 39 L21 45" {...LINE} />
    </Frame>
  ),

  // 循环标：球形循环（全球回收）
  'recycle-globe': () => (
    <Frame>
      <circle cx="32" cy="32" r="23" {...LINE} />
      <path d="M9 32 H55 M32 9 C20 20 20 44 32 55 M32 9 C44 20 44 44 32 55" {...LINE} strokeWidth={2.2} />
      <RecycleLoop transform="translate(18 19) scale(0.44)" />
    </Frame>
  ),

  // 禁止随生活垃圾丢弃（外层叠加红色禁止斜杠）
  'no-general-waste': () => (
    <Frame>
      <Bin />
    </Frame>
  ),

  // 禁止丢入垃圾桶：普通垃圾桶桶身打叉
  'no-waste-bin': () => (
    <Frame>
      <Bin>
        <path d="M22 29 L42 47 M42 29 L22 47" {...LINE} strokeWidth={4} />
      </Bin>
    </Frame>
  ),

  // 禁止丢入垃圾桶：叠加标准禁令圆标
  'no-bin-prohibited': () => (
    <Frame>
      <Bin />
      <circle cx="32" cy="32" r="20" {...LINE} strokeWidth={3.5} />
      <path d="M18 46 L46 18" {...LINE} strokeWidth={4} />
    </Frame>
  ),

  // 禁止投入回收桶：回收垃圾桶叠加红色禁止斜杠
  'no-recycle-bin': () => (
    <Frame>
      <Bin>
        <RecycleLoop transform="translate(16 21) scale(0.5)" />
      </Bin>
    </Frame>
  ),

  // 禁止丢弃（带轮垃圾桶 + 贯穿大叉，对应国际通用 crossed-out wheeled bin）
  'no-wheeled-bin': () => (
    <Frame viewBox="5 5 54 54">
      <Bin wheels>
        <path d="M22 28 L42 42 M42 28 L22 42" {...LINE} />
      </Bin>
      <BigCross inset={9} width={3.4} />
    </Frame>
  ),

  // 禁止乱扔：垃圾桶 + 随手丢弃的动作被叉掉
  'no-littering': () => (
    <Frame>
      <Bin />
      <path d="M43 10 C48 12 50 16 48 21 M40 8 L46 8" {...LINE} strokeWidth={2.6} />
      <BigCross inset={13} width={3.4} />
    </Frame>
  ),

  // 禁止投入：开盖垃圾桶 + 大叉
  'no-bin-open': () => (
    <Frame>
      <path d="M14 22 H50 L46 54 H18 Z" {...LINE} />
      <path d="M11 22 H53" {...LINE} />
      <path d="M14 22 L20 12 H46 L50 22" {...LINE} />
      <BigCross inset={12} width={3.2} />
    </Frame>
  ),

  // 禁止倒入：倒置容器 + 大叉
  'no-dumping': () => (
    <Frame>
      <path d="M18 16 H44 V38 A13 13 0 0 1 18 38 Z" {...LINE} />
      <path d="M44 22 H52 V36" {...LINE} />
      <path d="M24 48 H40 M32 42 V54" {...LINE} />
      <BigCross inset={10} width={3.2} />
    </Frame>
  ),

  // 含重金属：桶身标注 Cd / Hg / Pb
  'heavy-metal': () => (
    <Frame>
      <Bin>
        <text
          x="32"
          y="45"
          textAnchor="middle"
          fontFamily="Arial, Helvetica, sans-serif"
          fontSize="15"
          fontWeight="700"
          fill="currentColor"
          stroke="none"
        >
          Cd
        </text>
      </Bin>
    </Frame>
  ),

  // 远离火源：篝火（外层叠加红色禁止斜杠）
  'no-fire': () => (
    <Frame viewBox="7 2 52 52">
      <Campfire />
    </Frame>
  ),

  // 远离火源：篝火 + 标准禁令圆圈（自绘红杠，不依赖栅格化叠加）
  'no-fire-double': () => (
    <Frame viewBox="6 6 52 52">
      <Campfire transform="translate(5 5) scale(0.76)" />
      <circle cx="32" cy="32" r="25" stroke="#c04a2f" strokeWidth="3.6" fill="none" />
      <path d="M15 49 L49 15" stroke="#c04a2f" strokeWidth="3.6" strokeLinecap="round" />
    </Frame>
  ),

  // 高温警告：篝火 + 底部热度线
  'fire-heat-warning': () => (
    <Frame>
      <Campfire transform="translate(4 -4) scale(0.86)" />
      <path d="M9 53 H55 M15 57 H49" {...LINE} strokeWidth={2.2} />
    </Frame>
  ),

  // 禁止明火：篝火 + 自绘禁令斜杠
  'no-open-flame': () => (
    <Frame>
      <Campfire transform="translate(-1 0) scale(0.82)" />
      <path d="M11 11 L53 53" stroke="#c04a2f" strokeWidth="4" strokeLinecap="round" />
    </Frame>
  ),

  // 禁止拆解：实心螺丝刀（斜置）缩进红圈内，红圈与斜杠由 IconGlyph 叠加
  'no-disassemble': () => (
    <Frame>
      <g {...INSET}>
        <g transform="rotate(45 32 32)">
          <rect x="22" y="34" width="20" height="24" rx="6" fill="currentColor" />
          <path d="M27 43 H37 M27 50 H37" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <rect x="28.6" y="14" width="6.8" height="21" fill="currentColor" />
          <rect x="25.5" y="6" width="13" height="9" rx="1.5" fill="currentColor" />
        </g>
      </g>
    </Frame>
  ),

  // 禁止挤压：上下压板夹住中间物体（外层叠加红色禁止斜杠）
  'no-crush': () => (
    <Frame>
      <g {...INSET}>
        <path d="M32 10 V22 M26 16 L32 22 L38 16" {...LINE} />
        <rect x="18" y="26" width="28" height="14" rx="3" {...LINE} />
        <path d="M32 54 V42 M26 48 L32 42 L38 48" {...LINE} />
      </g>
    </Frame>
  ),

  // 保持干燥（ISO 7000-1249 造型）：实心伞面 + 伞柄 + 两滴水
  'keep-dry': () => (
    <Frame viewBox="4 4 56 56">
      <path d="M8 34 A24 24 0 0 1 56 34 L52 30.5 L48 34 L44 30.5 L40 34 L36 30.5 L32 34 L28 30.5 L24 34 L20 30.5 L16 34 L12 30.5 Z" fill="currentColor" />
      <path d="M32 34 V49 a5 5 0 0 1 -10 0" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M45 44 c2.6 3.4 4 5 4 7.2 a4 4 0 0 1 -8 0 c0-2.2 1.4-3.8 4-7.2 z" fill="currentColor" />
    </Frame>
  ),

  // 向上放置：双箭头 + 底线
  'this-way-up': () => (
    <Frame>
      <path d="M20 52 V16 M12 24 L20 16 L28 24" {...LINE} />
      <path d="M44 52 V16 M36 24 L44 16 L52 24" {...LINE} />
      <path d="M8 56 H56" {...LINE} />
    </Frame>
  ),

  // 电击危险：警示三角 + 闪电
  electrical: () => (
    <Frame>
      <path d="M32 8 L59 55 H5 Z" {...LINE} />
      <path
        d="M35 26 L25 41 h7 l-3 11 l11 -16 h-7 l3 -10 z"
        fill="currentColor"
        stroke="none"
      />
    </Frame>
  ),

  // ---------- 电池行业通用符号（自绘线稿；禁止类由 IconGlyph 叠加红色禁止斜杠） ----------

  // 注意极性：电池本体 + 大号正负极标记
  'observe-polarity': () => (
    <Frame>
      <rect x="6" y="22" width="44" height="20" rx="3" {...LINE} />
      <rect x="50" y="28" width="8" height="8" rx="1.5" {...LINE} strokeWidth={2.4} />
      <path d="M17 28 V36 M13 32 H21 M33 32 H41" {...LINE} strokeWidth={3.2} />
    </Frame>
  ),

  // 禁止充电（不可充电）：电池 + 正在插入的插头
  'no-charge': () => (
    <Frame>
      <g {...INSET}>
        <rect x="5" y="27" width="27" height="15" rx="2.5" {...LINE} />
        <rect x="32" y="30.5" width="4" height="8" rx="1" {...LINE} strokeWidth={2.2} />
        <path d="M38 30.5 H43 M38 38.5 H43" {...LINE} strokeWidth={2.4} />
        <rect x="43" y="26" width="8" height="17" rx="2.5" {...LINE} />
        <path d="M51 32 C58 30 58 20 50 14 C44 10 40 14 42 19" {...LINE} strokeWidth={2.4} />
        <path d="M13 23 V20 M20 23 V20 M27 23 V20" {...LINE} strokeWidth={2} />
      </g>
    </Frame>
  ),

  // 使用指定充电器：实心电池 + 插头 + 线缆（无禁止标识）
  'use-specified-charger': () => (
    <Frame viewBox="5 7 52 48">
      <rect x="6" y="36" width="30" height="18" rx="3" fill="currentColor" />
      <rect x="36" y="40" width="5" height="10" rx="1.5" fill="currentColor" />
      <path d="M13 41 V49 M9.5 45 H16.5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d="M26 45 H32" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d="M49 28 C49 36 40 33 34 36" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
      <rect x="42" y="16" width="14" height="13" rx="3" fill="currentColor" />
      <path d="M46 16 V9 M52 16 V9" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
    </Frame>
  ),

  // 禁止短路：实心电池被导线短接 + 电火花，缩进红圈内（红圈与斜杠由 IconGlyph 叠加）
  'no-short': () => (
    <Frame>
      <g {...INSET}>
        <rect x="8" y="34" width="48" height="20" rx="3" fill="currentColor" />
        <path d="M18 41 V47 M14.5 44 H21.5" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
        <path d="M40 44 H48" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
        <path d="M13 34 V27 H51 V34" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinejoin="round" />
        <path d="M34 6 L27 17 h5 l-2 9 l9 -12 h-5 l3 -8 z" fill="currentColor" />
      </g>
    </Frame>
  ),

  // 禁止金属物接触端子：电池 + 钥匙
  'no-metal-contact': () => (
    <Frame>
      <g {...INSET}>
        <rect x="5" y="28" width="30" height="17" rx="2.5" {...LINE} />
        <rect x="35" y="32" width="4" height="9" rx="1" {...LINE} strokeWidth={2.2} />
        <path d="M12 34 V39 M9.5 36.5 H14.5 M24 36.5 H30" {...LINE} strokeWidth={2.2} />
        <circle cx="53" cy="15" r="5.5" {...LINE} />
        <path d="M49 19 L38 48" {...LINE} strokeWidth={2.6} />
        <path d="M44 32 L49 34 M41.5 39 L46.5 41" {...LINE} strokeWidth={2.4} />
      </g>
    </Frame>
  ),

  // 禁止跌落 / 剧烈冲击：倾斜下落的电池 + 向下箭头 + 地面
  'no-drop': () => (
    <Frame>
      <g {...INSET}>
        <g transform="rotate(-22 32 33)">
          <rect x="17" y="25" width="28" height="16" rx="3" {...LINE} />
          <rect x="45" y="29.5" width="5" height="7" rx="1" {...LINE} strokeWidth={2.2} />
        </g>
        <path d="M52 10 V21 M47 16 L52 21 L57 16" {...LINE} strokeWidth={2.4} />
        <path d="M9 54 H55" {...LINE} strokeWidth={2.6} />
      </g>
    </Frame>
  ),

  // 避免阳光直射：实心太阳（圆盘 + 粗光线），缩进红圈内
  'no-sun': () => (
    <Frame>
      <g {...INSET}>
        <circle cx="32" cy="32" r="13" fill="currentColor" />
        <path d="M32 6 V14 M32 50 V58 M6 32 H14 M50 32 H58 M13.6 13.6 L19.3 19.3 M44.7 44.7 L50.4 50.4 M50.4 13.6 L44.7 19.3 M19.3 44.7 L13.6 50.4" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" fill="none" />
      </g>
    </Frame>
  ),

  // 禁止浸水：实心水滴 + 水面波纹，缩进红圈内
  'no-water': () => (
    <Frame>
      <g {...INSET}>
        <path d="M32 5 C39 15 44 20.5 44 27.5 A12 12 0 0 1 20 27.5 C20 20.5 25 15 32 5 Z" fill="currentColor" />
        <path d="M10 47 q5.5 -5 11 0 q5.5 5 11 0 q5.5 -5 11 0 q5.5 5 11 0 M16 57 q4.5 -4 9 0 q4.5 4 9 0 q4.5 -4 9 0 q4.5 4 9 0" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
      </g>
    </Frame>
  ),

  // 阴凉存放（ISO 7000-2602 造型）：实心雪花
  'keep-cool': () => (
    <Frame viewBox="4 4 56 56">
      <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
        <path d="M32 7 V57 M10.3 19.5 L53.7 44.5 M10.3 44.5 L53.7 19.5" />
        <path d="M25 13 L32 19 L39 13 M25 51 L32 45 L39 51 M13 28 L21.3 27.6 L18 20 M51 36 L42.7 36.4 L46 44 M13 36 L21.3 36.4 L18 44 M51 28 L42.7 27.6 L46 20" />
      </g>
    </Frame>
  ),

  // 使用前阅读说明书：实心手册（折角）+ 白色文字行（viewBox 收紧到手册外沿）
  'read-manual': () => (
    <Frame viewBox="10 10 44 44">
      <path d="M10 10 H40 L54 24 V54 H10 Z" fill="currentColor" />
      <path d="M40 10 L54 24 H40 Z" fill="#fff" />
      <path d="M40 10 L54 24" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" fill="none" />
      <rect x="18" y="30" width="28" height="4" rx="2" fill="#fff" />
      <rect x="18" y="38" width="28" height="4" rx="2" fill="#fff" />
      <rect x="18" y="46" width="18" height="4" rx="2" fill="#fff" />
    </Frame>
  ),

  // 废旧电池交回回收点：电池 + 循环箭头
  'battery-recycle': () => (
    <Frame>
      <rect x="14" y="36" width="30" height="16" rx="3" {...LINE} />
      <rect x="44" y="40.5" width="5" height="7" rx="1" {...LINE} strokeWidth={2.2} />
      <path d="M21 41 V47 M18 44 H24 M33 44 H39" {...LINE} strokeWidth={2.2} />
      <path d="M18 26 A15 9 0 0 1 46 26" {...LINE} strokeWidth={2.4} />
      <polygon points="47.5,20.5 49.5,27.5 42.5,25.5" fill="currentColor" stroke="none" />
    </Frame>
  ),

  // 禁止与金属/导电物混放：电池 + 回形针
  'no-mix-metal': () => (
    <Frame>
      <g {...INSET}>
        <rect x="5" y="37" width="30" height="17" rx="2.5" {...LINE} />
        <rect x="35" y="41" width="4" height="9" rx="1" {...LINE} strokeWidth={2.2} />
        <path d="M12 43 V48 M9.5 45.5 H14.5 M24 45.5 H30" {...LINE} strokeWidth={2.2} />
        <path d="M27 8 H51 a6 6 0 0 1 0 12 H33 a3.5 3.5 0 0 1 0 -7 H47" {...LINE} strokeWidth={2.4} />
      </g>
    </Frame>
  ),

  // ---------- 认证与标准（没有官方统一图稿的，用自绘的黑色实心图标代表） ----------

  // EU 2023/1542 欧盟电池法规：实心电池 + 上方欧盟星环
  'eu-battery': () => (
    <Frame viewBox="3 1 58 58">
      {[-72, -36, 0, 36, 72].map((angle) => {
        const rad = (angle * Math.PI) / 180;
        return <Star key={angle} cx={32 + 17 * Math.sin(rad)} cy={23 - 17 * Math.cos(rad)} outer={3.7} />;
      })}
      <rect x="10" y="34" width="40" height="20" rx="3.5" fill="currentColor" />
      <rect x="50" y="39" width="6" height="10" rx="1.5" fill="currentColor" />
      <path d="M19 40 V48 M15.5 44 H22.5 M37 44 H45" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
    </Frame>
  ),

  // GB 国标（GB 31241 等）：实心圆形 + 白色 GB
  gb: () => (
    <Frame viewBox="4 4 56 56">
      <circle cx="32" cy="32" r="26" fill="currentColor" />
      <text x="32" y="39.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="22" fontWeight="700" fill="#fff" stroke="none">GB</text>
    </Frame>
  ),

  // MSDS 化学品安全技术说明书：实心说明书（折角）+ 危害警示菱形
  msds: () => (
    <Frame viewBox="8 8 48 48">
      <path d="M8 8 H38 L56 26 V56 H8 Z" fill="currentColor" />
      <path d="M38 8 L56 26 H38 Z" fill="#fff" />
      <path d="M38 8 L56 26" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" fill="none" />
      <rect x="15" y="17" width="16" height="4" rx="2" fill="#fff" />
      <rect x="15" y="48" width="34" height="4" rx="2" fill="#fff" />
      <g transform="translate(32 34) rotate(45)">
        <rect x="-9" y="-9" width="18" height="18" rx="2" fill="currentColor" stroke="#fff" strokeWidth="2.5" />
      </g>
      <rect x="30.2" y="27.5" width="3.6" height="8" rx="1.8" fill="#fff" />
      <circle cx="32" cy="39.2" r="1.9" fill="#fff" />
    </Frame>
  ),
};
