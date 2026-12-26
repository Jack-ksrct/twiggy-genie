// Regression checks for 320px, 390px and desktop layout rules. The in-app
// browser viewport is fixed, so these verify the responsive CSS actually
// loaded by the Next.js app rather than claiming untested viewport emulation.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import path from 'node:path'

const cssDir = path.resolve('frontend/app')
// Match the import order in layout.js, Home.js and GroupCart.js.
const sheetOrder = ['style.css', 'home.css', 'group.css']
const sheets = sheetOrder.map((name) => ({
  name,
  text: readFileSync(path.join(cssDir, name), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  ),
}))

// Collect top-level rules and @media blocks with a brace stack.
function rules(text) {
  const result = []
  const stack = []
  let buffer = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const top = stack.at(-1)
    if (char === '{') {
      const header = buffer.trim()
      buffer = ''
      const media = top?.media ?? []
      if (header.startsWith('@media')) {
        stack.push({ media: [...media, ...conditions(header)] })
      } else if (header && !header.startsWith('@')) {
        stack.push({
          media,
          selector: header
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
          body: '',
        })
      } else {
        stack.push({ media })
      }
    } else if (char === '}') {
      const done = stack.pop()
      if (done?.selector) result.push(done)
      buffer = ''
    } else if (top?.body !== undefined) {
      top.body += char
    } else {
      buffer += char
    }
  }
  return result
}

function conditions(header) {
  return [...header.matchAll(/\(([^)]+)\)/g)].map((m) => m[1].trim())
}

function applies(media, width, height) {
  return media.every((condition) => {
    const maxWidth = condition.match(/^max-width:\s*(\d+)px$/)
    if (maxWidth) return width <= Number(maxWidth[1])
    const minWidth = condition.match(/^min-width:\s*(\d+)px$/)
    if (minWidth) return width >= Number(minWidth[1])
    const maxHeight = condition.match(/^max-height:\s*(\d+)px$/)
    if (maxHeight) return height <= Number(maxHeight[1])
    const minHeight = condition.match(/^min-height:\s*(\d+)px$/)
    if (minHeight) return height >= Number(minHeight[1])
    return false
  })
}

function activeDeclarations(width, height) {
  const bySelector = new Map()
  for (const sheet of sheets)
    for (const rule of rules(sheet.text)) {
      if (!applies(rule.media, width, height)) continue
      const declarations = new Map()
      for (const part of rule.body.split(';')) {
        const colon = part.indexOf(':')
        if (colon < 0) continue
        declarations.set(
          part.slice(0, colon).trim(),
          part.slice(colon + 1).trim(),
        )
      }
      for (const selector of rule.selector) {
        const prior = bySelector.get(selector) || new Map()
        for (const [key, value] of declarations) prior.set(key, value)
        bySelector.set(selector, prior)
      }
    }
  return bySelector
}

const viewports = [
  { name: '320px phone', width: 320, height: 680 },
  { name: '390px phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 900 },
]

test('responsive breakpoints cover 320px, 390px and desktop widths', () => {
  const all = sheets.map((s) => s.text).join('\n')
  for (const query of [
    'max-width: 375px',
    'max-width: 380px',
    'max-width: 410px',
    'max-width: 510px',
  ])
    assert.match(all, new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
})

test('no active container has a fixed width or min-width wider than its viewport', () => {
  const containers = [
    'header',
    'main',
    '.homeBar',
    '.homeGrid',
    '.homeCard',
    '.recoveryDialog',
    '.groupGrid',
    '.groupFields',
    '.composer',
  ]
  for (const { name, width, height } of viewports) {
    const active = activeDeclarations(width, height)
    for (const selector of containers) {
      const style = active.get(selector)
      if (!style) continue
      for (const property of ['width', 'min-width']) {
        const value = style.get(property)
        if (!value) continue
        const fixed = value.match(/^(\d+(?:\.\d+)?)px$/)
        assert.ok(
          !fixed || Number(fixed[1]) <= width,
          `${name} ${selector} ${property}: ${value} overflows`,
        )
      }
    }
  }
})

test('compact screens use fluid widths, stacked pairs and scrollable dialogs', () => {
  for (const { name, width, height } of viewports.slice(0, 2)) {
    const active = activeDeclarations(width, height)
    assert.equal(active.get('.homeGrid')?.get('width'), 'min(92%, 455px)', name)
    assert.equal(active.get('.homePair')?.get('grid-template-columns'), '1fr', name)
    assert.equal(
      active.get('.recoveryDialog')?.get('width'),
      'min(92vw, 440px)',
      name,
    )
    assert.equal(active.get('.recoveryDialog')?.get('overflow'), 'auto', name)
    assert.match(active.get('.composer')?.get('padding-inline') || '', /^\d+px$/, name)
  }
})
