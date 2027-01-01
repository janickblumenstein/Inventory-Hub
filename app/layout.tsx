import './globals.css'
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import { WorkspaceProvider } from '../context/WorkspaceContext' // <--- NEU
import WorkspaceGate from '../components/WorkspaceGate'
import LinkHandler from '../components/LinkHandler'
import BackButtonHandler from '../components/BackButtonHandler'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'ShedSync',
  description: 'Dein smartes Inventar',
}

// Die Bildschirmtastatur verkleinert die Seite, statt sie zu überdecken.
export const viewport: Viewport = {
  interactiveWidget: 'resizes-content',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="de">
      <body className={inter.className}>
        {/* NEU: Der Wächter umschließt die gesamte App */}
        <WorkspaceProvider>
          <BackButtonHandler />
          <LinkHandler />
          <WorkspaceGate>{children}</WorkspaceGate>
        </WorkspaceProvider>
      </body>
    </html>
  )
}