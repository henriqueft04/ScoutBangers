/**
 * Parses the Cancioneiro Doc's HTML export into lyrics. No imports, so a
 * plain `node` run can test it against a downloaded export.
 */

export interface ParsedLyrics {
  songs: Record<string, string>
  /**
   * The same songs with their chords kept, only for songs that have any.
   * Each chord run is wrapped as CHORD_OPEN + its Doc colour (6 hex
   * digits) + text + CHORD_CLOSE; lines keep their leading spaces so
   * chords stay over the syllables they belong to.
   */
  chords: Record<string, string>
  anchors: Record<string, string>
  titles: string[]
}

/** Private-use characters marking a chord run in `chords` text. */
export const CHORD_OPEN = "\uE000"
export const CHORD_CLOSE = "\uE001"

export function normalizeTitle(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á",
  Aacute: "Á",
  agrave: "à",
  Agrave: "À",
  acirc: "â",
  Acirc: "Â",
  atilde: "ã",
  Atilde: "Ã",
  auml: "ä",
  Auml: "Ä",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  Egrave: "È",
  ecirc: "ê",
  Ecirc: "Ê",
  euml: "ë",
  Euml: "Ë",
  iacute: "í",
  Iacute: "Í",
  igrave: "ì",
  Igrave: "Ì",
  icirc: "î",
  Icirc: "Î",
  iuml: "ï",
  Iuml: "Ï",
  oacute: "ó",
  Oacute: "Ó",
  ograve: "ò",
  Ograve: "Ò",
  ocirc: "ô",
  Ocirc: "Ô",
  otilde: "õ",
  Otilde: "Õ",
  ouml: "ö",
  Ouml: "Ö",
  uacute: "ú",
  Uacute: "Ú",
  ugrave: "ù",
  Ugrave: "Ù",
  ucirc: "û",
  Ucirc: "Û",
  uuml: "ü",
  Uuml: "Ü",
  ccedil: "ç",
  Ccedil: "Ç",
  ntilde: "ñ",
  Ntilde: "Ñ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  deg: "°",
  ordf: "ª",
  ordm: "º",
  iexcl: "¡",
  iquest: "¿",
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCharCode(parseInt(n, 16))
    )
    .replace(/&([a-zA-Z]+);/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name)
        ? NAMED_ENTITIES[name]!
        : match
    )
}

/** The Cancioneiro writes chords in these colours, and nothing else. */
const CHORD_COLORS = new Set(["#0ba6b8", "#3c9dd5"])

/**
 * Styles by class. The Drive API export writes styles inline, the public
 * "export as HTML" puts them in CSS classes; read both so the parser
 * doesn't depend on which one it got.
 */
interface StyleIndex {
  color: Map<string, string>
  bold: Set<string>
}

function buildStyleIndex(html: string): StyleIndex {
  const color = new Map<string, string>()
  const bold = new Set<string>()
  const css = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? ""
  const re = /\.([\w-]+)\{([^}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(css)) !== null) {
    const rules = m[2]!
    const c = /(?:^|;)\s*color\s*:\s*(#[0-9a-f]{6})/i.exec(rules)
    if (c) color.set(m[1]!, c[1]!.toLowerCase())
    if (/font-weight\s*:\s*(7\d\d|800|900|bold)/i.test(rules)) bold.add(m[1]!)
  }
  return { color, bold }
}

/** The chord colour of an element from its attributes, if it is one. */
function chordColor(attrs: string, index: StyleIndex): string | null {
  // Not "background-color": Drive writes that first, as #ffffff.
  const inline = /(?<![-\w])color\s*:\s*(#[0-9a-f]{6})/i
    .exec(attrs)?.[1]
    ?.toLowerCase()
  if (inline && CHORD_COLORS.has(inline)) return inline
  const classes = /class\s*=\s*"([^"]*)"/i.exec(attrs)?.[1]?.split(/\s+/) ?? []
  for (const name of classes) {
    const c = index.color.get(name)
    if (c && CHORD_COLORS.has(c)) return c
  }
  return null
}

function isBold(html: string, index: StyleIndex): boolean {
  if (/font-weight\s*:\s*(7\d\d|800|900|bold)/i.test(html)) return true
  const re = /class\s*=\s*"([^"]*)"/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (m[1]!.split(/\s+/).some((name) => index.bold.has(name))) return true
  }
  return false
}

const SPAN_RE = /<(span|font)([^>]*)>([\s\S]*?)<\/\1>/gi

/** Lyrics only: chord runs removed. */
function stripChordSpans(html: string, index: StyleIndex): string {
  return html.replace(SPAN_RE, (whole, _tag, attrs: string) =>
    chordColor(attrs, index) ? "" : whole
  )
}

/** Chord runs wrapped in markers carrying their colour. */
function markChordSpans(html: string, index: StyleIndex): string {
  return html.replace(SPAN_RE, (whole, _tag, attrs: string, inner: string) => {
    const color = chordColor(attrs, index)
    if (!color) return whole
    // A run of spaces in chord colour is just spacing.
    if (!decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim()) return inner
    return `${CHORD_OPEN}${color.slice(1)}${inner}${CHORD_CLOSE}`
  })
}

function htmlToLines(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<\s*br\s*\/?\s*>/gi, "\n")
      .replace(/<\s*\/p\s*>/gi, "\n")
      .replace(/<\s*\/li\s*>/gi, "\n")
      .replace(/<\s*\/div\s*>/gi, "\n")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, "")
  )
    .split("\n")
    .map((line) => line.replace(/\s+$/g, ""))
    .join("\n")
}

