import { permanentRedirect } from 'next/navigation'

/** Old profile URL; profiles now live at /u/<login>. */
export default function LegacyProfile({ params }: { params: { username: string } }) {
  permanentRedirect(`/u/${params.username}`)
}
