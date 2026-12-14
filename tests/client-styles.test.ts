/**
 * Guards for the injected stylesheet: the floating-surface rules the plugin
 * still owns (mode popover, failure toast, keyboard focus) and the cleanup
 * card's own CSS — the shared form frame (its unavailable, read-only, save, and
 * failure lines included) and the numeric field are the harness's components
 * now, so this pins only the block the card still owns — the toggle rows, their
 * hints, and the divider.
 *
 * Source-text on purpose: jsdom applies no stylesheet, so only a real browser
 * could assert these numbers by rendering.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The prefix every class of this form carries. */
const P = '.dsh-rewind-settings-'

/** One rule: the selector and its exact declarations (`prop:value`, `;`-separated). */
const EXPECTATIONS: Readonly<Record<string, string>> = {
  [`${P}divider`]: 'border-top:1px solid var(--dsw-alias-border-l2)',
  [`${P}section`]: 'display:grid; gap:6px; padding:12px 0',
  [`${P}toggle-row`]: 'display:flex; align-items:flex-start; justify-content:space-between; gap:16px; font-size:13px; line-height:1.5; color:var(--dsw-alias-label-primary)',
  [`${P}toggle-label`]: 'flex:1; min-width:0',
  [`${P}hint`]: 'margin:0; font-size:12px; line-height:1.5; color:var(--dsw-alias-label-tertiary)',
}

/**
 * Parse one CSS text into `selector -> declarations`, expanding selector lists
 * and letting a later rule override an earlier one, exactly like the cascade
 * inside one stylesheet.
 * @param css - the CSS text (comments stripped).
 * @returns the declarations per selector.
 */
