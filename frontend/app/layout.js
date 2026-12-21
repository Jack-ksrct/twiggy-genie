export const metadata = {
  title: 'Twiggy Genie · Food assistant',
  description: 'Discover meals and preview simulated orders.',
}
import './style.css'
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
