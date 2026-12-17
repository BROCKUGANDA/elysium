import { ImageResponse } from 'next/og';

export const alt = 'ELYSIUM — Enter the Arena. Trade for Glory.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#090a0c',
          color: '#f4f1ea',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 176,
            height: 176,
            borderRadius: '50%',
            border: '3px solid #D7AD61',
          }}
        >
          <div
            style={{
              display: 'flex',
              width: 92,
              height: 92,
              transform: 'rotate(45deg)',
              border: '3px solid #D7AD61',
              backgroundColor: 'rgba(215,173,97,0.14)',
            }}
          />
        </div>
        <div
          style={{
            display: 'flex',
            marginTop: 44,
            fontSize: 92,
            fontWeight: 700,
            letterSpacing: 16,
            color: '#D7AD61',
          }}
        >
          ELYSIUM
        </div>
        <div style={{ display: 'flex', marginTop: 16, fontSize: 32, letterSpacing: 1 }}>
          Enter the Arena. Trade for Glory.
        </div>
      </div>
    ),
    size,
  );
}
