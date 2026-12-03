import Head from 'next/head'
import Link from 'next/link'
import Navbar from './Navbar'
import Footer from './Footer'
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
  return (
    <>
      <Head>
        <title>{`${title} · ${brand.name}`}</title>
      </Head>
      <Navbar />
      <main className="campus-main">
        {admin && <Link href="/admin/dashboard">{brand.name} administration</Link>}
        <h1>{title}</h1>
        {children}
      </main>
      <Footer />
    </>
  )
}
