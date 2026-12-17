import { describe, it, expect } from 'vitest'
import { encodeCompany } from '../../src/store/builderEncoding.js'
import { isShareCode, scriptJson, ENCODED_MAX } from '../../functions/lib/share.js'
import { onRequestPost } from '../../functions/api/s/index.js'
import { onRequestGet } from '../../functions/s/[code].js'

const slot = (type, weapon1, extra = {}) => ({
  type, weapon1, weapon2: null, consumable: null, climbing: null, ip: [], isCaptain: false, notes: [], ...extra,
})
const company = (extra = {}) => ({
  mark: '', companyName: 'The <Hollow> Watch & Co', ipLimit: 3,
  slots: [slot('Fighter', 'Light Weapon', { isCaptain: true, customName: 'Aldric "the Tall"', notes: [{ title: 'Oath', body: '</script> ünïcode \u2028 note' }] }), slot('Scout', 'Bow')],
  ...extra,
})

// A stand-in for D1: one table of short links, keyed by code
function fakeDb(rows = {}) {
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('WHERE encoded = ?')) {
                const code = Object.keys(rows).find(c => rows[c] === args[0])
                return code ? { code } : null
              }
              return args[0] in rows ? { encoded: rows[args[0]] } : null
            },
            async run() {
              const [code, encoded] = args
              if (code in rows) return { meta: { changes: 0 } }
              rows[code] = encoded
              return { meta: { changes: 1 } }
            },
          }
        },
      }
    },
  }
}

const post = (db, body) => onRequestPost({
  env: { DB: db },
  request: new Request('https://example.test/api/s', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }),
})
const open = (db, code) => onRequestGet({ env: { DB: db }, params: { code }, request: new Request(`https://example.test/s/${code}`) })

describe('short share links', () => {
  it('accepts what the builder produces, standard and campaign', () => {
    expect(isShareCode(encodeCompany(company()))).toBe(true)
    expect(isShareCode(encodeCompany(company({ companyMode: 'campaign', campaignGame: 3 })))).toBe(true)
  })

  it('refuses anything that is not a share code', () => {
    for (const bad of ['</script><script>alert(1)</script>', 'abc def', 'abc"def', '<b>', 'v2c_x_abc', '', null, 42, ['abc'], 'a'.repeat(ENCODED_MAX + 1)]) {
      expect(isShareCode(bad)).toBe(false)
    }
  })

  it('stores a real code and hands back a link', async () => {
    const db = fakeDb()
    const encoded = encodeCompany(company())
    const res = await post(db, { encoded })
    expect(res.status).toBe(200)
    const { code, url } = await res.json()
    expect(url).toBe(`https://example.test/s/${code}`)
    expect(db.rows[code]).toBe(encoded)
  })

  it('stores nothing that is not a share code', async () => {
    const db = fakeDb()
    expect((await post(db, { encoded: '</script><script>alert(document.domain)</script>' })).status).toBe(400)
    expect((await post(db, { encoded: 'A'.repeat(ENCODED_MAX + 1) })).status).toBe(413)
    expect((await post(db, { encoded: ['abc'] })).status).toBe(400)
    expect((await post(db, 'null')).status).toBe(400)
    expect((await post(db, '{')).status).toBe(400)
    expect(db.rows).toEqual({})
  })

  it('a stored value cannot end the script block of the hand-off page', async () => {
    // rows written before the check existed are served as they are, so the page escapes them
    const evil = '</script><script>alert(document.domain)</script><!-- \u2028 & "quoted"'
    const res = await open(fakeDb({ abc1234: evil }), 'abc1234')
    const html = await res.text()
    expect(html.match(/<\/script>/g)).toHaveLength(1) // only the page's own closing tag
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('<!--')
    expect(html).not.toContain('\u2028')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    // and the script still hands over exactly the stored string
    const literal = html.match(/setItem\('__pendingShare',(".*?")\)\}catch/)[1]
    expect(JSON.parse(literal)).toBe(evil)
  })

  it('a real code reaches the app unchanged', async () => {
    const encoded = encodeCompany(company())
    const html = await (await open(fakeDb({ abc1234: encoded }), 'abc1234')).text()
    expect(html).toContain(`setItem('__pendingShare',${JSON.stringify(encoded)})`)
  })

  it('escapes every character that matters inside a script', () => {
    expect(scriptJson('<>&\u2028\u2029')).toBe('"\\u003c\\u003e\\u0026\\u2028\\u2029"')
    expect(JSON.parse(scriptJson('a<b>c&d'))).toBe('a<b>c&d')
  })

  it('an unknown code is a 404', async () => {
    expect((await open(fakeDb(), 'nope')).status).toBe(404)
  })
})
