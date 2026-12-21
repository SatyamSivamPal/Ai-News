import { describe, expect, it } from 'vitest'
import { canonicalUrl, plainText, storyId, titleText } from '../../server/pipeline/clean.ts'

describe('plainText', () => {
  it('strips tags, decodes entities and drops scripts', () => {
    expect(plainText('<p>A &amp; B</p><script>x()</script>')).toBe('A & B')
  })
  it('returns null for blank or missing input', () => {
    expect(plainText('  ')).toBeNull()
    expect(plainText(undefined)).toBeNull()
    expect(plainText('<p></p><style>a{}</style>')).toBeNull()
  })
  it('separates blocks and br with a space but not inline tags', () => {
    expect(plainText('<p>A</p><p>B</p>')).toBe('A B')
    expect(plainText('A<br>B<br/>C')).toBe('A B C')
    expect(plainText('<b>Open</b>AI')).toBe('OpenAI')
  })
  it('drops style and script contents, any case, with attributes', () => {
    expect(plainText('a<STYLE type="x">p{color:red}</STYLE>b<script src="x">if (a<b) {}</script>c')).toBe('abc')
  })
  it('keeps text such as a < b and collapses whitespace', () => {
    expect(plainText('if a < b  then\n\n c')).toBe('if a < b then c')
    expect(plainText('1 <2 and 3> 2')).toBe('1 <2 and 3> 2')
  })
  it('finds script and style ends after characters that change length when lowercased', () => {
    const dotted = '\u0130'.repeat(300)
    expect(plainText(`${dotted}<script>LEAK</script>ok`, 1000)).toBe(`${dotted}ok`)
    expect(plainText(`${dotted}<STYLE>LEAK</STYLE>ok`, 1000)).toBe(`${dotted}ok`)
    expect(plainText(`${dotted}<script>a</script>b<script>c</SCRIPT>d`, 1000)).toBe(`${dotted}bd`)
  })
  it('removes comments', () => {
    expect(plainText('a<!-- hidden <b> -->b')).toBe('ab')
  })
  it('cuts long text at a word boundary and ends with an ellipsis', () => {
    const out = plainText('word '.repeat(100), 20)!
    expect(out.length).toBeLessThanOrEqual(20)
    expect(out.endsWith('…')).toBe(true)
    expect(out).toBe('word word word word…')
    expect(plainText('word '.repeat(100))!.length).toBeLessThanOrEqual(220)
  })
  it('hard cuts a single very long word', () => {
    const out = plainText('x'.repeat(500), 30)!
    expect(out).toBe('x'.repeat(29) + '…')
  })
  it('keeps text that fits exactly', () => {
    expect(plainText('abcde', 5)).toBe('abcde')
  })
  it('does not split a surrogate pair', () => {
    const out = plainText('😀'.repeat(50), 10)!
    expect(out.length).toBeLessThanOrEqual(10)
    expect(out).not.toMatch(/[\ud800-\udbff]…$/)
  })
  it('runs in linear time on hostile input', () => {
    const inputs = [
      '<a '.repeat(1_000_000),
      '<script>'.repeat(500_000),
      '<!--'.repeat(500_000),
      '<'.repeat(2_000_000),
      '&amp;'.repeat(1_000_000),
      '<p>x</p>'.repeat(500_000),
      '<script>a</script >'.repeat(300_000),
    ]
    const start = performance.now()
    for (const input of inputs) plainText(input)
    expect(performance.now() - start).toBeLessThan(3000)
  })
})

describe('titleText', () => {
  it('strips known inline tags only', () => {
    expect(titleText('Why Vec<T> is fast')).toBe('Why Vec<T> is fast')
    expect(titleText('<b>Open</b>AI <i>ships</i> <a href="x">it</a>')).toBe('OpenAI ships it')
    expect(titleText('A<br>B')).toBe('A B')
    expect(titleText('Use <img src=x> and <b')).toBe('Use <img src=x> and <b')
  })
  it('collapses whitespace and does not decode entities', () => {
    expect(titleText('  a \n b &amp; c ')).toBe('a b &amp; c')
  })
  it('is linear on repeated unclosed tags', () => {
    const start = performance.now()
    titleText('<b '.repeat(1_000_000))
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('canonicalUrl', () => {
  it('normalises host, tracking, fragment and slash', () => {
    expect(canonicalUrl('https://www.x.com/a/?utm_source=t&id=2#top')).toBe('https://x.com/a?id=2')
    expect(canonicalUrl('HTTPS://WWW.X.COM:443/a/')).toBe('https://x.com/a')
    expect(canonicalUrl('http://x.com:80/a')).toBe('https://x.com/a')
    expect(canonicalUrl('https://x.com/')).toBe('https://x.com')
  })
  it('treats http and https as the same', () => {
    expect(canonicalUrl('http://x.com/a')).toBe(canonicalUrl('https://x.com/a'))
  })
  it('drops all tracking parameters and sorts the rest', () => {
    expect(
      canonicalUrl('https://x.com/p?z=1&fbclid=a&gclid=b&mc_cid=c&mc_eid=d&igshid=e&ref_src=f&utm_medium=g&a=2&UTM_x=1'),
    ).toBe('https://x.com/p?a=2&z=1')
  })
  it('keeps meaningful parameters and non-default ports', () => {
    expect(canonicalUrl('https://x.com:8080/watch?v=1&id=2')).toBe('https://x.com:8080/watch?id=2&v=1')
  })
  it('returns unparseable input trimmed', () => {
    expect(canonicalUrl('  not a url ')).toBe('not a url')
  })
})

describe('storyId', () => {
  it('is 16 hex characters and equal for equivalent urls', () => {
    const id = storyId('https://www.x.com/a/?utm_source=t')
    expect(id).toMatch(/^[0-9a-f]{16}$/)
    expect(id).toBe(storyId('http://x.com/a'))
    expect(id).not.toBe(storyId('https://x.com/b'))
  })
})
