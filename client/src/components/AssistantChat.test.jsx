import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AssistantChat from './AssistantChat'
import { streamChat } from './streamChat'

// A streamed reply from the assistant service, split into uneven chunks like a real network.
function sseResponse(events, chunkSize = 7) {
  const text = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('')
  const bytes = new TextEncoder().encode(text)
  const body = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkSize) controller.enqueue(bytes.slice(i, i + chunkSize))
      controller.close()
    },
  })
  return { ok: true, status: 200, body }
}

const sources = [
  { number: 1, title: 'Caring for hardwood', section: 'Everyday cleaning', kind: 'guide' },
  { number: 2, title: 'Natural White Oak', section: 'Catalog', kind: 'catalog' },
  { number: 3, title: 'FAQ', section: 'Contact', kind: 'guide' },
]
const reply = [
  ['sources', sources],
  ['token', 'Sweep often and use a damp mop [1]. '],
  ['token', 'White oak is $7.50 per sq ft [2].'],
  ['done', { id: 'answer-1' }],
]

afterEach(() => vi.unstubAllGlobals())

describe('streamChat', () => {
  it('reads sources and tokens from a stream split at arbitrary points', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(reply, 5)))
    const onSources = vi.fn()
    const tokens = []
    await streamChat({ message: 'Hi', history: [], onSources, onToken: (t) => tokens.push(t) })

    expect(onSources).toHaveBeenCalledWith(sources)
    expect(tokens.join('')).toBe('Sweep often and use a damp mop [1]. White oak is $7.50 per sq ft [2].')
    expect(fetch).toHaveBeenCalledWith('/api/assistant/chat', expect.objectContaining({ method: 'POST' }))
  })

  it("throws the server's message when a request is refused", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ detail: 'Please try again later.' }) })))
    await expect(streamChat({ message: 'Hi', history: [], onSources() {}, onToken() {} })).rejects.toThrow('Please try again later.')
  })

  it('throws when the stream reports an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([['error', { error: 'Sorry, something went wrong.' }]])))
    await expect(streamChat({ message: 'Hi', history: [], onSources() {}, onToken() {} })).rejects.toThrow('Sorry, something went wrong.')
  })
})

describe('AssistantChat', () => {
  async function openChat() {
    render(<AssistantChat />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask Anna Flooring' }))
  }

  it('opens from the corner button and closes again', async () => {
    await openChat()
    expect(screen.getByRole('region', { name: 'Ask Anna Flooring' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close chat' }))
    expect(screen.queryByRole('region', { name: 'Ask Anna Flooring' })).not.toBeInTheDocument()
  })

  it('streams the answer without citation numbers or a sources list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(reply)))
    await openChat()
    await userEvent.type(screen.getByLabelText('Your question'), 'How do I clean oak?{Enter}')

    expect(await screen.findByText(/White oak is \$7.50 per sq ft\.$/)).toBeInTheDocument()
    expect(screen.getByText('How do I clean oak?')).toBeInTheDocument()
    expect(screen.queryByText(/\[\d\]/)).not.toBeInTheDocument()
    expect(screen.queryByText(/sources/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Your question')).toHaveValue('')
  })

  it('swaps in the safe text when a streamed answer fails a safety check', async () => {
    const withdrawn = [
      ['sources', []],
      ['token', 'You can read more at '],
      ['replace', { text: "Sorry, I can't help with that here." }],
      ['done', { id: 'answer-2' }],
    ]
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(withdrawn)))
    await openChat()
    await userEvent.type(screen.getByLabelText('Your question'), 'More?{Enter}')
    expect(await screen.findByText("Sorry, I can't help with that here.")).toBeInTheDocument()
    expect(screen.queryByText(/read more at/)).not.toBeInTheDocument()
  })

  it('lets the reader rate a finished answer', async () => {
    const fetchMock = vi.fn(async (url) => (url === '/api/assistant/feedback' ? { ok: true, status: 204 } : sseResponse(reply)))
    vi.stubGlobal('fetch', fetchMock)
    await openChat()
    await userEvent.type(screen.getByLabelText('Your question'), 'How do I clean oak?{Enter}')
    await screen.findByText('Was this helpful?')

    await userEvent.click(screen.getByRole('button', { name: 'Not helpful' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Thanks for the feedback.')
    expect(screen.getByRole('button', { name: 'Not helpful' })).toHaveAttribute('aria-pressed', 'true')
    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/assistant/feedback')
    expect(JSON.parse(options.body)).toEqual({ id: 'answer-1', rating: 'down' })
  })

  it('says so if a rating could not be sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/assistant/feedback' ? { ok: false, status: 404, json: async () => ({}) } : sseResponse(reply))))
    await openChat()
    await userEvent.type(screen.getByLabelText('Your question'), 'Hi{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: 'Helpful' }))
    expect(await screen.findByText("Couldn't send that. Try again?")).toBeInTheDocument()
  })

  it('sends earlier messages along so follow-ups make sense', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(reply)))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Which floors are best with pets?' }))
    await screen.findByText(/White oak/)
    await userEvent.type(screen.getByLabelText('Your question'), 'And for kitchens?{Enter}')
    await screen.findByText('And for kitchens?')

    const body = JSON.parse(fetch.mock.calls[1][1].body)
    expect(body.message).toBe('And for kitchens?')
    expect(body.history.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(body.history[0].content).toBe('Which floors are best with pets?')
  })

  it("the admin variant is Anna's assistant and asks the admin endpoint", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(reply)))
    render(<AssistantChat variant="admin" />)
    await userEvent.click(screen.getByRole('button', { name: 'Assistant' }))
    expect(screen.getByRole('region', { name: 'Assistant' })).toHaveTextContent('Hi Anna!')
    await userEvent.click(screen.getByRole('button', { name: 'What needs my attention today?' }))
    await screen.findByText(/White oak/)

    expect(fetch).toHaveBeenCalledWith('/api/assistant/admin/chat', expect.objectContaining({ method: 'POST' }))
  })

  it("the client variant asks the client endpoint about the client's projects", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(reply)))
    render(<AssistantChat variant="client" />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask Anna Flooring' }))
    expect(screen.getByRole('region', { name: 'Ask Anna Flooring' })).toHaveTextContent('your projects')
    await userEvent.click(screen.getByRole('button', { name: "What's the status of my request?" }))
    await screen.findByText(/White oak/)

    expect(fetch).toHaveBeenCalledWith('/api/assistant/client/chat', expect.objectContaining({ method: 'POST' }))
  })

  it('shows why a question was refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ detail: "The assistant isn't set up yet." }) })))
    await openChat()
    await userEvent.type(screen.getByLabelText('Your question'), 'Hello{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent("The assistant isn't set up yet.")
  })
})