function parseRules(css: string): Map<string, Record<string, string>> {
  const rules = new Map<string, Record<string, string>>()
  for (const [, selectors, body] of css.replaceAll(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const props: Record<string, string> = {}
    for (const declaration of body!.split(';')) {
      const at = declaration.indexOf(':')
      if (at < 0) continue
      props[declaration.slice(0, at).trim()] = declaration.slice(at + 1).trim().replaceAll(/\s+/g, ' ')
    }
    for (const selector of selectors!.split(',')) {
      const key = selector.trim().replaceAll(/\s+/g, ' ')
      rules.set(key, { ...rules.get(key), ...props })
    }
  }
  return rules
}

/** The cleanup block of the injected stylesheet (the STYLE template literal). */
function cardRules(): Map<string, Record<string, string>> {
  const source = readFileSync(join(root, 'src/client/styles.ts'), 'utf8')
  const start = source.indexOf('/* ---- Plugin configuration form')
  expect(start, 'the card style block marker moved').toBeGreaterThan(0)
  const end = source.indexOf('`', start)
  expect(end, 'the STYLE template literal is unterminated').toBeGreaterThan(start)
  return parseRules(source.slice(start, end))
}

/** The whole injected stylesheet, for rules outside the cleanup block. */
function allRules(): Map<string, Record<string, string>> {
  const source = readFileSync(join(root, 'src/client/styles.ts'), 'utf8')
  return parseRules(source.slice(source.indexOf('`', source.indexOf('export const STYLE')) + 1))
}

describe('popover keyboard focus', () => {
  it('draws the focused row as the pointer fill and suppresses the browser ring', () => {
    // Arrow navigation moves REAL focus, so without this the UA two-tone ring
    // is painted around the filled row — in dark mode its dark half reads as a
    // residue edge. The harness Menu draws the same fill and suppresses it too.
    expect(allRules().get('.dsh-rewind-popover-option:focus-visible:not(:disabled)')).toEqual({
      background: 'var(--dsw-alias-interactive-bg-hover)',
      outline: 'none',
    })
  })

  it('does not paint the hover fill on a disabled row', () => {
    expect(allRules().get('.dsh-rewind-popover-option:hover:not(:disabled)')).toEqual({
      background: 'var(--dsw-alias-interactive-bg-hover)',
    })
  })
})

describe('the modes-step status hint', () => {
  // The "both" row's hint doubles as the probe's status line: it swaps from
  // "checking…" to the outcome while the panel is open. It must stay on ONE
  // line, otherwise the settle grows the panel and reads as a flicker.
  it('keeps exactly one line in every locale', () => {
    expect(allRules().get('.dsh-rewind-popover-option-status')).toEqual({
      'white-space': 'nowrap',
      overflow: 'hidden',
      'text-overflow': 'ellipsis',
    })
  })

  it('mutes the disabled label but not the hint that carries the reason', () => {
    const rules = allRules()
    // Dimming the whole row to 0.4 put the reason at about 2:1 contrast.
    expect(rules.get('.dsh-rewind-popover-option:disabled')).toEqual({ cursor: 'default' })
    expect(rules.get('.dsh-rewind-popover-option:disabled .dsh-rewind-popover-option-label')).toEqual({
      color: 'var(--dsw-alias-label-tertiary)',
    })
  })
})

describe('floating surfaces pair the menu fill with the shared filter', () => {
  it('never paints --dsw-specific-menu without the filter, a border, or a neutral shadow', () => {
    const rules = allRules()
    for (const selector of ['.dsh-rewind-popover', '.dsh-rewind-guard-hint']) {
      const rule = rules.get(selector)
      expect(rule, `${selector} is missing`).toBeDefined()
      expect(rule?.['background'], selector).toBe('var(--dsw-specific-menu, var(--dsw-alias-bg-layer-3))')
      expect(rule?.['backdrop-filter'], selector).toBe('var(--dsw-menu-backdrop-filter)')
      expect(rule?.['border'], selector).toBe('0')
      expect(rule?.['box-shadow'], selector).toMatch(/^var\(--dsw-elevation-/)
      expect(rule?.['isolation'], selector).toBe('isolate')
    }
  })
})

describe('per-message action button', () => {
  // The action sits in the same flex row as Copy, so it must copy the row's own
  // action chrome — 28px box (font-delta scaled), 15px glyph, tertiary resting
  // tier — and the old global overlay class must not come back.
  it('matches the official action chrome and ships no legacy overlay rule', () => {
    const rules = allRules()
    expect(rules.has('.dsh-rewind-btn')).toBe(false)
    expect(rules.get('.dsh-rewind-action')).toEqual({
      display: 'inline-flex',
      'align-items': 'center',
      'justify-content': 'center',
      width: 'calc(28px + var(--dsh-content-font-delta, 0px))',
      height: 'calc(28px + var(--dsh-content-font-delta, 0px))',
      padding: '6px',
      border: 'none',
      'border-radius': 'var(--dsw-radius-sm, 8px)',
      background: 'transparent',
      color: 'var(--dsw-alias-label-tertiary)',
      cursor: 'pointer',
    })
    expect(rules.get('.dsh-rewind-action svg')).toEqual({
      width: 'calc(15px + var(--dsh-content-font-delta, 0px))',
      height: 'calc(15px + var(--dsh-content-font-delta, 0px))',
    })
    expect(rules.get('.dsh-rewind-action:hover')).toEqual({
      background: 'var(--dsw-alias-interactive-bg-hover)',
      color: 'var(--dsw-alias-label-secondary)',
    })
  })
})

describe('card styles (the block the card still owns)', () => {
  const rules = cardRules()

  for (const [selector, declarations] of Object.entries(EXPECTATIONS)) {
    it(`${selector} keeps its pinned declarations`, () => {
      const props: Record<string, string> = {}
      for (const declaration of declarations.split(';')) {
        const at = declaration.indexOf(':')
        if (at < 0) continue
        props[declaration.slice(0, at).trim()] = declaration.slice(at + 1).trim()
      }
      expect(rules.get(selector), `${selector} is missing`).toBeDefined()
      expect(rules.get(selector)).toEqual(props)
    })
  }

  it('adds no rule this block does not pin', () => {
    // Every settings selector must be mapped above, so a new rule cannot slip in
    // unpinned (the assertion above already pins each mapped one's numbers).
    const unmapped = [...rules.keys()].filter(selector => selector.startsWith(P))
      .filter(selector => !Object.hasOwn(EXPECTATIONS, selector))
    expect(unmapped).toEqual([])
  })

  it('uses no literal colour where a design token exists', () => {
    const colourProps = ['color', 'background', 'border-color', 'border-top', 'border', 'outline', 'box-shadow']
    const suspicious: string[] = []
    for (const [selector, props] of rules) {
      if (!selector.startsWith(P)) continue
      for (const [property, value] of Object.entries(props)) {
        if (!colourProps.includes(property)) continue
        if (value.includes('#') || value.includes('rgb')) suspicious.push(`${selector} { ${property}: ${value} }`)
      }
    }
    expect(suspicious).toEqual([])
  })
})
