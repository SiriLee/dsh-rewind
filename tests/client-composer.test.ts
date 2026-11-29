/**
 * @vitest-environment jsdom
 *
 * Composer-refill probes (SiriLee/dsh-rewind#9). On the target line the
 * composer is a Lexical `contenteditable` div, so the withdrawn target text is
 * written through the harness `setDraft` facade when reachable, else the DOM
 * `contenteditable` fill. These cases pin `fillComposer` / `writeComposer` /
 * `composerText` on that single 0.1.2 channel.
 *
 * Compilation: typechecked by `tsconfig.client-test.json` (client surface +
 * JSX), excluded from `tsconfig.json` (host, no JSX) — see the neighbouring
 * `client-refill.test.ts` comment.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { composerText, fillComposer, writeComposer } from '../src/client/rewind-flow.ts'

/** Build the `[data-composer-input]` contenteditable div. */
function addEditable(text = '', sessionId = 's1'): HTMLElement {
  const conversation = document.createElement('div')
  conversation.setAttribute('data-conversation-session', sessionId)
  const editable = document.createElement('div')
  editable.setAttribute('data-composer-input', '')
  editable.setAttribute('contenteditable', 'true')
  editable.textContent = text
  conversation.appendChild(editable)
  document.body.appendChild(conversation)
  return editable
}

/** Make sure `document.execCommand` exists (jsdom may omit it) and return `ok`. */
function mockExecCommand(ok: boolean) {
  if (typeof document.execCommand !== 'function') {
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true })
  }
  return vi.spyOn(document, 'execCommand').mockReturnValue(ok)
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('fillComposer (0.1.2 contenteditable DOM write)', () => {
  it('writes the contenteditable through execCommand insertText', () => {
    const editable = addEditable('old')
    const exec = mockExecCommand(true)
    const ok = fillComposer('rewound text', 's1')
    expect(ok).toBe(true)
    expect(exec).toHaveBeenCalledWith('insertText', false, 'rewound text')
    expect(document.activeElement).toBe(editable)
  })

  it('falls back to a direct text write when execCommand is unavailable', () => {
    const editable = addEditable('old')
    mockExecCommand(false)
    const onInput = vi.fn()
    editable.addEventListener('input', () => onInput())
    const ok = fillComposer('rewound text', 's1')
    expect(ok).toBe(true)
    expect(editable.textContent).toBe('rewound text')
    expect(onInput).toHaveBeenCalledTimes(1)
  })

  it('throws nothing and returns false when no composer exists', () => {
    expect(fillComposer('x', 's1')).toBe(false)
  })

  it('never writes another session composer', () => {
    const other = addEditable('other draft', 'other')
    const target = addEditable('target draft', 's1')
    mockExecCommand(false)
    expect(fillComposer('rewritten', 's1')).toBe(true)
    expect(target.textContent).toBe('rewritten')
    expect(other.textContent).toBe('other draft')
  })
})

describe('writeComposer (facade-aware write)', () => {
  it('prefers the harness facade setDraft when reachable', () => {
    const setDraft = vi.fn()
    const ok = writeComposer('rewound text', { setDraft }, 's1')
    expect(ok).toBe(true)
    expect(setDraft).toHaveBeenCalledTimes(1)
    expect(setDraft).toHaveBeenCalledWith('rewound text')
  })

  it('degrades to the DOM channel when no facade is given', () => {
    const editable = addEditable()
    // execCommand fails -> the contenteditable path writes textContent directly.
    mockExecCommand(false)
    const ok = writeComposer('rewound text', undefined, 's1')
    expect(ok).toBe(true)
    expect(editable.textContent).toBe('rewound text')
  })

  it('degrades to the DOM channel when the facade throws (session teardown)', () => {
    const editable = addEditable()
    mockExecCommand(false)
    const ok = writeComposer('rewound text', { setDraft: () => { throw new Error('teardown') } }, 's1')
    expect(ok).toBe(true)
    expect(editable.textContent).toBe('rewound text')
  })

  it('hands the keyboard back after a facade write (the popover held it)', () => {
    const setDraft = vi.fn()
    const focus = vi.fn()
    const ok = writeComposer('rewound text', { setDraft, focus }, 's1')
    expect(ok).toBe(true)
    expect(setDraft).toHaveBeenCalledBefore(focus)
    expect(focus).toHaveBeenCalledTimes(1)
  })

  it('keeps the restored draft when focus throws', () => {
    const ok = writeComposer('rewound text', { setDraft: vi.fn(), focus: () => { throw new Error('no editor') } }, 's1')
    expect(ok).toBe(true)
  })
})

describe('composerText (0.1.2 draft read)', () => {
  it('reads the contenteditable textContent', () => {
    addEditable('draft')
    expect(composerText('s1')).toBe('draft')
  })

  it('returns empty when the composer is absent', () => {
    expect(composerText('s1')).toBe('')
  })

  it('reads only the target session composer', () => {
    addEditable('other draft', 'other')
    addEditable('target draft', 's1')
    expect(composerText('s1')).toBe('target draft')
  })
})
