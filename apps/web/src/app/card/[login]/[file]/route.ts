import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { ApiError } from '@devquest/api-client'
import { cardOptions, renderCard } from '@devquest/cards'
import { publicApi } from '@/lib/api/server'

/**
 * Share cards for READMEs: /card/<login>/<variant>.svg or .png, with ?theme=light|dark and
 * ?hide=a,b. Data comes from the API card route (one cached read of the latest snapshot);
 * the PNG is the same SVG rasterised with resvg at 2x, so both formats always match.
 */
const CACHE = 'public, s-maxage=3600, stale-while-revalidate=86400'

export const runtime = 'nodejs'

const FONT = join(process.cwd(), 'assets/fonts/NotoSans-Regular.ttf')

function errorSvg(message: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="60" viewBox="0 0 420 60"><rect width="420" height="60" rx="8" fill="#0d1117"/><text x="20" y="35" fill="#c9d1d9" font-family="Segoe UI,Helvetica,Arial,sans-serif" font-size="14">${message}</text></svg>`
}

export async function GET(request: Request, { params }: { params: { login: string; file: string } }) {
  const match = /^([a-z]+)\.(svg|png)$/.exec(params.file)
  if (!match) return new Response('Not found', { status: 404 })
  const [, variant, format] = match as unknown as [string, string, 'svg' | 'png']

  const url = new URL(request.url)
  const options = cardOptions.safeParse({ theme: url.searchParams.get('theme') ?? undefined, hide: url.searchParams.get('hide') ?? undefined })
  if (!options.success) return new Response('Bad card options', { status: 400 })

  let svg: string | null
  try {
    const { card } = await publicApi({ revalidate: 3600, tags: [`card:${params.login.toLowerCase()}`] }).call('card', { params: { login: params.login } })
    svg = renderCard(variant, card, options.data)
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') return new Response('Cards are turned off', { status: 404 })
    if (error instanceof ApiError && error.status === 429) {
      return new Response(errorSvg('Too many new lookups. Try again soon.'), { status: 429, headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' } })
    }
    if (error instanceof ApiError && error.status === 404) {
      return new Response(errorSvg('No GitHub user with that name.'), { status: 404, headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, s-maxage=300' } })
    }
    throw error
  }
  if (!svg) return new Response('Unknown card', { status: 404 })

  if (format === 'svg') {
    return new Response(svg, {
      headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': CACHE, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
    })
  }

  const png = new Resvg(svg, {
    font: { fontFiles: [FONT], loadSystemFonts: false, defaultFontFamily: 'Noto Sans', sansSerifFamily: 'Noto Sans' },
    fitTo: { mode: 'zoom', value: 2 },
  })
    .render()
    .asPng()
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': CACHE } })
}

