import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  define: {
    // Which deployment this is (Vercel fills in the commit), so the accuracy test can tell whether
    // saved results came from the same version of the AI.
    'import.meta.env.VITE_BUILD_ID': JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7)),
  },
})
