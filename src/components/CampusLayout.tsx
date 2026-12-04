import Head from 'next/head'
import Navbar from './Navbar'
import Footer from './Footer'
import AdminShell from './AdminShell'
import { brand } from '../lib/brand'
import type { ReactNode } from 'react'

export default function CampusLayout({
  title,
  children,
  admin = false,
}: {
  title: string
  children: ReactNode
  admin?: boolean
}) {
  if (admin) {
    return <AdminShell title={title}>{children}</AdminShell>
  }

  return (
    <>
      <Head>
        <title>{`${title} · ${brand.name}`}</title>
      </Head>
      <Navbar />
      <main className="campus-main">
        <h1>{title}</h1>
        {children}
      </main>
      <Footer />
    </>
  )
}
