// How much one account may store. Far above anything the app produces (a long campaign with
// an uploaded emblem is well under 300 KB), so only a script ever meets these.
export const COMPANY_DATA_MAX = 1024 * 1024 // bytes of JSON for one company
export const GAME_DATA_MAX = 1024 * 1024    // bytes of JSON for one game in progress
export const COMPANIES_PER_USER_MAX = 200
export const COMPANY_NAME_MAX = 200
export const COMPANY_ID_MAX = 100

// The request's declared size, to refuse an oversized upload before reading it
export function declaredTooLarge(request, max) {
  const length = Number(request.headers.get('Content-Length'))
  return Number.isFinite(length) && length > max * 2
}

export const tooLarge = what => new Response(JSON.stringify({ error: `${what} is too large to save` }), {
  status: 413, headers: { 'Content-Type': 'application/json' },
})
