import './style.css'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Twiggy Genie · Find your next meal',
  description:
    'Browse nearby menus by taste, budget and delivery time. Review your bill before confirming your order.',
}

export default function Layout({ children }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  )
}
