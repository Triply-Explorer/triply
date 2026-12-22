import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// Load the same TS modules and import.meta.env defaults as the app, without a listener.
const vite = await createServer({
  configFile: false,
  envDir: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const load = (path) => vite.ssrLoadModule('/src/features/' + path + '.ts')
const city = await load('destinations/cityNow')
const media = await load('destinations/media')
const trips = await load('trips/planApi')
const auth = await load('auth/api')

function mockApi(t) {
  const queue = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { path, data, method, body } = queue.shift()
    assert.equal(url, '/api/v1' + path)
    assert.equal(init.method ?? 'GET', method)
    assert.deepEqual(init.body && JSON.parse(init.body), body)
    const privateRoute = /^\/(places|trips|users|auth)\//.test(path)
    assert.equal(init.headers.Authorization, privateRoute ? 'Bearer mock' : undefined)
    init.signal?.throwIfAborted()
    return data === undefined
      ? new Response(null, { status: 204 })
      : Response.json({ success: true, data })
  })
  t.after(() => assert.equal(queue.length, 0))
  return (path, data, method = 'GET', body) => queue.push({ path, data, method, body })
}

test('destination details, optional fields and invalid forecast dates', async (t) => {
  const next = mockApi(t)
  const { signal } = new AbortController()
  next('/destinations/rome/time', { timezone: 'Europe/Rome', utcOffsetMinutes: 60 })
  assert.equal((await city.fetchLocalTime('rome', signal)).utcOffsetMinutes, 60)
  next('/countries/IT', { code: 'IT', name: 'Italy', topDestinations: [], localFoods: [] })
  assert.equal((await city.fetchCountryGuide('IT', signal)).currency, null)
  next('/currencies/rates?base=USD&targets=EUR', { rates: { EUR: 0.9 } })
  assert.equal(await city.fetchRate('USD', 'EUR', signal), 0.9)
  next('/destinations/rome/weather', {
    timezone: 'Europe/Rome',
    current: { temperature: 0, apparentTemperature: -1, description: 'Clear', condition: 'clear' },
    daily: [{ date: 'bad', description: 'Clear', temperatureMin: 0, temperatureMax: 4 }],
  })
  const forecast = await media.fetchForecast('rome', signal)
  assert.equal(forecast.current.temperature, 0)
  assert.deepEqual(forecast.days, [])
})

test('cancelled requests and missing exchange rates', async (t) => {
  const next = mockApi(t)
  next('/destinations/rome/time', {})
  await assert.rejects(city.fetchLocalTime('rome', AbortSignal.abort()), { name: 'AbortError' })
  next('/currencies/rates?base=USD&targets=EUR', { rates: {} })
  await assert.rejects(city.fetchRate('USD', 'EUR', new AbortController().signal), {
    kind: 'invalid-response',
  })
})

test('place search and route suggestions feed the planner writes', async (t) => {
  const next = mockApi(t)
  const place = { id: 'p', name: 'Park', address: null, latitude: 0, longitude: 12 }
  next('/places/search?q=park&limit=6&near=rome', [place])
  const [result] = await trips.searchPlaces('mock', 'park', 'rome')
  assert.deepEqual(result, place)
  const stop = { dayNumber: 1, name: result.name, address: null, latitude: 0, longitude: 12 }
  next('/trips/t/stops', undefined, 'POST', stop)
  await trips.addStop('mock', 't', stop)
  const route = {
    current: { order: ['a', 'b', 'c'], distanceKm: 20 },
    suggested: { order: ['a', 'c', 'b'], distanceKm: 15 },
    savingKm: 5,
    alreadyBest: false,
  }
  next('/trips/t/route-suggestion', route)
  const suggestion = await trips.fetchRouteSuggestion('mock', 't')
  next('/trips/t/destinations/order', undefined, 'PUT', { destinationIds: ['a', 'c', 'b'] })
  await trips.reorderCities('mock', 't', suggestion.suggested.order)
  route.suggested.order = ['a', 'b', 'b']
  next('/trips/t/route-suggestion', route)
  await assert.rejects(trips.fetchRouteSuggestion('mock', 't'), { kind: 'invalid-response' })
})

test('profile updates and session-ending actions', async (t) => {
  const next = mockApi(t)
  const changes = { preferredCurrency: 'TRY', homeCountryCode: 'TR', bio: null }
  next(
    '/users/me',
    { id: 'u', email: 'a@example.test', displayName: 'A', ...changes },
    'PATCH',
    changes,
  )
  assert.equal((await auth.updateProfile('mock', changes)).preferredCurrency, 'TRY')
  next('/users/me/password', undefined, 'PATCH', {
    currentPassword: 'old-test',
    newPassword: 'new-test',
  })
  await auth.changePassword('mock', 'old-test', 'new-test')
  next('/auth/logout-all', undefined, 'POST')
  await auth.logoutEverywhere('mock')
})

test('Triply AI: country search ignores accents and case, and ranks prefix matches first', async () => {
  const { filterCountries } = await vite.ssrLoadModule('/src/features/ai/countrySearch.ts')
  const countries = [
    ['CI', 'Ivory Coast'],
    ['IT', 'Italy'],
    ['JP', 'Japan'],
    ['KR', 'South Korea'],
    ['TR', 'Türkiye'],
    ['AX', 'Åland Islands'],
  ].map(([code, name]) => ({ code, name, capital: null }))
  const names = (query) => filterCountries(countries, query).map((country) => country.name)
  assert.deepEqual(names('Italy'), ['Italy'])
  assert.deepEqual(names('ita'), ['Italy'])
  assert.deepEqual(names('JAPAN'), ['Japan'])
  assert.deepEqual(names('Türkiye'), ['Türkiye'])
  assert.deepEqual(names('turkiye'), ['Türkiye'])
  assert.deepEqual(names('TÜRK'), ['Türkiye'])
  assert.deepEqual(names('Turkey'), ['Türkiye'])
  assert.deepEqual(names('aland'), ['Åland Islands'])
  assert.deepEqual(names('korea'), ['South Korea'])
  // Prefix matches first, then word starts, then anywhere in the name.
  assert.deepEqual(names('i'), ['Ivory Coast', 'Italy', 'Åland Islands', 'Türkiye'])
  assert.deepEqual(names('zzz'), [])
  assert.equal(names('  ').length, countries.length)
})

test('Triply AI: database and upstream outages get their own message, not the generic one', async () => {
  const { ApiError } = await vite.ssrLoadModule('/src/lib/api/client.ts')
  const { describeAiError } = await vite.ssrLoadModule('/src/features/ai/aiApi.ts')
  const generic = 'Something went wrong with Triply AI. Please try again in a moment.'
  const database = describeAiError(new ApiError('http', 'x', 503, 'DATABASE_UNAVAILABLE'))
  assert.match(database, /cannot reach its database/)
  assert.notEqual(database, generic)
  assert.match(describeAiError(new ApiError('http', 'x', 502, 'UPSTREAM_ERROR')), /did not respond/)
  assert.match(describeAiError(new ApiError('http', 'x', 503, 'AI_UNAVAILABLE')), /busy/)
  assert.equal(describeAiError(new ApiError('http', 'x', 500, 'INTERNAL_ERROR')), generic)
})
