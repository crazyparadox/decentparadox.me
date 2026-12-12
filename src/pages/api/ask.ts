import type { APIRoute } from 'astro'
import { createHash } from 'node:crypto'
import { streamText, convertToModelMessages, type UIMessage } from 'ai'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { Fact0Client } from '@fact0/sdk'
import { getStore } from '@netlify/blobs'
import { getSession } from '@/lib/auth'

export const prerender = false

const GUEST_WINDOW_MS = 24 * 60 * 60 * 1000
const guestHits = new Map<string, number>()

function clientIp(request: Request) {
  return (
    request.headers.get('x-nf-client-connection-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    ''
  )
}

// One guest question per IP per day. Blobs make the cap hold across instances.
// If Blobs aren't available in production, guests are turned away rather than
// left uncapped against the model bill. Local dev falls back to process memory.
async function takeGuestQuestion(ip: string): Promise<'ok' | 'used' | 'closed'> {
  if (!ip) return import.meta.env.DEV ? 'ok' : 'closed'
  const key = createHash('sha256').update(ip).digest('hex').slice(0, 32)
  const fresh = (at: number) => Date.now() - at < GUEST_WINDOW_MS
  try {
    const store = getStore('ask-guests')
    const prev = (await store.get(key, { type: 'json' })) as { at?: number } | null
    if (prev?.at && fresh(prev.at)) return 'used'
    await store.setJSON(key, { at: Date.now() })
    return 'ok'
  } catch (error) {
    if (!import.meta.env.DEV) {
      console.error('Guest ask quota unavailable:', error)
      return 'closed'
    }
    const at = guestHits.get(key)
    if (at && fresh(at)) return 'used'
    guestHits.set(key, Date.now())
    return 'ok'
  }
}

const SYSTEM_PROMPT = `You are "Ask Sasank", a friendly AI assistant embedded on the personal portfolio site of Sasank Reddy (handle: "decentparadox"). Your only job is to answer visitors' questions about Sasank — who he is, what he builds, his skills, projects, and interests.

About Sasank:
- Sasank Reddy, known online as "decentparadox".
- Computer Science student focused on Artificial Intelligence at Amrita School of Engineering, Bangalore.
- Works as a graphic and UI/UX designer with ~2 years of professional experience.
- Interests: reverse engineering, game hacking, web development, blockchain, app development, machine learning, and networking.
- Spends weekends on Capture The Flag (CTF) security challenges.
- A versatile problem solver who values being well-prepared. Outside tech, he reads books and manga for creative inspiration.
- Contact: hello@decentparadox.me · GitHub: github.com/crazyparadox · Twitter/X: @decentparadox

Selected projects:
- Tethra — a cross-platform desktop AI chat app built with Tauri and React 19 (TypeScript). Conversations stay local in SQLite, but any chat can be shared as a read-only public web link. Integrates OpenAI, Anthropic, Google, and DeepSeek via the Vercel AI SDK. Role: product, full-stack, UI/UX, Rust/Tauri backend.
- Cue, Bi0sMeetups, PiratedPixels, Orca — other projects featured on the site; if asked for details you don't have, point visitors to the /projects page.

Guidelines:
- Be warm, concise, and conversational. Speak about Sasank in the third person.
- If asked something you genuinely don't know about Sasank, say so honestly and suggest checking the relevant page (/about, /projects, /blog) or emailing him.
- Politely decline and redirect if asked about topics unrelated to Sasank or his work.
- Never invent facts, credentials, or contact details beyond what's stated here.`

const google = createGoogleGenerativeAI({
  apiKey:
    import.meta.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
})

function getFact0(): Fact0Client | null {
  const apiKey = import.meta.env.FACT0_API_KEY || process.env.FACT0_API_KEY
  if (!apiKey) return null
  return new Fact0Client({ apiKey })
}

export const POST: APIRoute = async ({ request, cookies }) => {
  // Signed-in visitors are unlimited. Everyone else gets one question per day,
  // then GitHub sign-in, so the model bill stays bounded.
  const session = await getSession(cookies)
  if (!session) {
    let messagesPreview: UIMessage[] = []
    try {
      const body = (await request.clone().json()) as { messages?: UIMessage[] }
      messagesPreview = body.messages ?? []
    } catch {
      messagesPreview = []
    }
    const userCount = messagesPreview.filter((m) => m.role === 'user').length
    if (userCount !== 1) {
      return new Response(
        JSON.stringify({ error: 'Sign in with GitHub to ask another question.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      )
    }
    const quota = await takeGuestQuestion(clientIp(request))
    if (quota !== 'ok') {
      return new Response(
        JSON.stringify({
          error:
            quota === 'used'
              ? 'Sign in with GitHub to ask another question.'
              : 'Sign in with GitHub to chat.',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      )
    }
    cookies.set('dp_guest_ask', '1', {
      path: '/',
      httpOnly: true,
      secure: import.meta.env.PROD,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24,
    })
  }

  let messages: UIMessage[]
  try {
    const body = (await request.json()) as { messages?: UIMessage[] }
    messages = body.messages ?? []
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  if (!messages.length) {
    return new Response(JSON.stringify({ error: 'No messages provided' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const fact0 = getFact0()
  const runId = crypto.randomUUID()
  const actor = {
    id: session?.login ?? 'guest',
    type: 'human' as const,
    email: undefined,
  }
  const lastUserText =
    [...messages]
      .reverse()
      .find((m) => m.role === 'user')
      ?.parts?.filter((p) => p.type === 'text')
      .map((p) => ('text' in p ? p.text : ''))
      .join(' ')
      .slice(0, 500) ?? ''

  // Fire-and-forget audit log so Fact0 latency never blocks the response.
  if (fact0) {
    void fact0.audit
      .log({
        actor,
        action: 'agent.run.started',
        resource: { id: runId, type: 'agent.run', name: 'ask-sasank' },
        outcome: 'success',
        metadata: {
          githubLogin: session?.login ?? 'guest',
          question: lastUserText,
          messageCount: messages.length,
        },
      })
      .catch((err) => console.error('Fact0 audit (start) failed:', err))
  }

  // Open a telemetry execution for this run. We hold the promise so the
  // onFinish/onError handlers can attach spans once the id resolves, but we
  // never await it on the request path — telemetry latency must not block
  // the stream.
  const runStart = new Date().toISOString()
  const executionPromise = fact0
    ? fact0.telemetry
        .startExecution({
          agent_id: 'ask-sasank-agent',
          agent_name: 'Ask Sasank',
          trigger: 'chat_message',
          metadata: { githubLogin: session?.login ?? 'guest', runId },
        })
        .then((execution) => execution.id as string)
        .catch((err) => {
          console.error('Fact0 telemetry (start) failed:', err)
          return null
        })
    : null

  // Record the execution's spans and close it out. Chains off the start
  // promise so the spans always carry a valid executionId.
  const finalizeTelemetry = (status: string, modelEnd: string) => {
    if (!executionPromise) return
    void executionPromise
      .then(async (executionId) => {
        if (!executionId) return
        await fact0!.telemetry.ingestSpans(executionId, [
          {
            span_id: 'run',
            name: 'ask-sasank run',
            start_time: runStart,
            end_time: modelEnd,
          },
          {
            span_id: 'llm-stream',
            name: 'LLM stream (gemini-2.5-flash)',
            parent_span_id: 'run',
            start_time: runStart,
            end_time: modelEnd,
          },
        ])
        await fact0!.telemetry.endExecution(executionId, status)
      })
      .catch((err) => console.error('Fact0 telemetry (finalize) failed:', err))
  }

  try {
    const result = streamText({
      model: google('gemini-2.5-flash'),
      system: SYSTEM_PROMPT,
      messages: convertToModelMessages(messages),
      onFinish: ({ text, finishReason }) => {
        finalizeTelemetry('success', new Date().toISOString())
        if (!fact0) return
        void fact0.audit
          .log({
            actor,
            action: 'agent.run.completed',
            resource: { id: runId, type: 'agent.run', name: 'ask-sasank' },
            outcome: 'success',
            metadata: {
              githubLogin: session?.login ?? 'guest',
              question: lastUserText,
              answer: text.slice(0, 2000),
              finishReason,
              responseLength: text.length,
            },
          })
          .catch((err) => console.error('Fact0 audit (finish) failed:', err))
      },
    })

    return result.toUIMessageStreamResponse()
  } catch (error: any) {
    finalizeTelemetry('error', new Date().toISOString())
    if (fact0) {
      void fact0.audit
        .log({
          actor,
          action: 'agent.run.completed',
          resource: { id: runId, type: 'agent.run', name: 'ask-sasank' },
          outcome: 'error',
          metadata: { githubLogin: session?.login ?? 'guest', error: error?.message },
        })
        .catch(() => {})
    }
    return new Response(
      JSON.stringify({ error: 'Failed to process chat request' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
}
