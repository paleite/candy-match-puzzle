import crying1 from '../assets/awards/crying-1.webp?inline'
import crying2 from '../assets/awards/crying-2.webp?inline'
import crying3 from '../assets/awards/crying-3.webp?inline'
import { VICTORY_STAR_LAYOUT, victoryStarStyle } from './victory-star-layout'

const cryingImages = [crying1, crying2, crying3] as const

export function DefeatAward({ score }: { score: number }) {
  return <>
    <div className="victory-stars defeat-stars" role="img" aria-label="Stars: 0 of 3">
      {VICTORY_STAR_LAYOUT.map((slot, index) => (
        <span
          key={slot.x}
          className={`victory-star victory-star-${index + 1}`}
          data-star={index + 1}
          style={victoryStarStyle(slot)}
        >
          <img className="sprite" alt="" src={cryingImages[index]} />
        </span>
      ))}
    </div>
    <p className="result-score" aria-label={`Score: ${score}`}>
      <span aria-hidden="true">Score</span>
      <span className="result-score-value" aria-hidden="true">{score.toLocaleString('en-US')}</span>
    </p>
  </>
}
