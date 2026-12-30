/**
 * Transport probes for the v1 contract client: exact paths and payloads, the
 * success envelope mapping, and the stable failure codes the callers branch on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { candidatesOverApi, commitOverApi, previewOverApi } from '../src/client/host-api.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Stub the browser fetch carrier and return the mock for call assertions. */
function stubFetch(
  impl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
): ReturnType<typeof vi.fn> {
  const mock = vi.fn(impl)
  vi.stubGlobal('fetch', mock)
  return mock
}

const previewValue = {
  headSeq: 12,
  withdraw: { text: 'hello', attachments: [] },
  files: {
    available: true,
    changes: [{ path: '/a.txt', action: 'restore' }],
    skipped: [],
  },
}

const commitValue = {
  conversation: { rewound: true },
  files: { applied: true, restored: ['/a.txt'], deleted: [], skipped: [], failed: [] },
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('previewOverApi', () => {
  it('posts the flat query payload to the v1 preview route', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ ok: true, value: previewValue }))
    await expect(previewOverApi('s1', 7)).resolves.toEqual({ kind: 'success', value: previewValue })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('./api/dsh-rewind/v1/preview')
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1', seq: 7 }),
    })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('posts a durable message id instead of a seq', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ ok: true, value: previewValue }))
    await expect(previewOverApi('s1', 'm-1')).resolves.toEqual({ kind: 'success', value: previewValue })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('./api/dsh-rewind/v1/preview')
    expect(init).toMatchObject({ body: JSON.stringify({ sessionId: 's1', messageId: 'm-1' }) })
  })

  it('keeps the stable failure code', async () => {
    stubFetch(async () => jsonResponse({
      ok: false,
      error: { code: 'target-missing', message: 'no user message at seq 7' },
    }, 404))
    await expect(previewOverApi('s1', 7)).resolves.toEqual({
      kind: 'error',
      code: 'target-missing',
      message: 'no user message at seq 7',
    })
  })

  it('settles a timeout as null, not an error message', async () => {
    stubFetch(async () => { throw new DOMException('timed out', 'TimeoutError') })
    await expect(previewOverApi('s1', 7)).resolves.toBeNull()
  })

  it('rejects a malformed value at the transport boundary', async () => {
    stubFetch(async () => jsonResponse({ ok: true, value: { headSeq: 'x' } }))
    await expect(previewOverApi('s1', 7)).resolves.toEqual({
      kind: 'error',
      code: 'internal',
      message: 'invalid preview response',
    })
  })

  it('rejects a malformed envelope before value mapping', async () => {
    stubFetch(async () => jsonResponse({ nope: true }))
    await expect(previewOverApi('s1', 7)).resolves.toEqual({
      kind: 'error',
      code: 'internal',
      message: 'invalid response for preview',
    })
  })
})

describe('candidatesOverApi (internal picker read)', () => {
  const candidates = [
    { seq: 3, time: 1, preview: 'first' },
    { seq: 8, time: 2, preview: 'second' },
  ]

  it('posts the session id to the internal route and returns the full surface', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ ok: true, value: { candidates } }))
    await expect(candidatesOverApi('s1')).resolves.toEqual(candidates)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('./api/dsh-rewind/candidates')
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1' }),
    })
  })

  it('returns undefined when the internal read is unavailable or malformed', async () => {
    stubFetch(async () => new Response('', { status: 404 }))
    await expect(candidatesOverApi('s1')).resolves.toBeUndefined()
    stubFetch(async () => jsonResponse({ ok: false, error: { code: 'rewind/failed', message: 'no' } }))
    await expect(candidatesOverApi('s1')).resolves.toBeUndefined()
    stubFetch(async () => jsonResponse({ ok: true, value: { candidates: [{ seq: 'x' }] } }))
    await expect(candidatesOverApi('s1')).resolves.toEqual([])
  })

  function trackedStreamResponse(
    status: number,
    body: string,
    options: { closeImmediately?: boolean; rejectCancel?: boolean } = {},
  ): { response: Response; cancelCount: () => number } {
    let cancels = 0
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body))
        if (options.closeImmediately) controller.close()
      },
      async cancel() {
        cancels += 1
        if (options.rejectCancel) throw new Error('cancel failed')
      },
    })
    return {
      response: new Response(stream, { status, headers: { 'content-type': 'application/json' } }),
      cancelCount: () => cancels,
    }
  }

  it('cancels the body on every non-OK response across repeated calls', async () => {
    const statuses = [404, 401, 500]
    const tracked: Array<{ response: Response; cancelCount: () => number }> = []
    const fetchMock = stubFetch(async () => {
      const status = statuses[tracked.length % statuses.length]!
      const entry = trackedStreamResponse(
        status,
        JSON.stringify({ ok: false, error: { code: 'rewind/failed', message: `http ${status}` } }),
      )
      tracked.push(entry)
      return entry.response
    })

    for (let i = 0; i < 30; i++) {
      await expect(candidatesOverApi('s1')).resolves.toBeUndefined()
    }
    expect(fetchMock).toHaveBeenCalledTimes(30)
    expect(tracked).toHaveLength(30)
    for (const entry of tracked) expect(entry.cancelCount()).toBe(1)
  })

  it('reads a 200 JSON body to completion without cancelling it', async () => {
    const { response, cancelCount } = trackedStreamResponse(
      200,
      JSON.stringify({ ok: true, value: { candidates } }),
      { closeImmediately: true },
    )
    stubFetch(async () => response)
    await expect(candidatesOverApi('s1')).resolves.toEqual(candidates)
    expect(cancelCount()).toBe(0)
  })

  it('returns undefined without throwing when a non-OK body cancellation rejects', async () => {
    const { response, cancelCount } = trackedStreamResponse(500, 'boom', { rejectCancel: true })
    stubFetch(async () => response)
    await expect(candidatesOverApi('s1')).resolves.toBeUndefined()
    expect(cancelCount()).toBe(1)
    expect(vi.mocked(console.warn)).not.toHaveBeenCalled()
  })

  it('returns undefined when a non-OK response has no body', async () => {
    stubFetch(async () => new Response(null, { status: 503 }))
    await expect(candidatesOverApi('s1')).resolves.toBeUndefined()
    expect(vi.mocked(console.warn)).not.toHaveBeenCalled()
  })
})

describe('commitOverApi', () => {
  it('posts the bound commit payload and maps the result', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ ok: true, value: commitValue }))
    await expect(commitOverApi('s1', 7, 12, 'both')).resolves.toEqual({ kind: 'success', value: commitValue })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('./api/dsh-rewind/v1/commit')
    expect(init).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ sessionId: 's1', seq: 7, headSeq: 12, mode: 'both' }),
    })
  })

  it('keeps a stable conflict code', async () => {
    stubFetch(async () => jsonResponse({
      ok: false,
      error: { code: 'head-changed', message: 'session head is 14, expected 12' },
    }, 409))
    await expect(commitOverApi('s1', 7, 12, 'conversation')).resolves.toEqual({
      kind: 'error',
      code: 'head-changed',
      message: 'session head is 14, expected 12',
    })
  })

  it('rejects a malformed commit value', async () => {
    stubFetch(async () => jsonResponse({ ok: true, value: { files: { applied: true, restored: 'no' } } }))
    await expect(commitOverApi('s1', 7, 12, 'files')).resolves.toEqual({
      kind: 'error',
      code: 'internal',
      message: 'invalid commit response',
    })
  })
})
