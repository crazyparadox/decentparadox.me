// What Sasank is playing on Spotify right now, or failing that the last thing played.
// Needs SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET and SPOTIFY_REFRESH_TOKEN
// (the token comes from the one-time sign-in at /api/spotify/login on a local dev server).
// Always answers 200 { track } so a missing env var or an upstream failure does not
// throw a console error. track is null when nothing is known; a previous success is
// reused from memory and, on Netlify, from Blobs.
import { getStore } from '@netlify/blobs'
import { basic, creds, TOKEN_URL } from '@/lib/spotify'

export const prerender = false

type Track = {
  name: string
  artist: string
  art: string
  url: string
  playing: boolean
}

let memory: Track | null = null
let cachedToken: { token: string; until: number } | null = null

const json = (body: unknown, cache = 'public, max-age=60') =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': cache },
  })

async function readCached(): Promise<Track | null> {
  if (memory) return memory
  try {
    const saved = (await getStore('spotify').get('last-track', { type: 'json' })) as Track | null
    if (saved?.name) memory = saved
  } catch {
    // Blobs are only configured on Netlify. Memory still covers a warm instance.
  }
  return memory
}

async function writeCached(track: Track) {
  memory = track
  try {
    await getStore('spotify').setJSON('last-track', track)
  } catch {
    // Same as above: the in-memory copy is enough when Blobs are unavailable.
  }
}

async function accessToken(id: string, secret: string, refresh: string) {
  if (cachedToken && cachedToken.until > Date.now()) return cachedToken.token
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basic(id, secret), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.access_token) {
    throw new Error(`Spotify token refresh answered ${res.status}`)
  }
  const expiresIn = Number(data.expires_in)
  const ttl = Number.isFinite(expiresIn) ? Math.max(30, expiresIn - 60) : 300
  cachedToken = { token: data.access_token, until: Date.now() + ttl * 1000 }
  return cachedToken.token
}

const shape = (item: any, playing: boolean): Track => ({
  name: item.name,
  artist: (item.artists || []).map((a: any) => a.name).join(', '),
  art: item.album?.images?.[1]?.url || item.album?.images?.[0]?.url || '',
  url: item.external_urls?.spotify || '',
  playing,
})

async function fallback(reason: string) {
  console.error('Spotify unavailable:', reason)
  const track = await readCached()
  return json({ track })
}

export async function GET() {
  const { id, secret, refresh } = creds()
  if (!id || !secret || !refresh) return fallback('missing SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, or SPOTIFY_REFRESH_TOKEN')

  try {
    const headers = { Authorization: `Bearer ${await accessToken(id, secret, refresh)}` }
    const now = await fetch('https://api.spotify.com/v1/me/player/currently-playing', { headers })
    if (now.status === 200) {
      const data = await now.json().catch(() => null)
      if (data?.item?.name && data.currently_playing_type === 'track') {
        const track = shape(data.item, !!data.is_playing)
        await writeCached(track)
        return json({ track }, 'public, max-age=30')
      }
    } else if (now.status !== 204) {
      return fallback(`currently-playing answered ${now.status}`)
    }

    const recent = await fetch('https://api.spotify.com/v1/me/player/recently-played?limit=1', { headers })
    if (!recent.ok) return fallback(`recently-played answered ${recent.status}`)
    const item = (await recent.json().catch(() => null))?.items?.[0]?.track
    if (!item?.name) return fallback('no recent track')
    const track = shape(item, false)
    await writeCached(track)
    return json({ track }, 'public, max-age=30')
  } catch (error) {
    return fallback(error instanceof Error ? error.message : 'request failed')
  }
}
