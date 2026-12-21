import { ImageResponse } from 'next/og'

export const alt = 'Log this call — an independent archive of checkable predictions'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/**
 * The share card as a wall label: near-paper background, serif headline, one
 * amber rule. No photography, no gradient — the record is the imagery.
 */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#fbfaf7',
          color: '#26231d',
          padding: '80px',
          fontFamily: 'Georgia, serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 30, letterSpacing: 2, color: '#6b6459' }}>
          <div style={{ width: 40, height: 4, background: '#9a6a1a' }} />
          LOG THIS CALL
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ fontSize: 76, lineHeight: 1.1, maxWidth: 960 }}>
            What was predicted. What happened.
          </div>
          <div style={{ fontSize: 32, lineHeight: 1.4, color: '#4a453c', fontFamily: 'Helvetica, Arial, sans-serif', maxWidth: 900 }}>
            An independent archive of what public figures said about the future — interpreted
            under a disclosed protocol, resolved against criteria fixed in advance.
          </div>
        </div>
        <div style={{ fontSize: 26, color: '#6b6459', fontFamily: 'Helvetica, Arial, sans-serif' }}>
          logthiscall.com
        </div>
      </div>
    ),
    size,
  )
}
