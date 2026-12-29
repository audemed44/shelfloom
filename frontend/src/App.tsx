import { useState, useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Home from './pages/Home'

// Every page except the dashboard is split into its own chunk and loaded on
// first visit, which keeps the initial download small on mobile.
const Library = lazy(() => import('./pages/Library'))
const BookDetail = lazy(() => import('./pages/BookDetail'))
const Stats = lazy(() => import('./pages/Stats'))
const Verdicts = lazy(() => import('./pages/Verdicts'))
const YearInReview = lazy(() => import('./pages/YearInReview'))
const Serials = lazy(() => import('./pages/Serials'))
const SerialDetail = lazy(() => import('./pages/SerialDetail'))
const SeriesList = lazy(() => import('./pages/SeriesList'))
const SeriesDetail = lazy(() => import('./pages/SeriesDetail'))
const Settings = lazy(() => import('./pages/Settings'))
const Recommendations = lazy(() => import('./pages/Recommendations'))
const DataManagement = lazy(() => import('./pages/DataManagement'))
const Lenses = lazy(() => import('./pages/Lenses'))
const LensDetail = lazy(() => import('./pages/LensDetail'))
const NotFound = lazy(() => import('./pages/NotFound'))
const Reader = lazy(() => import('./pages/Reader'))
const Comics = lazy(() => import('./pages/Comics'))
const ComicSeries = lazy(() => import('./pages/ComicSeries'))
const ComicOrder = lazy(() => import('./pages/ComicOrder'))
const ComicReader = lazy(() => import('./pages/ComicReader'))
const SetupWizard = lazy(() => import('./components/SetupWizard'))

export default function App() {
  const [showWizard, setShowWizard] = useState(false)
  const [wizardChecked, setWizardChecked] = useState(false)

  useEffect(() => {
    fetch('/api/shelves')
      .then((r) => r.json())
      .then((data: unknown[]) => {
        if (Array.isArray(data) && data.length === 0) {
          setShowWizard(true)
        }
      })
      .catch(() => {
        // Non-blocking — skip wizard on error
      })
      .finally(() => setWizardChecked(true))
  }, [])

  return (
    <BrowserRouter
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      {showWizard && wizardChecked && (
        <Suspense fallback={null}>
          <SetupWizard onComplete={() => setShowWizard(false)} />
        </Suspense>
      )}
      <Routes>
        <Route path="books/:id/read" element={<Reader />} />
        <Route
          path="comics/:id/read"
          element={
            <Suspense fallback={<div className="fixed inset-0 bg-black" />}>
              <ComicReader />
            </Suspense>
          }
        />
        <Route path="/" element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="library" element={<Library />} />
          <Route path="books/:id" element={<BookDetail />} />
          <Route path="stats/:tab?" element={<Stats />} />
          <Route path="verdicts" element={<Verdicts />} />
          <Route path="stats/year/:year" element={<YearInReview />} />
          <Route path="serials" element={<Serials />} />
          <Route path="serials/:id" element={<SerialDetail />} />
          <Route path="comics" element={<Comics />} />
          <Route path="comics/series/:id" element={<ComicSeries />} />
          <Route path="comics/orders/:id" element={<ComicOrder />} />
          <Route path="series" element={<SeriesList />} />
          <Route path="series/:id" element={<SeriesDetail />} />
          <Route path="lenses" element={<Lenses />} />
          <Route path="lenses/:id" element={<LensDetail />} />
          <Route path="recommendations" element={<Recommendations />} />
          <Route path="settings" element={<Settings />} />
          <Route path="data-management" element={<DataManagement />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