function htmlBlockToText(html: string, index: StyleIndex): string {
  return htmlToLines(stripChordSpans(html, index)).trim()
}

/** Like htmlBlockToText, but chords kept and leading spaces preserved. */
function htmlBlockToChordText(html: string, index: StyleIndex): string {
  let text = htmlToLines(markChordSpans(html, index)).replace(/^\n+|\n+$/g, "")
  // Touching runs in the same colour are one chord run.
  const touching = /(\uE000([0-9a-f]{6})[^\uE001]*)\uE001\uE000\2/
  while (touching.test(text)) text = text.replace(touching, "$1")
  return text
}

const CHORD_TOKEN_RE =
  /^[A-G][#b]?(?:m|maj|min|sus|aug|dim|MAJ|MIN)?\d{0,2}(?:sus[24]|add\d{1,2})?(?:\/[A-G][#b]?)?$/

function isChordOnlyLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(trimmed)) return false
  const tokens = trimmed.split(/\s+/)
  if (tokens.length === 0) return false
  return tokens.every((token) => CHORD_TOKEN_RE.test(token))
}

interface Paragraph {
  text: string
  chordText: string
  bold: boolean
}

function bodyParagraphs(html: string, index: StyleIndex): Paragraph[] {
  const out: Paragraph[] = []
  const re = /<p[^>]*>([\s\S]*?)<\/p>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    const inner = m[1] ?? ""
    const chordText = htmlBlockToChordText(inner, index)
    if (!chordText.trim()) continue
    out.push({
      text: htmlBlockToText(inner, index),
      chordText,
      bold: isBold(inner, index),
    })
  }
  return out
}

/** Lyrics text, and the chord version when the song has chords. */
function bodyToTexts(
  html: string,
  index: StyleIndex
): { text: string; chords: string | null } {
  const paras = bodyParagraphs(html, index)
  const lines: string[] = []
  const chordLines: string[] = []
  let lastBold: boolean | null = null
  let lastChordBold: boolean | null = null
  let hasChords = false
  for (const p of paras) {
    // Chord view: every paragraph, chords included.
    if (p.chordText.includes(CHORD_OPEN)) hasChords = true
    const lyricLine = p.text.length > 0 && !isChordOnlyLine(p.text)
    if (lyricLine) {
      if (lastChordBold !== null && p.bold !== lastChordBold)
        chordLines.push("")
      lastChordBold = p.bold
    }
    chordLines.push(p.chordText)

    if (!lyricLine) continue
    if (lastBold !== null && p.bold !== lastBold) lines.push("")
    lines.push(p.text)
    lastBold = p.bold
  }
  const tidy = (all: string[]) =>
    all
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/^\n+|\s+$/g, "")
  return { text: tidy(lines), chords: hasChords ? tidy(chordLines) : null }
}

interface HeadingMatch {
  level: number
  title: string
  anchor: string | null
  start: number
  end: number
}

function findHeadings(html: string, index: StyleIndex): HeadingMatch[] {
  const out: HeadingMatch[] = []
  const re = /<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    const inner = m[2] ?? ""
    const anchorMatch = /<a\s+[^>]*id\s*=\s*"_([^"]+)"/i.exec(inner)
    out.push({
      level: parseInt(m[1]!.slice(1), 10),
      title: htmlBlockToText(inner, index),
      anchor: anchorMatch ? anchorMatch[1]! : null,
      start: m.index,
      end: m.index + m[0].length,
    })
  }
  return out
}

export function parseHtml(html: string): ParsedLyrics {
  const songs: Record<string, string> = {}
  const chords: Record<string, string> = {}
  const anchors: Record<string, string> = {}
  const titles: string[] = []
  const index = buildStyleIndex(html)
  const headings = findHeadings(html, index)

  type Section = { songLevel: 2 | 3; headings: HeadingMatch[] }
  const sections: Section[] = []
  let current: Section | null = null
  for (const h of headings) {
    if (h.level === 1) {
      if (!h.title || normalizeTitle(h.title) === "indice") {
        current = null
        continue
      }
      current = { songLevel: 2, headings: [] }
      sections.push(current)
      continue
    }
    if (!current) continue
    current.headings.push(h)
    if (h.level === 3) current.songLevel = 3
  }

  for (const section of sections) {
    for (let i = 0; i < section.headings.length; i++) {
      const h = section.headings[i]!
      if (h.level !== section.songLevel) continue
      if (!h.title) continue
      let bodyEnd = html.length
      for (let j = i + 1; j < section.headings.length; j++) {
        if (section.headings[j]!.level <= section.songLevel) {
          bodyEnd = section.headings[j]!.start
          break
        }
      }
      const allIdx = headings.indexOf(h)
      for (let k = allIdx + 1; k < headings.length; k++) {
        if (headings[k]!.level === 1) {
          bodyEnd = Math.min(bodyEnd, headings[k]!.start)
          break
        }
      }
      const { text: body, chords: withChords } = bodyToTexts(
        html.slice(h.end, bodyEnd),
        index
      )
      if (!body) continue
      const key = normalizeTitle(h.title)
      if (!key || songs[key]) continue
      songs[key] = body
      if (withChords) chords[key] = withChords
      if (h.anchor) anchors[key] = h.anchor
      titles.push(h.title)
    }
  }
  return { songs, chords, anchors, titles }
}
