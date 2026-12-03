import { Html, Head, Main, NextScript } from 'next/document'
import { brand } from '../lib/brand'
import { configuredOrigin } from '../lib/site-url'

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('__cn_theme__');if(t!=='dark'&&t!=='light'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`

export default function Document() {
  const vercelHost =
    process.env.VERCEL_ENV === 'production'
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
      : process.env.VERCEL_URL
  const origin = configuredOrigin() || (vercelHost && configuredOrigin('https://' + vercelHost))
  const previewImage = origin ? new URL(brand.socialImage, origin).href : brand.socialImage
  const ogTitle = `${brand.name} — ${brand.tagline}`

  return (
    <Html lang="en" data-theme="light">
      <Head>
        <meta name="application-name" content={brand.name} />
        <meta name="description" content={brand.description} />
        <meta name="theme-color" content={brand.themeColor} media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content={brand.themeColorDark} media="(prefers-color-scheme: dark)" />
        <meta name="apple-mobile-web-app-title" content={brand.name} />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />

        <meta property="og:site_name" content={brand.name} />
        <meta property="og:title" content={ogTitle} />
        <meta property="og:description" content={brand.description} />
        <meta property="og:type" content="website" />
        <meta property="og:image" content={previewImage} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={ogTitle} />

        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={ogTitle} />
        <meta name="twitter:description" content={brand.description} />
        <meta name="twitter:image" content={previewImage} />

        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href={brand.icons.faviconIco} sizes="any" />
        <link rel="icon" type="image/png" sizes="16x16" href={brand.icons.favicon16} />
        <link rel="icon" type="image/png" sizes="32x32" href={brand.icons.favicon32} />
        <link rel="apple-touch-icon" sizes="180x180" href={brand.icons.appleTouch} />

        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
