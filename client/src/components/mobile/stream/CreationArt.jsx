import React, { useId } from 'react'

// The empty states share the same silver ink, horizon and light source.
// These are small, static UI illustrations. Nothing loads from the media library.
function Landscape({ id }) {
  return (
    <>
      <circle cx="164" cy="75" r="49" fill={`url(#${id}-moon)`} />
      <g fill="#f4f4f5">
        <circle cx="95" cy="34" r="1" opacity=".6" /><circle cx="67" cy="69" r=".8" />
        <circle cx="222" cy="58" r="1" opacity=".5" /><circle cx="204" cy="23" r=".6" />
        <circle cx="105" cy="58" r=".7" /><circle cx="249" cy="43" r=".8" />
      </g>
      <path fill={`url(#${id}-ridge)`} d="M6 104 37 89 55 92 73 82 89 90 113 72 135 95 166 80 184 91 198 86 219 61 227 70 234 72 258 92 280 89 312 105V152H6Z" />
      <path fill="#141416" d="M4 84 29 88 47 100 73 96 88 91 101 99 126 106 150 97 164 99 178 92 188 94 215 83 231 90 253 81 288 94 317 93V151H4Z" />
      <path fill="#08080a" d="M0 111Q43 86 88 107T181 114T239 103T320 100V160H0Z" />
      {Array.from({ length: 13 }, (_, i) => (
        <path key={i} fill="none" stroke="#e4e4e7" strokeWidth=".75" opacity={0.56 - i * 0.035}
          d={`M0 ${113 + i * 2}Q43 ${84 + i * 4} 88 ${107 + i * 2}T182 ${114 + i * 1.7}Q263 ${90 + i * 1.8} 320 ${103 + i * 3}`} />
      ))}
    </>
  )
}

function SoundWave() {
  return (
    <g fill="none" stroke="#eeeef0">
      <path d="M12 82h296" strokeDasharray="1 5" opacity=".4" />
      {Array.from({ length: 24 }, (_, i) => {
        const a = (i - 11.5) / 11.5
        return <path key={i} opacity={0.28 + Math.abs(a) * 0.4} strokeWidth=".8"
          d={`M0 82C71 ${82 + a * 11} 67 ${82 - a * 46} 110 82S164 ${82 - a * 115} 207 82S259 ${82 - a * 18} 320 82`} />
      })}
      <g strokeLinecap="round" strokeWidth="2">
        {Array.from({ length: 59 }, (_, i) => {
          const half = 1 + Math.sin((i / 58) * Math.PI) ** 2 * (3 + 7 * (1 + Math.cos(i * 0.64)) + 8 * (1 + Math.sin(i * 2.3)))
          return <path key={i} opacity={0.3 + half / 52} d={`M${44 + i * 4} ${82 - half}v${2 * half}`} />
        })}
      </g>
    </g>
  )
}

export default function CreationArt({ kind }) {
  const id = useId()
  return (
    <svg className="mts-creation-art" viewBox="0 0 320 164" width="320" height="164" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id={`${id}-fade`}>
          <stop stopColor="white" stopOpacity="0" /><stop offset=".29" stopColor="white" />
          <stop offset=".71" stopColor="white" /><stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}-mask`}><rect width="320" height="164" fill={`url(#${id}-fade)`} /></mask>
        <linearGradient id={`${id}-moon`} x2="0" y2="1">
          <stop stopColor="#fafafa" /><stop offset=".52" stopColor="#b7b7bb" /><stop offset="1" stopColor="#4a4a4f" />
        </linearGradient>
        <linearGradient id={`${id}-ridge`} x2="0" y2="1">
          <stop stopColor="#737379" /><stop offset=".63" stopColor="#252529" />
        </linearGradient>
        <radialGradient id={`${id}-light`}>
          <stop stopColor="#d4d4d8" stopOpacity=".22" /><stop offset="1" stopColor="#d4d4d8" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}-frame`}><rect x="82" y="39" width="156" height="86" rx="6" /></clipPath>
      </defs>
      <ellipse cx="160" cy="80" rx="144" ry="80" fill={`url(#${id}-light)`} />
      <g mask={`url(#${id}-mask)`}>
        {kind === 'image' && <Landscape id={id} />}
        {kind === 'audio' && <SoundWave />}
        {kind === 'video' && (
          <>
            <path d="M0 27H320M0 137H320" stroke="#aaaab0" strokeWidth="5" strokeDasharray="7 9" opacity=".55" />
            <rect x="-70" y="39" width="144" height="86" rx="6" fill={`url(#${id}-ridge)`} />
            <rect x="246" y="39" width="144" height="86" rx="6" fill={`url(#${id}-ridge)`} />
            <g clipPath={`url(#${id}-frame)`}>
              <rect x="82" y="39" width="156" height="86" fill="#242428" />
              <g transform="translate(64 26) scale(.65)" opacity=".72"><Landscape id={id} /></g>
              <circle cx="160" cy="82" r="22" fill="#08080a" opacity=".7" />
              <path d="M154 72q0-2 2-1l16 10q2 1 0 2l-16 10q-2 1-2-1Z" fill="#fff" />
            </g>
            <rect x="82" y="39" width="156" height="86" rx="6" stroke="#fff" strokeOpacity=".28" />
          </>
        )}
      </g>
    </svg>
  )
}
