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

// ---- Spin the World (Explore) ------------------------------------------------------------

const spinModule = () => vite.ssrLoadModule('/src/features/spin/spinTheWorld.ts')
const option = (code, name) => ({ code, name, capital: null })
const cityOf = (id, name, countryCode = 'IT', extra = {}) => ({
  id,
  name,
  country: 'Italy',
  countryCode,
  continent: 'Europe',
  latitude: 41.9,
  longitude: 12.5,
  description: '',
  ...extra,
})
/** A promise the test resolves (or rejects) by hand, like a globe that is still turning. */
function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

test('Spin the World: picks a random valid country and leaves out invalid ones', async () => {
  const { spinnableCountries, pickSpinCountry } = await spinModule()
  const options = [
    option('IT', 'Italy'),
    option('usa', 'Lower-case code'),
    option('X1', 'Digit in code'),
    option('FRA', 'Three letters'),
    option('ES', '   '),
    option('IT', 'Italy again'),
    null,
    { code: 42, name: 'Number code' },
    option('JP', ' Japan '),
  ]
  assert.deepEqual(spinnableCountries(options), [
    { code: 'IT', name: 'Italy' },
    { code: 'JP', name: 'Japan' },
  ])
  assert.deepEqual(spinnableCountries(null), [])

  // The random number decides, over the valid countries only.
  assert.equal(pickSpinCountry(options, { random: () => 0 })?.code, 'IT')
  assert.equal(pickSpinCountry(options, { random: () => 0.99 })?.code, 'JP')
  // Out-of-range randoms never pick outside the list.
  assert.equal(pickSpinCountry(options, { random: () => 1 })?.code, 'JP')
  assert.equal(pickSpinCountry(options, { random: () => -1 })?.code, 'IT')
  // Spin again never lands on the same country when there is another one.
  assert.equal(pickSpinCountry(options, { random: () => 0, avoid: 'IT' })?.code, 'JP')
  assert.equal(pickSpinCountry([option('IT', 'Italy')], { avoid: 'IT' })?.code, 'IT')
  // Nothing valid: no country.
  assert.equal(pickSpinCountry([option('', 'x'), option('it', 'Italy')]), null)
  assert.equal(pickSpinCountry([]), null)

  // Every valid country can come up, and only those.
  const seen = new Set()
  for (let i = 0; i < 2; i++) seen.add(pickSpinCountry(options, { random: () => i / 2 })?.code)
  assert.deepEqual([...seen].sort(), ['IT', 'JP'])
})

test('Spin the World: one spin at a time, and the result is the country the globe turned to', async () => {
  const { createSpinner, NO_COUNTRY_MESSAGE } = await spinModule()
  const options = [option('IT', 'Italy'), option('JP', 'Japan')]
  const turns = []
  const states = []
  let globe = deferred()
  const spinner = createSpinner({
    spinTo: (code) => {
      turns.push(code)
      return globe.promise
    },
    onChange: (state) => states.push(state),
    random: () => 0,
  })
  assert.equal(spinner.state.phase, 'idle')

  assert.equal(spinner.spin(options), true)
  assert.deepEqual(spinner.state, { phase: 'spinning', country: { code: 'IT', name: 'Italy' } })
  // Repeated clicks while the globe turns are ignored: no second spin, no new country.
  assert.equal(spinner.spin(options), false)
  assert.equal(spinner.spin(options), false)
  assert.deepEqual(turns, ['IT'])

  globe.resolve()
  await globe.promise
  await Promise.resolve()
  assert.deepEqual(spinner.state, { phase: 'result', country: { code: 'IT', name: 'Italy' } })
  assert.deepEqual(
    states.map((state) => state.phase),
    ['spinning', 'result'],
  )

  // Spin again: allowed after landing, and it moves on to another country.
  globe = deferred()
  assert.equal(spinner.spin(options), true)
  assert.equal(spinner.state.country.code, 'JP')
  assert.deepEqual(turns, ['IT', 'JP'])

  // Closed (or left Explore) mid-spin: no result appears when the globe stops later...
  const stale = globe
  spinner.reset()
  assert.equal(spinner.state.phase, 'idle')
  // ...and a new spin may start; the old spin finishing does not unlock or change it.
  globe = deferred()
  assert.equal(spinner.spin(options), true)
  stale.resolve()
  await stale.promise
  await Promise.resolve()
  assert.equal(spinner.state.phase, 'spinning')
  assert.equal(spinner.spin(options), false)

  // A globe that fails to animate still lands on the chosen country.
  const chosen = spinner.state.country
  globe.reject(new Error('WebGL lost'))
  await globe.promise.catch(() => undefined)
  await Promise.resolve()
  assert.deepEqual(spinner.state, { phase: 'result', country: chosen })

  // No valid country: an error, and the globe is not asked to turn.
  const count = turns.length
  spinner.reset()
  assert.equal(spinner.spin([]), false)
  assert.deepEqual(spinner.state, { phase: 'error', message: NO_COUNTRY_MESSAGE })
  assert.equal(turns.length, count)
})

