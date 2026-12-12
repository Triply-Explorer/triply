import ExplorePage from '../pages/ExplorePage.tsx'

function App() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-stone-200">
        <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 lg:px-8">
          <p className="text-lg font-semibold tracking-[0.2em] text-stone-900">TRIPLY</p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <ExplorePage />
      </main>
    </div>
  )
}

export default App
