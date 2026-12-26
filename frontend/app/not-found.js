import Link from 'next/link'
import Genie from './Genie'

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background:
          'radial-gradient(ellipse at 24% 36%, #fff3d7, transparent 52%), #fcf8ef',
      }}
    >
      <div className="homeIntro" style={{ maxWidth: 460, padding: 24, textAlign: 'center' }}>
        <Genie size={140} />
        <h1 style={{ fontSize: 'clamp(34px, 6vw, 52px)' }}>
          This page <em>vanished</em>
        </h1>
        <p>
          Genie couldn’t find that link. It may have expired or been typed
          differently.
        </p>
        <p style={{ marginTop: 24 }}>
          <Link
            href="/"
            className="primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              textDecoration: 'none',
              padding: '12px 24px',
              borderRadius: 14,
            }}
          >
            Back to Twiggy Genie
          </Link>
        </p>
      </div>
    </main>
  )
}
