import React from 'react'
import { useLocation } from 'react-router-dom'
import PageLoader from './components/PageLoader'
import Layout from './components/Layout'
import { usePageLoaderStore } from './hooks/usePageLoader'

function App() {
  const { pathname } = useLocation()
  const skipPublicIntro = /^\/(auth|dashboard|admin)(\/|$)/i.test(pathname)
    || /^\/(login|integrations\/github\/callback)\/?$/i.test(pathname)
  const pageLoaded = usePageLoaderStore(state => state.pageLoaded)
  const setPageLoaded = usePageLoaderStore(state => state.setPageLoaded)

  React.useEffect(() => {
    if (skipPublicIntro) setPageLoaded(true)
  }, [skipPublicIntro, setPageLoaded])
  return (
    <div id="app">
      {!skipPublicIntro && !pageLoaded && <PageLoader />}
      <Layout />
    </div>
  )
}

export default App
