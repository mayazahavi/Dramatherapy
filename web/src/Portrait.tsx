// Synthetic characters only. Camera-off participants use a neutral silhouette.
const models = [
  ['#e5ac80', '#443045', '#af709f', '#f7dec4'],
  ['#b97854', '#3e2530', '#37837b', '#f7c996'],
  ['#ffdbb1', '#a44f2e', '#5f61a7', '#d3e9f0'],
  ['#efb483', '#352339', '#c75843', '#d5e6d2'],
  ['#edbc9c', '#724330', '#5863a7', '#f5d0dc'],
  ['#ac684b', '#392637', '#a65287', '#fbe7ac'],
  ['#edc1a0', '#583e40', '#35766f', '#e3c8ee'],
  ['#f2bf99', '#a5662c', '#5b468c', '#bfe1df'],
  ['#a96442', '#322636', '#3c7188', '#f9d3cd'],
  ['#d39775', '#884638', '#954371', '#dfe0ff'],
]
export function Portrait({ index }: { index: number }) {
  const [skin, hair, shirt, sky] = models[index % models.length]
  const style = index % 4
  return (
    <svg viewBox="0 0 100 100" className="portrait" aria-hidden="true">
      <path fill={sky} d="M0 0h100v100H0z" />
      {style === 0 && (
        <path fill={hair} d="M15 90C10 74 18 62 16 43C10 1 82-8 85 36Q85 63 92 83Z" />
      )}
      <path fill={shirt} d="M9 105Q14 82 39 79H61Q87 81 92 105Z" />
      <path fill={skin} d="M40 67V82Q50 95 60 82V67" />
      <path fill="#703834" opacity=".18" d="M40 69V79Q52 85 60 76V67Z" />
      <path
        fill={skin}
        d="M24 47C11 39 12 62 24 61C29 83 71 86 76 61C89 62 91 39 77 47C79-1 21 3 24 47Z"
      />
      <g fill={hair}>
        {style === 0 && <path d="M22 52C0 2 94-12 79 51Q71 39 61 25Q48 42 22 42Z" />}
        {style === 1 && (
          <>
            {[
              [21, 33],
              [28, 24],
              [36, 19],
              [45, 19],
              [55, 15],
              [66, 20],
              [76, 28],
              [79, 36],
            ].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r="11" />
            ))}
            <path d="M19 45Q14 1 72 21Q82 27 79 48L68 31 28 31 23 49Z" />
          </>
        )}
        {style === 2 && (
          <path d="M20 49Q12 38 20 26L14 26Q22 17 37 16L34 9Q72 0 77 24Q88 26 78 49L68 30Q44 44 29 35L24 49Z" />
        )}
        {style === 3 && (
          <path d="M23 53Q4 10 50 9Q91 6 78 52L70 32L66 37 51 29 53 35 40 32 35 36 30 32Z" />
        )}
      </g>
      {index === 4 && (
        <path
          d="M19 42Q28-7 74 23"
          fill="none"
          stroke="#f4bb45"
          strokeWidth="5"
          strokeLinecap="round"
        />
      )}
      {index === 8 && (
        <path
          d="M68 27l8 7m-13-3 7 7"
          fill="none"
          stroke="#b0e2ef"
          strokeWidth="3"
          strokeLinecap="round"
        />
      )}
      {index === 7 && (
        <g fill="#6e539a">
          <path d="M15 48C10-2 90-2 85 48" fill="none" stroke="#6e539a" strokeWidth="5" />
          <rect x="9" y="41" width="13" height="22" rx="6" />
          <rect x="78" y="41" width="13" height="22" rx="6" />
        </g>
      )}
      <g fill="none" stroke={hair} strokeLinecap="round" strokeWidth="2.4">
        <path d="M30 44q5-4 11-2m18 0q6-2 11 2" />
        <path stroke="#723830" d="M42 64Q50 71 58 64" />
        <path stroke="#a8513f" strokeWidth="1.6" opacity=".65" d="M50 51l-2 7 4 1" />
      </g>
      {[36, 64].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="51" rx="2.5" ry="3.6" fill="#352032" />
          <circle cx={x + 0.7} cy="49.5" r=".85" fill="white" />
          <ellipse cx={x + (x < 50 ? -3 : 3)} cy="59" rx="6" ry="3" fill="#de6652" opacity=".28" />
        </g>
      ))}
      {style === 2 && (
        <g fill="none" stroke="#432f46" strokeWidth="2">
          <circle cx="36" cy="52" r="10" />
          <circle cx="64" cy="52" r="10" />
          <path d="M46 51Q50 48 54 51M26 50l-6-2M74 50l6-2" />
        </g>
      )}
      <path fill="none" stroke="white" strokeWidth="3" opacity=".75" d="M37 81Q49 98 63 81" />
    </svg>
  )
}
