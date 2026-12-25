import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import interExt from '@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2?url';
import litLatin from '@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url';
import litExt from '@fontsource-variable/literata/files/literata-latin-ext-wght-normal.woff2?url';
import litLatinI from '@fontsource-variable/literata/files/literata-latin-wght-italic.woff2?url';
import litExtI from '@fontsource-variable/literata/files/literata-latin-ext-wght-italic.woff2?url';

// Self-hosted fonts (no third-party requests; available offline). Only the Latin and
// Latin Extended subsets are bundled – the latter carries ą č ę ė į š ų ū ž.
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

const abs = (u: string) => new URL(u, document.baseURI).href;
const face = (family: string, url: string, range: string, style = 'normal', weight = '200 900') =>
  `@font-face{font-family:'${family}';font-style:${style};font-display:swap;font-weight:${weight};src:url(${abs(url)}) format('woff2');unicode-range:${range}}`;

export const literataCss = () =>
  face('Literata Variable', litLatin, LATIN) +
  face('Literata Variable', litExt, EXT) +
  face('Literata Variable', litLatinI, LATIN, 'italic') +
  face('Literata Variable', litExtI, EXT, 'italic');

export function installFonts() {
  const style = document.createElement('style');
  style.textContent = face('Inter Variable', interLatin, LATIN, 'normal', '100 900') + face('Inter Variable', interExt, EXT, 'normal', '100 900') + literataCss();
  document.head.appendChild(style);
}