test('Spin the World: the result card suggests valid cities and describes the country from facts', async () => {
  const { suggestedCities, describeSpinCountry } = await spinModule()
  const cities = [
    cityOf('rome', 'Rome'),
    cityOf('milan', 'Milan'),
    cityOf('rome', 'Rome again'),
    cityOf('Bad Id', 'Bad id'),
    cityOf('nameless', '  '),
    cityOf('paris', 'Paris', 'FR'),
    cityOf('nowhere', 'Nowhere', 'IT', { latitude: Number.NaN }),
    cityOf('naples', 'Naples'),
    cityOf('turin', 'Turin'),
    cityOf('palermo', 'Palermo'),
  ]
  assert.deepEqual(
    suggestedCities(cities, 'IT').map((city) => city.id),
    ['rome', 'milan', 'naples', 'turin'],
  )
  assert.deepEqual(suggestedCities(null, 'IT'), [])
  assert.deepEqual(suggestedCities(undefined, 'IT'), [])

  const italy = { code: 'IT', name: 'Italy' }
  const info = {
    code: 'IT',
    name: 'Italy',
    continent: 'Europe',
    destinationCount: 1234,
    capital: 'Rome',
    currency: { code: 'EUR', name: 'Euro' },
    languages: ['it-IT'],
    flagEmoji: null,
  }
  assert.equal(
    describeSpinCountry(italy, info, ['Italian']),
    'Italy lies in Europe. Its capital is Rome, people speak Italian and you pay in Euro. TRIPLY knows 1,234 destinations here.',
  )
  // Missing facts are left out, never made up.
  assert.equal(
    describeSpinCountry(italy, {
      ...info,
      continent: null,
      capital: null,
      currency: null,
      destinationCount: 0,
    }),
    'Italy is waiting to be explored.',
  )
  assert.match(describeSpinCountry(italy, null), /^The globe chose Italy\./)
})

test('Spin the World: "Plan This Trip" prefills a new trip draft and saves nothing', async (t) => {
  const { createSpinner, spinTripRequest } = await spinModule()
  const { initialDraftCities, parseDraftCities } = await vite.ssrLoadModule(
    '/src/features/trips/plannerDraft.ts',
  )
  const { MAX_TRIP_CITIES } = await vite.ssrLoadModule('/src/features/trips/types.ts')
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Spin the World must not call the API to plan a trip')
  })

  const spinner = createSpinner({ spinTo: async () => {}, onChange: () => {}, random: () => 0 })
  spinner.spin([option('IT', 'Italy')])
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(spinner.state.phase, 'result')
  const request = spinTripRequest(spinner.state.country, [
    cityOf('rome', 'Rome'),
    cityOf('milan', 'Milan'),
  ])
  // The country is the destination; the cities become the draft's destinations.
  assert.deepEqual(request, {
    kind: 'create',
    country: { code: 'IT', name: 'Italy' },
    cities: [
      { id: 'rome', name: 'Rome' },
      { id: 'milan', name: 'Milan' },
    ],
  })
  // The planner form starts with them (editable, removable); a first city opened from a
  // destination stays first and repeats are dropped.
  assert.deepEqual(initialDraftCities(undefined, request.cities), request.cities)
  assert.deepEqual(
    initialDraftCities({ id: 'milan', name: 'Milan' }, request.cities).map((city) => city.id),
    ['milan', 'rome'],
  )
  assert.deepEqual(initialDraftCities(undefined, undefined), [])
  // Invalid entries never reach the form, and the trip's city limit still applies.
  assert.deepEqual(
    initialDraftCities(undefined, [{ id: 'Bad Id', name: 'x' }, { id: 'ok', name: ' ' }, null]),
    [],
  )
  const many = Array.from({ length: MAX_TRIP_CITIES + 5 }, (_, i) => ({
    id: `c-${i}`,
    name: `C${i}`,
  }))
  assert.equal(initialDraftCities(undefined, many).length, MAX_TRIP_CITIES)
  // Signed out: the draft survives the sign-in (stored as JSON, read back).
  assert.deepEqual(parseDraftCities(JSON.parse(JSON.stringify(request.cities))), request.cities)
  assert.equal(parseDraftCities('rome'), undefined)
  assert.equal(parseDraftCities([]), undefined)
  // Building the draft sent nothing to the server: no trip exists until the user creates it.
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('Spin the World: the globe stops with the chosen country facing the viewer', async () => {
  const { spinDegreesTo, rectangleCenterLongitude, easeOutCubic, wrapLongitude } =
    await vite.ssrLoadModule('/src/features/earth/spinTarget.ts')
  // At least the full turns, plus the way east to the target (less than one more turn).
  assert.equal(spinDegreesTo(0, 12, 2), 732)
  assert.equal(spinDegreesTo(12, 0, 2), 1068)
  assert.equal(spinDegreesTo(170, -170, 2), 740)
  assert.equal(spinDegreesTo(30, 30, 2), 720)
  for (const [from, to] of [
    [-179, 179],
    [100, -45],
    [0, 0],
  ]) {
    assert.equal(wrapLongitude(from + spinDegreesTo(from, to, 2)), wrapLongitude(to))
  }
  // Countries across the antimeridian (west > east) are centred on the right side.
  assert.equal(rectangleCenterLongitude({ west: 6, south: 36, east: 19, north: 47 }), 12.5)
  assert.equal(rectangleCenterLongitude({ west: 170, south: -20, east: -170, north: -10 }), -180)
  assert.equal(easeOutCubic(0), 0)
  assert.equal(easeOutCubic(1), 1)
  assert.ok(easeOutCubic(0.5) > 0.5)
})
