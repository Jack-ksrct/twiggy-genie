import { notFound } from 'next/navigation'
import GroupOrder from './GroupOrder'

export const metadata = {
  title: 'Group order · Twiggy Genie',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function GuestPage({ params }) {
  const { code } = await params
  if (!/^[a-zA-Z0-9_-]{32}$/.test(code)) notFound()
  return <GroupOrder code={code} key={code} />
}
